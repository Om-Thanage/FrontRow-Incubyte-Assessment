import type { Pool } from "pg";
import { transaction } from "./db.ts";

const samples = [
  ["ECHO", "Echo Valley", "Jio World Garden, Mumbai", "Music", 1499, -1, 12],
  ["NOVA", "Nora Live", "Phoenix Marketcity, Pune", "Music", 999, 0, 3],
  ["HA", "After Hours", "The Habitat, Mumbai", "Comedy", 499, 1, 4],
  [
    "T20",
    "Mumbai vs Bengaluru",
    "Wankhede Stadium, Mumbai",
    "Sports",
    1299,
    2,
    5,
  ],
  ["RED", "Carmen", "Royal Opera House, Mumbai", "Theatre", 899, 3, 6],
  ["PRISM", "Prism Worlds", "NESCO, Mumbai", "Art", 699, 4, 7],
  ["BLUE", "Blue Note Sessions", "The Piano Man, Delhi", "Music", 799, 5, 9],
] as const;

export async function seed(pool: Pool) {
  await transaction(pool, async (client) => {
    for (const [code, name, venue, category, price, art, days] of samples) {
      await client.query(
        `INSERT INTO events(code,name,venue,category,price,art,seats,date,sample)
     VALUES($1,$2,$3,$4,$5,$6,96,((now() AT TIME ZONE 'Asia/Kolkata')::date + $7::integer + time '19:30') AT TIME ZONE 'Asia/Kolkata',true)
     ON CONFLICT(code) DO NOTHING`,
        [code, name, venue, category, price, art, days],
      );
    }
  });
}
