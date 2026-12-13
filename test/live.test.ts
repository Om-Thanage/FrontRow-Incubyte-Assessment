import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { WebSocket } from "ws";
import { createApp } from "../server/app.ts";
import { liveServer } from "../server/live.ts";
import { catalog } from "./catalog.ts";

test("a waking instance draws overdue admissions before answering and notifies connected clients", async (t) => {
  const { db, request, path, staff, fan } = await catalog(t);
  await request(path, { waitingRoom: true }, staff, "PUT");
  await request(path + "/queue", {}, fan);
  await db.query("UPDATE events SET next_draw=now()-interval '1 second'");

  const app = await createApp(db, () => Date.parse("2030-02-01T00:00:00Z"));
  const server = liveServer(app, db, true).listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const host = "127.0.0.1:" + address.port;
  const socket = new WebSocket("ws://" + host + "/live");
  try {
    await once(socket, "open");
    const signal = AbortSignal.timeout(5000);
    const [response, [message]] = await Promise.all([
      fetch("http://" + host + "/api" + path + "/queue", {
        headers: { authorization: "Bearer " + fan },
        signal,
      }),
      once(socket, "message", { signal }),
    ]);
    assert.equal(response.status, 200);
    assert.ok((await response.json()).until);
    assert.equal(message.toString(), "refresh");
  } finally {
    socket.terminate();
    server.close();
  }
});
