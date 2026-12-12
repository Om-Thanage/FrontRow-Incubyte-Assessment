import type { Pool, PoolClient } from "pg";
import type { Router } from "express";
import { z } from "zod";
import { transaction } from "./db.ts";
import { lockEvent } from "./events.ts";
import { Problem } from "./problem.ts";

const order = z.object({
  tickets: z.int().min(1).max(10000),
  seats: z.array(z.int().positive()).optional(),
  expectedPrice: z.number().optional(),
});

function allocate(
  input: z.infer<typeof order>,
  capacity: number,
  occupied: number[],
) {
  const { tickets, seats } = input;
  const taken = new Set(occupied);
  if (
    seats &&
    (seats.length !== tickets ||
      new Set(seats).size !== tickets ||
      seats.some((n) => n > capacity))
  )
    throw new Problem(
      400,
      "Choose one distinct seat per ticket within this venue",
    );
  if (tickets > capacity - taken.size || seats?.some((n) => taken.has(n)))
    throw new Problem(
      409,
      "Some seats are no longer available. Please select again.",
    );
  if (seats) return seats;
  const free = [];
  for (let i = 1; free.length < tickets; i++) if (!taken.has(i)) free.push(i);
  return free;
}

async function receipt(client: PoolClient, id: string) {
  return (await client.query("SELECT * FROM receipts WHERE id=$1", [id]))
    .rows[0];
}

export function bookings(api: Router, db: Pool, now: () => number) {
  api.get("/bookings/me", async (_req, res) => {
    res.json(
      (
        await db.query(
          'SELECT * FROM receipts WHERE owner=$1 ORDER BY "bookedAt" DESC',
          [res.locals.user.id],
        )
      ).rows,
    );
  });
  api.post("/events/:id/book", async (req, res) => {
    const input = order.parse(req.body);
    const key = z
      .string()
      .min(1)
      .max(120)
      .optional()
      .parse(req.get("Idempotency-Key"));
    const owner = res.locals.user.id;
    const payload = JSON.stringify(input);
    const result = await transaction(db, async (client) => {
      // Lock first. A separate statement then sees the previous writer's commit at READ COMMITTED.
      const event = await lockEvent(client, req.params.id);
      if (key) {
        const prior = (
          await client.query(
            "SELECT id,payload FROM bookings WHERE owner=$1 AND event_id=$2 AND retry_key=$3",
            [owner, event.id, key],
          )
        ).rows[0];
        if (prior) {
          if (prior.payload !== payload)
            throw new Problem(
              409,
              "This request key was already used for a different order",
            );
          return { status: 200, body: await receipt(client, prior.id) };
        }
      }
      if (
        input.expectedPrice !== undefined &&
        input.expectedPrice !== Number(event.price)
      )
        throw new Problem(409, "Price changed. Review your total again.");
      const inventory = (
        await client.query("SELECT taken FROM catalog WHERE id=$1", [event.id])
      ).rows[0];
      const seats = allocate(input, event.seats, inventory.taken);
      const time = now();
      if (event.date.getTime() <= time)
        throw new Problem(409, "This event has started");
      const booking = (
        await client.query(
          `INSERT INTO bookings(owner,event_id,tickets,seats,unit_price,booked_at,retry_key,payload)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
          [
            owner,
            event.id,
            input.tickets,
            seats,
            event.price,
            new Date(time),
            key,
            payload,
          ],
        )
      ).rows[0];
      await client.query(
        "INSERT INTO claims(event_id,seat,booking) SELECT $1,unnest($2::int[]),$3",
        [event.id, seats, booking.id],
      );
      return { status: 201, body: await receipt(client, booking.id) };
    });
    res.status(result.status).json(result.body);
  });
  api.post("/bookings/:id/cancel", async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    const result = await transaction(db, async (client) => {
      const booking = await receipt(client, id);
      if (!booking) throw new Problem(404, "Booking not found");
      if (booking.owner !== res.locals.user.id)
        throw new Problem(403, "This booking belongs to another account");
      const event = await lockEvent(client, booking.eventId);
      if (event.date.getTime() <= now())
        throw new Problem(409, "This event has started");
      const changed = await client.query(
        "UPDATE bookings SET status='cancelled' WHERE id=$1 AND status='confirmed'",
        [id],
      );
      if (!changed.rowCount) throw new Problem(409, "Already cancelled");
      await client.query("DELETE FROM claims WHERE booking=$1", [id]);
      return receipt(client, id);
    });
    res.json(result);
  });
}
