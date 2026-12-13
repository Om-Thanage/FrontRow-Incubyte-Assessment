import { test } from "node:test";
import assert from "node:assert/strict";
import { fixture, admin } from "./fixture.ts";
import { show } from "./catalog.ts";

test("cached catalog isolates public listings, bypasses user data and invalidates on writes", async (t) => {
  const entries = new Map<string, string>();
  let offline = false;
  const { request } = await fixture(t, async (args) => {
    if (offline) throw Error("Redis down");
    if (args[0] === "MGET") return ["0", entries.get(args[2]) ?? null];
    if (args[2] === "2") entries.set(args[4], args[6]);
    else entries.clear();
  });
  const token = (await request("/auth/login", admin)).data.token;
  const list = () => request("/events", undefined, token);
  assert.equal((await list()).cache, "MISS");
  assert.equal((await list()).cache, "HIT");
  assert.equal(
    (await request("/events?path=events", undefined, token)).cache,
    "HIT",
  );
  assert.equal(
    (await request("/events?path=events&q=music", undefined, token)).cache,
    null,
  );
  assert.equal((await request("/events")).status, 401);
  const event = (await request("/events", show, token)).data;
  assert.equal((await list()).cache, "MISS");
  assert.equal((await list()).data[0].id, event.id);
  assert.deepEqual((await request("/preview")).data, []);
  assert.equal((await request("/bookings/me", undefined, token)).cache, null);
  assert.equal(
    (await request("/events?fresh=1", undefined, token)).cache,
    null,
  );
  await request("/events/" + event.id + "/book", { tickets: 2 }, token);
  assert.equal((await list()).data[0].available, 2);
  offline = true;
  const result = await list();
  assert.equal(result.cache, "BYPASS");
  assert.equal(result.data[0].available, 2);
});
