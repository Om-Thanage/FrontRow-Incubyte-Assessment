import type { Pool, PoolClient } from "pg";
import type { Router } from "express";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { Problem } from "./problem.ts";
import { lockEvent } from "./events.ts";
import { transaction } from "./db.ts";

export const order = z.object({
  tickets: z
    .int("Enter a whole number of tickets")
    .min(1, "Choose at least one ticket")
    .max(10000),
  seats: z.array(z.int().positive()).optional(),
  expectedPrice: z.number().optional(),
  holdId: z.uuid("Invalid checkout ID").optional(),
  payment: z.enum(["UPI", "Card", "Net banking"]).optional(),
  simulateIssue: z.boolean().optional(),
});

type Selection = z.infer<typeof order>;
export async function allocate(
  client: PoolClient,
  event: { id: string; price: string; seats: number },
  input: Selection,
) {
  const { tickets, seats, expectedPrice } = input;
  if (expectedPrice !== undefined && expectedPrice !== Number(event.price))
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
  const taken = new Set<number>(rows[0].taken);
  if (tickets > event.seats - taken.size || seats?.some((n) => taken.has(n)))
    throw new Problem(
      409,
      "Someone else selected one of these seats. No tickets were booked. Choose another group.",
    );
  if (seats) return seats;
  const free: number[] = [];
  for (let i = 1; free.length < tickets; i++) if (!taken.has(i)) free.push(i);
  return free;
}

export function holds(api: Router, db: Pool, now: () => number) {
  api.post("/events/:id/holds", async (req, res) => {
    const input = order
      .pick({ tickets: true, seats: true, expectedPrice: true })
      .required({ seats: true })
      .parse(req.body);
    const owner = res.locals.user.id;
    const result = await transaction(db, async (client) => {
      const event = await lockEvent(client, req.params.id);
      if (event.date.getTime() <= now())
        throw new Problem(409, "This event has started");
      // A replacement is atomic. A conflicting request leaves the previous hold intact.
      await client.query(
        "DELETE FROM holds WHERE event_id=$1 AND owner=$2",
        [event.id, owner],
      );
      const seats = await allocate(client, event, input);
      // Clean up after reading availability. A hold can expire while we wait
      // for the event lock, so the transaction start time is too early.
      await client.query(
        "DELETE FROM holds WHERE event_id=$1 AND expires<=statement_timestamp()",
        [event.id],
      );
      const id = randomUUID();
      const { rows } = await client.query(
        `INSERT INTO holds(event_id,seat,owner,hold_id,expires)
     SELECT $1,unnest($2::int[]),$3,$4,statement_timestamp()+interval '2 minutes' RETURNING expires`,
        [event.id, seats, owner, id],
      );
      return {
        id,
        seats,
        expires: rows[0].expires,
        price: Number(event.price),
      };
    });
    res.status(201).json(result);
  });
  api.delete("/events/:id/holds/:hold", async (req, res) => {
    const hold = z.uuid("Invalid checkout ID").parse(req.params.hold);
    await transaction(db, async (client) => {
      const event = await lockEvent(client, req.params.id);
      await client.query(
        "DELETE FROM holds WHERE hold_id=$1 AND event_id=$2 AND owner=$3",
        [hold, event.id, res.locals.user.id],
      );
    });
    res.json({ ok: true });
  });
}

export async function consumeHold(
  client: PoolClient,
  eventId: string,
  owner: string,
  input: Selection,
) {
  if (!input.holdId) {
    if (input.payment) throw new Problem(400, "Reserve seats before paying");
    return;
  }
  const { rows } = await client.query(
    "DELETE FROM holds WHERE hold_id=$1 AND event_id=$2 AND owner=$3 AND expires>statement_timestamp() RETURNING seat",
    [input.holdId, eventId, owner],
  );
  const seats = new Set(input.seats);
  if (
    !rows.length ||
    rows.length !== seats.size ||
    rows.some((row) => !seats.has(row.seat))
  )
    throw new Problem(
      409,
      "Your hold expired or the seats changed. Choose your seats again.",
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
