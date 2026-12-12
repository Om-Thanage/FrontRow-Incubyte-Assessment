import type { Pool, PoolClient } from "pg";
import type { Router } from "express";
import { z } from "zod";
import { adminOnly } from "./auth.ts";
import { transaction } from "./db.ts";
import { lockEvent } from "./events.ts";
import { Problem } from "./problem.ts";

export async function requireAdmission(
  c: PoolClient,
  event: { id: string; waiting_room: boolean },
  owner: string,
) {
  if (!event.waiting_room) return;
  const valid = await c.query(
    "SELECT 1 FROM admissions WHERE event_id=$1 AND owner=$2 AND admitted_until>statement_timestamp()",
    [event.id, owner],
  );
  if (!valid.rowCount)
    throw new Problem(403, "Join the waiting room and wait for your turn.");
}

export async function account(c: PoolClient, email: unknown) {
  const result = await c.query("SELECT id FROM users WHERE email=$1", [
    z.email("Enter the registered email address").toLowerCase().parse(email),
  ]);
  if (!result.rowCount)
    throw new Problem(404, "That email needs a Frontrow account first.");
  return result.rows[0].id as string;
}

export async function draw(
  c: PoolClient,
  event: { id: string; batch_size: number },
) {
  // Reserve a quarter of each draw for invited fans. Any remaining slots are open to everyone.
  const result = await c.query(
    `WITH entrants AS MATERIALIZED (
  SELECT owner,priority,random() AS ticket FROM admissions WHERE event_id=$1 AND joined IS NOT NULL
 ), invited AS (
  SELECT owner FROM entrants WHERE priority ORDER BY ticket LIMIT ceil($2::int/4.0)
 ), winners AS (
  SELECT owner FROM entrants ORDER BY (owner IN (SELECT owner FROM invited)) DESC,ticket LIMIT $2
 )
 UPDATE admissions SET joined=NULL,admitted_until=statement_timestamp()+interval '5 minutes'
 WHERE event_id=$1 AND owner IN (SELECT owner FROM winners)`,
    [event.id, event.batch_size],
  );
  await c.query(
    `UPDATE events SET next_draw=CASE WHEN EXISTS(SELECT FROM admissions WHERE event_id=$1 AND joined IS NOT NULL)
 THEN statement_timestamp()+interval '30 seconds' END WHERE id=$1`,
    [event.id],
  );
  return result.rowCount ?? 0;
}

export function queue(api: Router, db: Pool, now: () => number) {
  const route = "/events/:id";
  api.get(route + "/queue", async (req, res) => {
    const result = await db.query(
      `SELECT next_draw AS "nextDraw",a.joined,a.admitted_until AS until,a.priority,
 (SELECT count(*)::int FROM admissions WHERE event_id=e.id AND joined IS NOT NULL) AS waiting
 FROM events e LEFT JOIN admissions a ON a.event_id=e.id AND a.owner=$2
 WHERE e.id=$1 AND NOT deleted AND waiting_room`,
      [z.uuid().parse(req.params.id), res.locals.user.id],
    );
    res.json(result.rows[0] ?? {});
  });
  for (const action of ["queue", "draw", "priority"]) {
    api.post(
      route + "/" + action,
      action === "queue" ? (_req, _res, next) => next() : adminOnly,
      async (req, res) => {
        res.json(
          await transaction(db, async (c) => {
            const e = await lockEvent(c, z.uuid().parse(req.params.id));
            if (!e.waiting_room || e.date.getTime() <= now())
              throw new Problem(409, "This waiting room is closed.");
            if (action === "draw") return { admitted: await draw(c, e) };
            if (action === "priority") {
              const owner = await account(c, req.body?.email);
              await c.query(
                "INSERT INTO admissions(event_id,owner,priority) VALUES($1,$2,true) ON CONFLICT(event_id,owner) DO UPDATE SET priority=true",
                [e.id, owner],
              );
            } else {
              await c.query(
                `INSERT INTO admissions(event_id,owner,joined) VALUES($1,$2,now())
          ON CONFLICT(event_id,owner) DO UPDATE SET joined=coalesce(admissions.joined,now())
          WHERE admissions.admitted_until IS NULL OR admissions.admitted_until<=statement_timestamp()`,
                [e.id, res.locals.user.id],
              );
              await c.query(
                "UPDATE events SET next_draw=coalesce(next_draw,statement_timestamp()+interval '30 seconds') WHERE id=$1",
                [e.id],
              );
            }
            return { ok: true };
          }),
        );
      },
    );
  }
}
