import type { PoolClient } from "pg";
import { Problem } from "./problem.ts";
import { lockEvent } from "./events.ts";

export async function openShow(c: PoolClient, id: string, now: () => number) {
  const event = await lockEvent(c, id);
  if (event.date.getTime() <= now())
    throw new Problem(409, "This event has started.");
  return event;
}

export async function issue(
  c: PoolClient,
  owner: string,
  event: string,
  seats: number[],
  price: number,
  zone: string | null,
  time: number,
  payment: string | null,
  key?: string,
  payload = "{}",
  failed = false,
) {
  const booking = (
    await c.query(
      `INSERT INTO bookings(owner,event_id,tickets,seats,unit_price,booked_at,retry_key,payload,payment,zone)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
      [
        owner,
        event,
        seats.length,
        seats,
        price,
        new Date(time),
        key,
        payload,
        payment,
        zone,
      ],
    )
  ).rows[0];
  if (!failed)
    await c.query(
      "INSERT INTO claims(event_id,seat,booking) SELECT $1,unnest($2::int[]),$3",
      [event, seats, booking.id],
    );
  return booking.id as string;
}

export async function receipt(c: PoolClient, id: string) {
  return (await c.query("SELECT * FROM receipts WHERE id=$1", [id])).rows[0];
}
