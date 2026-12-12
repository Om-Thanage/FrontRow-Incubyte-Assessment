import type { Router, RequestHandler } from "express";
import type { Pool } from "pg";
import { z } from "zod";
import { Problem } from "./problem.ts";

const fields = z.object({
  rating: z.int().min(1).max(5),
  comment: z.string().trim().min(1, "Write a review first").max(800),
});
const id = z.uuid("Invalid event ID");
export function readReviews(db: Pool, preview = false): RequestHandler {
  return async (req, res) => {
    const eventId = id.parse(req.params.id);
    const event = await db.query(
      "SELECT 1 FROM events WHERE id=$1 AND NOT deleted AND (sample OR NOT $2)",
      [eventId, preview],
    );
    if (!event.rowCount) throw new Problem(404, "Show not found");
    const { rows } = await db.query(
      `SELECT rating,comment,updated_at AS "updatedAt",coalesce(owner=$2,false) AS mine,false AS sample FROM reviews WHERE event_id=$1
       UNION ALL SELECT rating,comment,updated_at,false,true FROM sample_reviews WHERE event_id=$1 ORDER BY "updatedAt" DESC`,
      [eventId, res.locals.user?.id],
    );
    res.json(rows);
  };
}

export function reviews(api: Router, db: Pool) {
  const route = "/events/:id/reviews";
  api.get(route, readReviews(db));
  api.put(route, async (req, res) => {
    const { rating, comment } = fields.parse(req.body);
    const result = await db.query(
      `INSERT INTO reviews(event_id,owner,rating,comment)
   SELECT id,$2,$3,$4 FROM events WHERE id=$1 AND NOT deleted
   ON CONFLICT(event_id,owner) DO UPDATE SET rating=excluded.rating,comment=excluded.comment,updated_at=now()`,
      [id.parse(req.params.id), res.locals.user.id, rating, comment],
    );
    if (!result.rowCount) throw new Problem(404, "Show not found");
    res.json({ ok: true });
  });
}
