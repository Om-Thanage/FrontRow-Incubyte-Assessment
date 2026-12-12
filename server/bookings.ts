import type { Pool } from "pg";
import type { Router } from "express";
import { z } from "zod";
import { transaction } from "./db.ts";
import { lockEvent } from "./events.ts";
import { Problem } from "./problem.ts";

import { allocate, consumeHold, order, refundWindow } from "./checkout.ts";

import { receipt, issue } from "./tickets.ts";
import { requireAdmission } from "./queue.ts";
import { promote } from "./waitlist.ts";

export function bookings(api: Router, db: Pool, now: () => number) {
  api.get("/bookings/me", async (_req, res) => {
    res.json(
      (
        await db.query(
          `SELECT r.*, (r.owner<>$1) AS transferred FROM receipts r JOIN bookings b USING(id)
           WHERE r.owner=$1 OR b.payer=$1 ORDER BY "bookedAt" DESC`,
          [res.locals.user.id],
        )
      ).rows,
    );
  });
  api.post("/events/:id/book", async (req, res) => {
    const input = order.parse(req.body);
    if (input.simulateIssue && !input.payment)
      throw new Problem(400, "Select a payment method first");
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
            "SELECT id,payload,owner FROM bookings WHERE coalesce(payer,owner)=$1 AND event_id=$2 AND coalesce(original_key,retry_key)=$3",
            [owner, event.id, key],
          )
        ).rows[0];
        if (prior) {
          if (prior.payload !== payload || prior.owner !== owner)
            throw new Problem(
              409,
              "This request key was already used for a different order",
            );
          return { status: 200, body: await receipt(client, prior.id) };
        }
      }
      if (!input.holdId) await requireAdmission(client, event, owner);
      await consumeHold(client, event, owner, input);
      const { seats, price } = await allocate(client, event, input);
      const time = now();
      if (event.date.getTime() <= time)
        throw new Problem(409, "This event has started");
      const bookingId = await issue(
        client,
        owner,
        event.id,
        seats,
        price,
        input.zone ?? null,
        time,
        input.payment ?? null,
        key,
        payload,
        input.simulateIssue,
      );
      if (input.simulateIssue) {
        await client.query(
          "UPDATE bookings SET status='cancelled',refund_from=$2,refund_by=$3 WHERE id=$1",
          [bookingId, ...refundWindow(time)],
        );
        await promote(client, event);
        return { status: 402, body: await receipt(client, bookingId) };
      }
      if (input.holdId)
        await client.query("DELETE FROM checkout_windows WHERE hold_id=$1", [
          input.holdId,
        ]);
      return { status: 201, body: await receipt(client, bookingId) };
    });
    if (input.simulateIssue)
      return void res.status(402).json({
        error:
          "Simulated payment failed. Your tickets have been released. A simulated refund is due in 3–4 business days. See My bookings for dates.",
      });
    res.status(result.status).json(result.body);
  });
  api.post("/bookings/:id/cancel", async (req, res) => {
    const id = z.uuid("Invalid booking ID").parse(req.params.id);
    const result = await transaction(db, async (client) => {
      const booking = await receipt(client, id);
      if (!booking) throw new Problem(404, "Booking not found");
      if (booking.owner !== res.locals.user.id)
        throw new Problem(403, "This booking belongs to another account");
      const event = await lockEvent(client, booking.eventId);
      if ((await receipt(client, id)).owner !== res.locals.user.id)
        throw new Problem(403, "This ticket was transferred.");
      if (event.date.getTime() <= now())
        throw new Problem(409, "This event has started");
      const changed = await client.query(
        "UPDATE bookings SET status='cancelled',listed=false,refund_from=$2,refund_by=$3 WHERE id=$1 AND status='confirmed'",
        [id, ...(booking.total > 0 ? refundWindow(now()) : [null, null])],
      );
      if (!changed.rowCount) throw new Problem(409, "Already cancelled");
      await client.query("DELETE FROM claims WHERE booking=$1", [id]);
      await promote(client, event);
      return receipt(client, id);
    });
    res.json(result);
  });
}
