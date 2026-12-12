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

const lineup = {
  ECHO: [
    "Echo Valley, The Low Tides, Meera Sol",
    "A night of indie rock under the Mumbai sky. Meera Sol opens with an acoustic set before The Low Tides and Echo Valley take the main stage.",
  ],
  NOVA: [
    "Nora, DJ Ira",
    "Pune meets synth pop with Nora’s full live band and a closing DJ set.",
  ],
  HA: [
    "Dev Kapoor, Asha Rao, Kabir Nair",
    "Three local comics trade stories of city life in an intimate stand-up showcase.",
  ],
  T20: [
    "Mumbai XI, Bengaluru XI",
    "Twenty overs a side under the floodlights at Wankhede. Pick your view of the pitch.",
  ],
  RED: [
    "Mira Desai, Arjun Bose, Meridian Dance Company",
    "A contemporary dance adaptation of Carmen with live percussion and an ensemble cast.",
  ],
  PRISM: [
    "Studio Flux, Leena Das",
    "A live audiovisual performance built around shifting light, sound and digital sculpture.",
  ],
  BLUE: [
    "Amar Sen Quartet, Nina Vale",
    "A quartet, a guest vocalist and two sets of late-night jazz.",
  ],
};
export async function seed(pool: Pool) {
  await transaction(pool, async (client) => {
    for (const [code, name, venue, category, price, art, days] of samples) {
      await client.query(
        `INSERT INTO events(code,name,venue,category,price,art,seats,date,sample,zones)
     VALUES($1,$2,$3,$4,$5,$6,96,((now() AT TIME ZONE 'Asia/Kolkata')::date + $7::integer + time '19:30') AT TIME ZONE 'Asia/Kolkata',true,$8)
     ON CONFLICT(code) DO NOTHING`,
        [
          code,
          name,
          venue,
          category,
          price,
          art,
          days,
          JSON.stringify(
            code === "NOVA"
              ? [
                  { name: "Fan pit", capacity: 80, price: 2499 },
                  { name: "Gold circle", capacity: 160, price: 1599 },
                  { name: "General floor", capacity: 350, price: 799 },
                ]
              : [],
          ),
        ],
      );
      await client.query(
        "UPDATE events SET performers=$2,description=$3 WHERE sample AND code=$1 AND performers='' AND description=''",
        [code, ...lineup[code]],
      );
    }
  });
}
