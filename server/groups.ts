import type { Router } from "express";
import type { Pool } from "pg";
import { z } from "zod";
import { Problem } from "./problem.ts";
import { transaction } from "./db.ts";
import { openShow, issue, receipt } from "./tickets.ts";
import { reserved } from "./events.ts";
import { promote } from "./waitlist.ts";

export function groups(api: Router, db: Pool, now: () => number) {
  api.post("/events/:id/groups", async (req, res) => {
    const {
      holdId: id,
      payShare,
      expectedPrice,
    } = z
      .object({
        holdId: z.uuid(),
        payShare: z.int().min(1).max(6),
        expectedPrice: z.number().positive(),
      })
      .parse(req.body);
    const user = res.locals.user.id;
    res.status(201).json(
      await transaction(db, async (c) => {
        const e = await openShow(c, req.params.id, now);
        const previous = (
          await c.query(
            `SELECT id,expires,price::float AS price,leader_share AS ordinal
        FROM split_groups WHERE id=$1 AND event_id=$2 AND leader=$3`,
            [id, e.id, user],
          )
        ).rows[0];
        if (previous) {
          if (previous.price !== expectedPrice || previous.ordinal !== payShare)
            throw new Problem(409, "This group has already been created.");
          return { id, expires: previous.expires };
        }
        const holds = await c.query(
          `SELECT seat,price,zone FROM holds WHERE event_id=$1 AND owner=$2 AND hold_id=$3 AND kind='regular'
     AND expires>statement_timestamp() ORDER BY seat`,
          [e.id, user, id],
        );
        if (
          holds.rows.length < 2 ||
          payShare > holds.rows.length ||
          holds.rows.length > 6 ||
          holds.rows.some((h) => reserved(e, h.seat))
        )
          throw new Problem(
            409,
            "Choose 2–6 standard seats or standing passes and start a fresh hold.",
          );
        const { price, zone } = holds.rows[0];
        if (
          !price ||
          Number(price) !== expectedPrice ||
          (!zone && Number(price) !== Number(e.price))
        )
          throw new Problem(409, "Check the latest price before splitting.");
        if (
          (
            await c.query(
              "SELECT FROM holds WHERE event_id=$1 AND owner=$2 AND kind='split' AND expires>statement_timestamp()",
              [e.id, user],
            )
          ).rowCount
        )
          throw new Problem(
            409,
            "Finish or close your current group in My bookings.",
          );
        const group = (
          await c.query(
            `INSERT INTO split_groups(id,event_id,leader,zone,price,expires,leader_share)
   VALUES($1,$2,$3,$4,$5,least(statement_timestamp()+interval '3 minutes',$6::timestamptz),$7) RETURNING id,expires`,
            [id, e.id, user, zone, price, e.date, payShare],
          )
        ).rows[0];
        const changed = await c.query(
          "UPDATE holds SET kind='split',expires=$1 WHERE hold_id=$2 AND expires>statement_timestamp()",
          [group.expires, id],
        );
        if (changed.rowCount !== holds.rows.length)
          throw new Problem(409, "This hold expired. Select tickets again.");
        await c.query(
          "INSERT INTO shares(group_id,ordinal,seat) SELECT $1,row_number() OVER (ORDER BY seat),seat FROM holds WHERE hold_id=$1",
          [id],
        );
        // The organizer's ticket and the invite are committed together.
        const seat = holds.rows[payShare - 1].seat;
        await c.query("DELETE FROM holds WHERE hold_id=$1 AND seat=$2", [
          id,
          seat,
        ]);
        const booking = await issue(
          c,
          user,
          e.id,
          [seat],
          price,
          zone,
          now(),
          "Split payment",
        );
        await c.query(
          "UPDATE shares SET booking=$3 WHERE group_id=$1 AND ordinal=$2",
          [id, payShare, booking],
        );
        await c.query(
          "UPDATE checkout_windows SET split=true,deadline=$2 WHERE hold_id=$1",
          [id, group.expires],
        );
        return group;
      }),
    );
  });
  const route = "/groups/:id";
  api.get(route, async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    const user = res.locals.user.id;
    const group = (
      await db.query(
        `SELECT g.id,e.name,e.date,e.venue,g.price::float AS price,g.zone,g.expires,g.leader=$2 AS leader,
   json_agg(json_build_object('share',s.ordinal,'seat',CASE WHEN g.zone IS NULL THEN s.seat END,
    'paid',s.booking IS NOT NULL,'mine',coalesce(b.payer,b.owner)=$2,'available',h.expires>statement_timestamp() AND NOT e.deleted)
    ORDER BY s.ordinal) AS shares
   FROM split_groups g JOIN events e ON g.event_id=e.id JOIN shares s ON s.group_id=g.id
   LEFT JOIN bookings b ON b.id=s.booking LEFT JOIN holds h ON h.hold_id=g.id AND h.seat=s.seat
   WHERE g.id=$1 GROUP BY g.id,e.id`,
        [id, user],
      )
    ).rows[0];
    if (!group) throw new Problem(404, "Group link not found.");
    res.json(group);
  });
  api.post(route + "/pay", async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    const share = z.int().min(1).max(6).parse(req.body?.share);
    const user = res.locals.user.id;
    const result = await transaction(db, async (c) => {
      const group = (
        await c.query(
          "SELECT event_id,price,zone FROM split_groups WHERE id=$1",
          [id],
        )
      ).rows[0];
      if (!group) throw new Problem(404, "Group not found.");
      const e = await openShow(c, group.event_id, now);
      const item = (
        await c.query("SELECT * FROM shares WHERE group_id=$1 AND ordinal=$2", [
          id,
          share,
        ])
      ).rows[0];
      if (!item) throw new Problem(404, "Share not found.");
      if (item.booking) {
        const previous = await receipt(c, item.booking);
        if (previous.owner === user && !previous.gifted) return previous;
        throw new Problem(409, "This share has already been paid.");
      }
      const held = await c.query(
        "DELETE FROM holds WHERE hold_id=$1 AND event_id=$2 AND seat=$3 AND kind='split' AND expires>statement_timestamp()",
        [id, e.id, item.seat],
      );
      if (!held.rowCount)
        throw new Problem(
          409,
          "This share expired or was released. No payment was taken.",
        );
      const booking = await issue(
        c,
        user,
        e.id,
        [item.seat],
        group.price,
        group.zone,
        now(),
        "Split payment",
      );
      await c.query(
        "UPDATE shares SET booking=$3 WHERE group_id=$1 AND ordinal=$2",
        [id, share, booking],
      );
      await c.query(
        "DELETE FROM checkout_windows WHERE hold_id=$1 AND NOT EXISTS(SELECT FROM shares WHERE group_id=$1 AND booking IS NULL)",
        [id],
      );
      return receipt(c, booking);
    });
    res.json(result);
  });
  api.delete(route, async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    await transaction(db, async (c) => {
      const group = (
        await c.query("SELECT * FROM split_groups WHERE id=$1", [id])
      ).rows[0];
      if (!group || group.leader !== res.locals.user.id)
        throw new Problem(
          403,
          "Only the group organizer can release unpaid shares.",
        );
      const e = await openShow(c, group.event_id, now);
      await c.query("DELETE FROM holds WHERE hold_id=$1 AND kind='split'", [
        id,
      ]);
      await c.query("UPDATE split_groups SET expires=now() WHERE id=$1", [id]);
      await promote(c, e);
    });
    res.json({ ok: true });
  });
}
