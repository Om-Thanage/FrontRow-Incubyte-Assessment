import type { Pool, PoolClient } from "pg";
import type { Router } from "express";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { Problem } from "./problem.ts";
import { blockSize, lockEvent, reserved, type Zone } from "./events.ts";
import { promote } from "./waitlist.ts";
import { transaction } from "./db.ts";
import { requireAdmission } from "./queue.ts";

export const order = z.object({
  tickets: z
    .int("Enter a whole number of tickets")
    .min(1, "Choose at least one ticket")
    .max(10000),
  seats: z.array(z.int().positive()).optional(),
  zone: z.string().trim().min(1).max(48).optional(),
  expectedPrice: z.number().optional(),
  holdId: z.uuid("Invalid checkout ID").optional(),
  payment: z.enum(["UPI", "Card", "Net banking"]).optional(),
  simulateIssue: z.boolean().optional(),
  accessible: z.boolean().optional(),
});

type Selection = z.infer<typeof order>;
export type Inventory = {
  id: string;
  seats: number;
  price: string;
  zones: Zone[];
  access_rows: number;
  waiting_room: boolean;
  date: Date;
};
function section(event: Inventory, input: Selection) {
  if (input.zone) {
    if (input.seats)
      throw new Problem(
        400,
        "Choose standing passes or numbered seats in one order.",
      );
    const index = event.zones.findIndex((z) => z.name === input.zone);
    if (index < 0)
      throw new Problem(
        409,
        "This standing zone is no longer available. Choose another zone.",
      );
    return { ...event.zones[index], offset: (index + 1) * blockSize };
  }
  if (!event.seats && event.zones.length)
    throw new Problem(400, "Choose a standing zone.");
  return { capacity: event.seats, price: Number(event.price), offset: 0 };
}
export async function allocate(
  client: PoolClient,
  event: Inventory,
  input: Selection,
) {
  const { tickets, seats, expectedPrice } = input;
  const { capacity, price, offset } = section(event, input);
  if (seats?.some((n) => reserved(event, n))) {
    if (
      !input.accessible ||
      seats.some(
        (n) =>
          reserved(event, n) && (n - 1) % 12 === 1 && !seats.includes(n - 1),
      )
    )
      throw new Problem(
        400,
        "Select accessible seating and include the wheelchair space with its companion seat.",
      );
  }
  if (expectedPrice !== undefined && expectedPrice !== price)
    throw new Problem(409, "Price changed. Review your total again.");
  if (
    seats &&
    (seats.length !== tickets ||
      new Set(seats).size !== tickets ||
      seats.some((n) => n > event.seats))
  )
    throw new Problem(
      400,
      "Choose one distinct seat per ticket within this venue",
    );
  const { rows } = await client.query("SELECT taken FROM catalog WHERE id=$1", [
    event.id,
  ]);
  const taken = new Set<number>(
    rows[0].taken.filter((n: number) => n > offset && n <= offset + capacity),
  );
  if (tickets > capacity - taken.size || seats?.some((n) => taken.has(n)))
    throw new Problem(
      409,
      input.zone
        ? "Too few passes remain in this zone. Choose fewer tickets or another zone."
        : "Someone else selected one of these seats. No tickets were booked. Choose another group.",
    );
  if (seats) return { seats, price };
  const free: number[] = [];
  for (let i = offset + 1; free.length < tickets && i <= offset + capacity; i++)
    if (!taken.has(i) && !reserved(event, i)) free.push(i);
  if (free.length < tickets)
    throw new Problem(
      409,
      "Only designated accessible spaces remain. Choose a seat on the map.",
    );
  return { seats: free, price };
}

