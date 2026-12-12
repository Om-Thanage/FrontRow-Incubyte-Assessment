import type { Pool, PoolClient } from "pg";
import type { Router } from "express";
import { z } from "zod";
import { transaction } from "./db.ts";
import { lockEvent, blockSize, reserved } from "./events.ts";
import type { Inventory } from "./checkout.ts";
import { requireAdmission, draw } from "./queue.ts";
import { Problem } from "./problem.ts";

function section(event: Inventory, zone: string | null) {
  if (!zone) return { start: 1, end: event.seats, price: event.price };
  const i = event.zones.findIndex((z) => z.name === zone);
  if (i < 0) return null;
  const offset = (i + 1) * blockSize;
  return {
    start: offset + 1,
    end: offset + event.zones[i].capacity,
    price: event.zones[i].price,
  };
}

export async function promote(c: PoolClient, event: Inventory) {
  const waiting = await c.query(
    "SELECT owner,zone FROM waitlist WHERE event_id=$1 ORDER BY joined,owner",
    [event.id],
  );
  if (!waiting.rowCount) return 0;
  const { rows } = await c.query("SELECT taken FROM catalog WHERE id=$1", [
    event.id,
  ]);
  await c.query(
    "DELETE FROM holds WHERE event_id=$1 AND expires<=statement_timestamp()",
    [event.id],
  );
  const taken = new Set<number>(rows[0].taken);
  const next = new Map<string | null, number>();
  let created = 0;
  for (const { owner, zone } of waiting.rows) {
    const area = section(event, zone);
    if (!area) continue;
    let seat = next.get(zone) ?? area.start;
    while (seat <= area.end && (taken.has(seat) || reserved(event, seat)))
      seat++;
    next.set(zone, seat + 1);
    if (seat > area.end) continue;
    await c.query(
      `INSERT INTO holds(event_id,seat,owner,hold_id,expires,kind,zone,price)
    VALUES($1,$2,$3,gen_random_uuid(),least(statement_timestamp()+interval '2 minutes',$6::timestamptz),'offer',$4,$5)`,
      [event.id, seat, owner, zone, area.price, event.date],
    );
    await c.query("DELETE FROM waitlist WHERE event_id=$1 AND owner=$2", [
      event.id,
      owner,
    ]);
    created++;
  }
  return created;
}

export function waitlist(api: Router, db: Pool, now: () => number) {
  const path = "/events/:id/waitlist";
  api.post(path, async (req, res) => {
    const zone =
      z.string().trim().min(1).optional().parse(req.body?.zone) ?? null;
    await transaction(db, async (c) => {
      const e = await lockEvent(c, req.params.id);
      const owner = res.locals.user.id;
      if (e.date.getTime() <= now())
        throw new Problem(409, "Show already started.");
      await requireAdmission(c, e, owner);
      const area = section(e, zone);
      if (!area || area.end < area.start)
        throw new Problem(400, "Choose an available section.");
      const { rows } = await c.query("SELECT taken FROM catalog WHERE id=$1", [
        e.id,
      ]);
      const taken = new Set(rows[0].taken);
      for (let n = area.start; n <= area.end; n++)
        if (!taken.has(n) && !reserved(e, n))
          throw new Problem(409, "Tickets are available now. Book directly.");
      if (
        (
          await c.query(
            "SELECT FROM holds WHERE event_id=$1 AND owner=$2 AND kind='offer' AND expires>statement_timestamp()",
            [e.id, owner],
          )
        ).rowCount
      )
        throw new Problem(409, "Use the offer in My bookings first.");
      const added = await c.query(
        "INSERT INTO waitlist(event_id,owner,zone) VALUES($1,$2,$3) ON CONFLICT DO NOTHING",
        [e.id, owner, zone],
      );
      if (!added.rowCount)
        throw new Problem(
          409,
          "Already waiting for this show. Manage your place in My bookings.",
        );
    });
    res.status(201).json({ ok: true });
  });
  api.delete(path, async (req, res) => {
    await transaction(db, async (c) => {
      const event = await lockEvent(c, req.params.id);
      const removed = await c.query(
        "DELETE FROM waitlist WHERE event_id=$1 AND owner=$2",
        [event.id, res.locals.user.id],
      );
      if (!removed.rowCount)
        throw new Problem(
          409,
          "Your waitlist status changed. Check your offers.",
        );
    });
    res.json({ ok: true });
  });
  api.get("/activity", async (_req, res) => {
    const user = res.locals.user.id;
    const [offers, waiting, groups] = await Promise.all([
      db.query(
        `SELECT h.event_id AS "eventId",hold_id AS id,h.zone,h.expires,h.price::float AS price,1 AS tickets,
    CASE WHEN h.zone IS NULL THEN ARRAY[seat] ELSE '{}'::integer[] END AS seats
    FROM holds h JOIN events e ON e.id=h.event_id WHERE h.owner=$1 AND kind='offer' AND expires>statement_timestamp() AND NOT deleted AND date>$2`,
        [user, new Date(now())],
      ),
      db.query(
        'SELECT event_id AS "eventId",zone FROM waitlist JOIN events ON event_id=id WHERE owner=$1 AND NOT deleted AND date>$2',
        [user, new Date(now())],
      ),
      db.query(
        `SELECT g.id,e.name,g.expires FROM split_groups g JOIN events e ON g.event_id=e.id WHERE leader=$1 AND g.expires>statement_timestamp() AND NOT deleted AND date>$2`,
        [user, new Date(now())],
      ),
    ]);
    res.json({
      offers: offers.rows,
      waiting: waiting.rows,
      groups: groups.rows,
    });
  });
}

export async function processDue(db: Pool) {
  const due =
    await db.query(`SELECT id FROM events WHERE NOT deleted AND date>statement_timestamp()
 AND (next_draw<=statement_timestamp() OR EXISTS(SELECT FROM waitlist WHERE event_id=events.id)
 OR EXISTS(SELECT FROM holds WHERE event_id=events.id AND expires<=statement_timestamp()))`);
  let changed = false;
  for (const { id } of due.rows) {
    await transaction(db, async (c) => {
      const e = await lockEvent(c, id);
      if (
        e.waiting_room &&
        e.next_draw &&
        e.next_draw.getTime() <= Date.now()
      ) {
        await draw(c, e);
        changed = true;
      }
      const expired = await c.query(
        "DELETE FROM holds WHERE event_id=$1 AND expires<=statement_timestamp()",
        [id],
      );
      const offered = await promote(c, e);
      if (expired.rowCount || offered) changed = true;
    });
  }
  return changed;
}
