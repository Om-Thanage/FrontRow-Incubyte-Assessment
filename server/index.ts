import express from "express";
import { database, migrate } from "./db.ts";
import { createApp } from "./app.ts";
import { seed } from "./seed.ts";
import { upstash } from "./cache.ts";
import { WebSocketServer, WebSocket } from "ws";
import { processDue } from "./waitlist.ts";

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
const server = app.listen(port, process.env.HOST ?? "127.0.0.1", () =>
  console.log("Frontrow listening on port " + port),
);
// Broadcast a refresh signal only. Every client reloads through its own authenticated API.
const sockets = new WebSocketServer({ server, path: "/live", maxPayload: 128 });
function broadcast() {
  for (const socket of sockets.clients)
    if (socket.readyState === WebSocket.OPEN) socket.send("refresh");
}
app.locals.publish = broadcast;
let running = false;
setInterval(async () => {
  if (running) return;
  running = true;
  try {
    if (await processDue(pool)) broadcast();
  } catch {
    console.warn("Inventory check failed. Retrying shortly.");
  } finally {
    running = false;
  }
}, 10000).unref();