export function holds(api: Router, db: Pool, now: () => number) {
  api.post("/events/:id/holds", async (req, res) => {
    const input = order
      .pick({
        tickets: true,
        seats: true,
        expectedPrice: true,
        zone: true,
        accessible: true,
      })
      .extend({
        tickets: z.int().min(1).max(6, "Hold up to six tickets at once."),
      })
      .refine((i) => !!i.zone || !!i.seats, "Select seats or a standing zone.")
      .parse(req.body);
    const owner = res.locals.user.id;
    const result = await transaction(db, async (client) => {
      const event = await lockEvent(client, req.params.id);
      await requireAdmission(client, event, owner);
      if (event.date.getTime() <= now())
        throw new Problem(409, "This event has started");
      // A replacement is atomic. A conflicting request leaves the previous hold intact.
      await client.query(
        "DELETE FROM holds WHERE event_id=$1 AND owner=$2 AND kind='regular'",
        [event.id, owner],
      );
      const { seats, price } = await allocate(client, event, input);
      // Clean up after reading availability. A hold can expire while we wait
      // for the event lock, so the transaction start time is too early.
      await client.query(
        "DELETE FROM holds WHERE event_id=$1 AND expires<=statement_timestamp()",
        [event.id],
      );
      const id = randomUUID();
      // The event lock serializes attempts across tabs. Replacements inherit the
      // first deadline, even after an explicit release. An expired window has
      // a one-minute cooldown, independent of what happened to the hold rows.
      const window = await client.query(
        `INSERT INTO checkout_windows(event_id,owner,hold_id,deadline)
        VALUES($1,$2,$3,least(statement_timestamp()+interval '2 minutes',$4::timestamptz))
        ON CONFLICT(event_id,owner) DO UPDATE SET hold_id=$3,split=false,
          deadline=CASE WHEN checkout_windows.deadline>statement_timestamp()
            THEN checkout_windows.deadline ELSE excluded.deadline END
        WHERE (NOT checkout_windows.split AND checkout_windows.deadline>statement_timestamp())
          OR checkout_windows.deadline<=statement_timestamp()-interval '1 minute'
        RETURNING deadline`,
        [event.id, owner, id, event.date],
      );
      if (!window.rowCount)
        throw new Problem(
          429,
          "Finish your current group or wait one minute after the reservation deadline before holding more tickets for this show.",
        );
      const { rows } = await client.query(
        `INSERT INTO holds(event_id,seat,owner,hold_id,expires,zone,price)
     SELECT $1,unnest($2::int[]),$3,$4,$7,$5,$6 RETURNING expires`,
        [
          event.id,
          seats,
          owner,
          id,
          input.zone ?? null,
          price,
          window.rows[0].deadline,
        ],
      );
      return {
        id,
        seats: input.zone ? [] : seats,
        tickets: input.tickets,
        accessible: seats.some((n) => reserved(event, n)),
        zone: input.zone,
        expires: rows[0].expires,
        price,
      };
    });
    res.status(201).json(result);
  });
  api.delete("/events/:id/holds/:hold", async (req, res) => {
    const hold = z.uuid("Invalid checkout ID").parse(req.params.hold);
    await transaction(db, async (client) => {
      const event = await lockEvent(client, req.params.id);
      await client.query(
        "DELETE FROM holds WHERE hold_id=$1 AND event_id=$2 AND owner=$3 AND kind<>'split'",
        [hold, event.id, res.locals.user.id],
      );
      if (event.date.getTime() > now()) await promote(client, event);
    });
    res.json({ ok: true });
  });
}

export async function consumeHold(
  client: PoolClient,
  event: Inventory,
  owner: string,
  input: Selection,
) {
  if (!input.holdId) {
    if (input.payment) throw new Problem(400, "Reserve seats before paying");
    return;
  }
  const { rows } = await client.query(
    "DELETE FROM holds WHERE hold_id=$1 AND event_id=$2 AND owner=$3 AND kind<>'split' AND expires>statement_timestamp() RETURNING seat",
    [input.holdId, event.id, owner],
  );
  const seats = new Set(input.seats);
  const { offset, capacity } = section(event, input);
  if (
    rows.length !== input.tickets ||
    rows.some(({ seat }) =>
      input.zone
        ? seat <= offset || seat > offset + capacity
        : !seats.has(seat),
    )
  )
    throw new Problem(
      409,
      "Your hold expired or the selection changed. Choose your tickets again.",
    );
}

// Start with the cancellation date in India. Weekends are excluded from the estimate.
export function refundWindow(time: number) {
  const date = new Date(time + 19800000);
  const window: string[] = [];
  for (let days = 0; days < 4;) {
    date.setUTCDate(date.getUTCDate() + 1);
    if (date.getUTCDay() % 6 !== 0 && ++days >= 3)
      window.push(date.toISOString().slice(0, 10));
  }
  return window;
}
