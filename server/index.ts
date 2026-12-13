import express from "express";
import { database, migrate } from "./db.ts";
import { createApp } from "./app.ts";
import { seed } from "./seed.ts";
import { upstash } from "./cache.ts";
import { liveServer } from "./live.ts";

const { DATABASE_URL, ADMIN_EMAIL, ADMIN_PASSWORD, PORT, SEED } = process.env;
const pool = database(DATABASE_URL ?? "");
await migrate(pool);
if (SEED === "true") await seed(pool);
const admin =
  ADMIN_EMAIL && ADMIN_PASSWORD
    ? { email: ADMIN_EMAIL, password: ADMIN_PASSWORD }
    : undefined;
const cache = upstash(
  process.env.UPSTASH_REDIS_REST_URL,
  process.env.UPSTASH_REDIS_REST_TOKEN,
);
const app = await createApp(pool, Date.now, admin, cache);
if (process.argv.includes("--dev")) {
  const { createServer } = await import("vite");
  const vite = await createServer({ server: { middlewareMode: true } });
  app.use(vite.middlewares);
} else app.use(express.static("dist"));
const port = Number(PORT ?? 3000);
liveServer(app, pool).listen(port, process.env.HOST ?? "127.0.0.1", () =>
  console.log("Frontrow listening on port " + port),
);
