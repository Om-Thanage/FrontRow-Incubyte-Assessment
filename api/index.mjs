import { createApp } from "../server/app.ts";
import { upstash } from "../server/cache.ts";
import { database } from "../server/db.ts";
import { liveServer } from "../server/live.ts";

// Schema setup and admin creation are separate from production cold starts.
const pool = database(process.env.DATABASE_URL);
const cache = upstash(
  process.env.UPSTASH_REDIS_REST_URL,
  process.env.UPSTASH_REDIS_REST_TOKEN,
);
const app = await createApp(pool, Date.now, undefined, cache);
export default liveServer(app, pool, true);
