import { createServer } from "node:http";
import type { Express } from "express";
import type { Pool } from "pg";
import { WebSocketServer, WebSocket } from "ws";
import { processDue } from "./waitlist.ts";

export function liveServer(app: Express, pool: Pool, onDemand = false) {
  pool.on("error", () => console.warn("Idle database connection lost."));
  const server = createServer(async (req, res) => {
    // An idle function can sleep between requests. Catch up before serving buyers.
    if (onDemand && req.headers.authorization) await sweep();
    app(req, res);
  });
  const sockets = new WebSocketServer({ server, path: "/live", maxPayload: 128 });
  sockets.on("connection", (socket) => {
    socket.on("error", () => socket.terminate());
  });
  function broadcast() {
    for (const socket of sockets.clients)
      if (socket.readyState === WebSocket.OPEN) socket.send("refresh");
  }
  app.locals.publish = broadcast;

  let pending: Promise<void> | undefined;
  let nextCheck = 0;
  function sweep() {
    if (pending) return pending;
    if (Date.now() < nextCheck) return;
    nextCheck = Date.now() + 10000;
    pending = processDue(pool)
      .then((changed) => {
        if (changed) broadcast();
      })
      .catch(() => console.warn("Inventory check failed. Retrying shortly."))
      .finally(() => {
        pending = undefined;
      });
    return pending;
  }
  const timer = setInterval(() => {
    if (!onDemand || sockets.clients.size) void sweep();
  }, 10000);
  timer.unref();
  server.on("close", () => clearInterval(timer));
  return server;
}
