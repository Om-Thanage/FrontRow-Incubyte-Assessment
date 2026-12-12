import type { Router } from "express";
import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import { transaction } from "./db.ts";
import { adminOnly } from "./auth.ts";
import { Problem } from "./problem.ts";

const label = z.string().trim().min(1).max(110);
const capacity = z.int().min(0).max(10000);
const fields = z.object({
  code: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9_-]{1,32}$/)
    .toUpperCase(),
  name: label,
  venue: label,
  category: label,
  date: z.iso.datetime({ offset: true }),
  price: z.number().min(0).max(99999999).multipleOf(0.01),
  art: z.int().min(-1).max(5).optional(),
  performers: z.string().trim().max(350).optional(),
  description: z.string().trim().max(1800).optional(),
});
const filter = z
  .object({
    name: z.string().default(""),
    venue: z.string().default(""),
    category: z.string().default(""),
    q: z.string().default(""),
    from: z.iso.date().optional(),
    to: z.iso.date().optional(),
    minPrice: z.coerce.number().nonnegative().default(0),
    maxPrice: z.coerce.number().nonnegative().default(99999999),
  })
  .refine(
    (f) => f.minPrice <= f.maxPrice && (!f.from || !f.to || f.from <= f.to),
    "Check your date or price range",
  );

export async function lockEvent(client: PoolClient, id: string) {
  const row = (
    await client.query(
      "SELECT * FROM events WHERE id=$1 AND NOT deleted FOR UPDATE",
      [z.uuid("Invalid event ID").parse(id)],
    )
  ).rows[0];
  if (!row) throw new Problem(404, "Event not found");
  return row;
}

async function details(client: PoolClient, id: string) {
  return (await client.query("SELECT * FROM catalog WHERE id=$1", [id]))
    .rows[0];
}

export function events(api: Router, db: Pool, now: () => number) {
  api.get(["/events", "/events/search"], async (req, res) => {
    const f = filter.parse(req.query);
    const result = await db.query(
      `
   SELECT * FROM catalog WHERE date>$1
   AND strpos(lower(name),lower($2))>0 AND strpos(lower(venue),lower($3))>0
   AND ($4='' OR lower(category)=lower($4))
   AND strpos(lower(name||' '||venue||' '||category||' '||performers),lower($5))>0
   AND (date AT TIME ZONE 'Asia/Kolkata')::date BETWEEN coalesce($6::date,'-infinity') AND coalesce($7::date,'infinity')
   AND price BETWEEN $8 AND $9 ORDER BY date,id`,
      [
        new Date(now()),
        f.name,
        f.venue,
        f.category,
        f.q.trim(),
        f.from,
        f.to,
        f.minPrice,
        f.maxPrice,
      ],
    );
    res.json(result.rows);
  });
  api.post("/events", adminOnly, async (req, res) => {
    const e = fields.extend({ seats: capacity }).parse(req.body);
    const result = await transaction(db, async (client) => {
      const { rows } = await client.query(
        "INSERT INTO events(code,name,venue,category,date,price,seats,art,performers,description) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id",
        [
          e.code,
          e.name,
          e.venue,
          e.category,
          e.date,
          e.price,
          e.seats,
          e.art ?? 4,
          e.performers ?? "",
          e.description ?? "",
        ],
      );
      return details(client, rows[0].id);
    });
    res.status(201).json(result);
  });
  api.put("/events/:id", adminOnly, async (req, res) => {
    const changes = fields.partial().strict().parse(req.body);
    res.json(
      await transaction(db, async (client) => {
        const existing = await lockEvent(client, req.params.id);
        const e = { ...existing, ...changes };
        await client.query(
          "UPDATE events SET code=$2,name=$3,venue=$4,category=$5,date=$6,price=$7,art=$8,performers=$9,description=$10 WHERE id=$1",
          [
            e.id,
            e.code,
            e.name,
            e.venue,
            e.category,
            e.date,
            e.price,
            e.art,
            e.performers,
            e.description,
          ],
        );
        return details(client, e.id);
      }),
    );
  });
  api.post("/events/:id/add-seats", adminOnly, async (req, res) => {
    const { seats } = z.object({ seats: capacity.min(1) }).parse(req.body);
    res.json(
      await transaction(db, async (client) => {
        const event = await lockEvent(client, req.params.id);
        capacity.parse(event.seats + seats);
        await client.query("UPDATE events SET seats=seats+$1 WHERE id=$2", [
          seats,
          event.id,
        ]);
        return details(client, event.id);
      }),
    );
  });
  api.delete("/events/:id", adminOnly, async (req, res) => {
    await transaction(db, async (client) => {
      const event = await lockEvent(client, req.params.id);
      if ((await details(client, event.id)).taken.length)
        throw new Problem(
          409,
          "This show has bookings or active seat holds. Release them before deleting.",
        );
      await client.query("UPDATE events SET deleted=true WHERE id=$1", [
        event.id,
      ]);
    });
    res.json({ ok: true });
  });
}
