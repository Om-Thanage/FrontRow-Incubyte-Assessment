import type { Router } from "express";
import type { Pool } from "pg";
import { z } from "zod";
import { transaction } from "./db.ts";
import { adminOnly } from "./auth.ts";
import { account, requireAdmission } from "./queue.ts";
import { Problem } from "./problem.ts";
import { issue, openShow, receipt } from "./tickets.ts";
import { refundWindow } from "./checkout.ts";

export function exchange(api: Router, db: Pool, now: () => number) {
  api.get("/events/:id/resale", async (req, res) => {
    const result = await db.query(
      `SELECT id,seats,tickets,total,zone,owner=$2 AS mine FROM receipts
  WHERE "eventId"=$1 AND listed AND status='confirmed' AND date>$3 ORDER BY total`,
      [z.uuid().parse(req.params.id), res.locals.user.id, new Date(now())],
    );
    res.json(result.rows);
  });
  for (const action of ["transfer", "listing", "buy"]) {
    api.post("/bookings/:id/" + action, async (req, res) => {
      const user = res.locals.user.id;
      const id = z.uuid().parse(req.params.id);
      const result = await transaction(db, async (c) => {
        const ref = (
          await c.query("SELECT event_id FROM bookings WHERE id=$1", [id])
        ).rows[0];
        if (!ref) throw new Problem(404, "Ticket not found.");
        const event = await openShow(c, ref.event_id, now);
        const current = (
          await c.query("SELECT * FROM bookings WHERE id=$1", [id])
        ).rows[0];
        if (current.status !== "confirmed")
          throw new Problem(409, "This ticket is no longer available.");
        if (action === "buy") {
          await requireAdmission(c, event, user);
          if (
            !current.listed ||
            user === current.owner ||
            Number(current.total) !== req.body?.total
          )
            throw new Problem(
              409,
              "Listing unavailable or price changed. Refresh the show.",
            );
          const time = now();
          await c.query(
            "UPDATE bookings SET status='cancelled',listed=false,reason='resold',refund_from=$2,refund_by=$3 WHERE id=$1",
            [id, ...refundWindow(time)],
          );
          await c.query("DELETE FROM claims WHERE booking=$1", [id]);
          return receipt(
            c,
            await issue(
              c,
              user,
              event.id,
              current.seats,
              current.unit_price,
              current.zone,
              time,
              "Face-value resale",
            ),
          );
        }
        if (current.owner !== user)
          throw new Problem(403, "Only the ticket holder can do that.");
        if (action === "transfer") {
          const recipient = await account(c, req.body?.email);
          if (recipient === user || current.listed)
            throw new Problem(
              409,
              "Remove any listing and choose another recipient.",
            );
          await c.query(
            "UPDATE bookings SET owner=$2,payer=coalesce(payer,owner),original_key=coalesce(original_key,retry_key),retry_key=NULL WHERE id=$1",
            [id, recipient],
          );
        } else {
          if (
            Number(current.total) <= 0 ||
            (current.payer && current.payer !== user)
          )
            throw new Problem(
              409,
              "Only paid tickets held by their buyer can be listed.",
            );
          await c.query("UPDATE bookings SET listed=$2 WHERE id=$1", [
            id,
            z.boolean().parse(req.body?.listed),
          ]);
        }
        return { ok: true };
      });
      res.status(action === "buy" ? 201 : 200).json(result);
    });
  }
  api.get("/events/:id/analytics", adminOnly, async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    const data = await db.query(
      `SELECT coalesce(sum(total) FILTER (WHERE status='confirmed'),0)::float AS revenue,
  count(*) FILTER (WHERE status='confirmed')::int AS orders,
  coalesce(sum(total) FILTER (WHERE refund_by IS NOT NULL),0)::float AS refunds,
  (SELECT count(*)::int FROM waitlist WHERE event_id=$1) AS waiting,
  (SELECT count(*)::int FROM admissions WHERE event_id=$1 AND joined IS NOT NULL) AS queued
  FROM bookings WHERE event_id=$1`,
      [id],
    );
    res.json(data.rows[0]);
  });
  api.post("/events/:id/cancel", adminOnly, async (req, res) => {
    const result = await transaction(db, async (c) => {
      const event = await openShow(c, req.params.id, now);
      const changed = await c.query(
        `UPDATE bookings SET status='cancelled',listed=false,reason='event cancelled',
     refund_from=CASE WHEN total>0 THEN $2::date END,refund_by=CASE WHEN total>0 THEN $3::date END
     WHERE event_id=$1 AND status='confirmed' RETURNING tickets,total`,
        [event.id, ...refundWindow(now())],
      );
      for (const table of ["claims", "holds", "admissions", "waitlist"])
        await c.query("DELETE FROM " + table + " WHERE event_id=$1", [
          event.id,
        ]);
      await c.query("UPDATE split_groups SET expires=now() WHERE event_id=$1", [
        event.id,
      ]);
      await c.query("UPDATE events SET deleted=true WHERE id=$1", [event.id]);
      return {
        refunded: changed.rows.reduce(
          (n, row) => n + (Number(row.total) > 0 ? row.tickets : 0),
          0,
        ),
      };
    });
    res.json(result);
  });
}
