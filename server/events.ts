import type { Router } from "express";
import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import { transaction } from "./db.ts";
import { adminOnly } from "./auth.ts";
import { Problem } from "./problem.ts";

const label = z.string().trim().min(1).max(110);
// Block zero contains real seats. Subsequent blocks track unnumbered
// admission internally so both kinds share the same hold and claim rules.
export const blockSize = 10000;
const capacity = z.int().min(0).max(blockSize);
const price = z.number().min(0).max(99999999).multipleOf(0.01);
const zones = z
  .array(
    z.object({
      name: label.max(48),
      capacity: capacity.min(1),
      price,
    }),
  )
  .max(8)
  .refine(
    (items) =>
      new Set(items.map((z) => z.name.toLowerCase())).size === items.length,
    "Use a distinct name for each standing zone.",
  );
export type Zone = z.infer<typeof zones>[number];
export const reserved = (event: { access_rows: number }, n: number) =>
  n <= event.access_rows * 12 && (n - 1) % 12 < 2;

export function publicListing(row: {
  zones: Zone[];
  taken: number[];
  held: number[];
}) {
  const zones = row.zones.map((z) => ({
    ...z,
    available: z.capacity,
    held: 0,
  }));
  function numbered(ids: number[], held: boolean) {
    return ids.filter((id) => {
      if (id <= blockSize) return true;
      const zone = zones[Math.floor((id - 1) / blockSize) - 1];
      if (held) zone.held++;
      else zone.available--;
      return false;
    });
  }
  return {
    ...row,
    zones,
    taken: numbered(row.taken, false),
    held: numbered(row.held, true),
  };
}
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
  price,
  zones: zones.optional(),
  accessRows: z.int().min(0).max(834).optional(),
  waitingRoom: z.boolean().optional(),
  batchSize: z.int().min(1).max(500).optional(),
  spotify: z
    .string()
    .trim()
    .regex(
      /^(?:https:\/\/open\.spotify\.com\/artist\/[A-Za-z0-9]{22}(?:\?[^\s]*)?)?$/,
      "Paste a Spotify artist link",
    )
    .max(400)
    .optional(),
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
   AND (((seats>0 OR zones='[]'::jsonb) AND price BETWEEN $8 AND $9) OR EXISTS
     (SELECT FROM jsonb_array_elements(zones) z WHERE (z->>'price')::float BETWEEN $8 AND $9))
   ORDER BY date,id`,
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
    res.json(result.rows.map(publicListing));
  });
  api.post("/events", adminOnly, async (req, res) => {
    const e = fields.extend({ seats: capacity }).parse(req.body);
    if ((e.accessRows ?? 0) * 12 - 10 > e.seats)
      throw new Problem(400, "Each accessible row needs at least two seats.");
    const result = await transaction(db, async (client) => {
      const { rows } = await client.query(
        "INSERT INTO events(code,name,venue,category,date,price,seats,art,performers,description,zones,access_rows,waiting_room,batch_size,spotify) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING id",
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
          JSON.stringify(e.zones ?? []),
          e.accessRows ?? 0,
          e.waitingRoom ?? false,
          e.batchSize ?? 10,
          e.spotify ?? "",
        ],
      );
      return details(client, rows[0].id);
    });
    res.status(201).json(publicListing(result));
  });
  api.put("/events/:id", adminOnly, async (req, res) => {
    const changes = fields.partial().strict().parse(req.body);
    res.json(
      await transaction(db, async (client) => {
        const existing = await lockEvent(client, req.params.id);
        if (
          changes.accessRows !== undefined &&
          changes.accessRows !== existing.access_rows
        ) {
          if (changes.accessRows * 12 - 10 > existing.seats)
            throw new Problem(
              400,
              "Each accessible row needs at least two seats.",
            );
          if (
            (await details(client, existing.id)).taken.some(
              (n: number) => n <= blockSize,
            )
          )
            throw new Problem(
              409,
              "Change accessible rows before the first seat is held or booked.",
            );
        }
        if (changes.waitingRoom === false && existing.waiting_room)
          await client.query("DELETE FROM admissions WHERE event_id=$1", [
            existing.id,
          ]);
        if (changes.zones) {
          const current = publicListing(await details(client, existing.id));
          for (const [i, zone] of current.zones.entries()) {
            if (zone.available === zone.capacity) continue;
            const next = changes.zones[i];
            if (
              !next ||
              next.name !== zone.name ||
              next.capacity < zone.capacity ||
              next.price !== zone.price
            )
              throw new Problem(
                409,
                "A booked or held zone can only grow. Keep its name, price and position.",
              );
          }
        }
        const e = { ...existing, ...changes };
        await client.query(
          "UPDATE events SET code=$2,name=$3,venue=$4,category=$5,date=$6,price=$7,art=$8,performers=$9,description=$10,zones=$11, access_rows=$12, waiting_room=$13,batch_size=$14,spotify=$15,next_draw=CASE WHEN $13 THEN next_draw END WHERE id=$1",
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
            JSON.stringify(e.zones),
            e.accessRows ?? existing.access_rows,
            e.waitingRoom ?? existing.waiting_room,
            e.batchSize ?? existing.batch_size,
            e.spotify ?? existing.spotify,
          ],
        );
        return publicListing(await details(client, e.id));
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
        return publicListing(await details(client, event.id));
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
