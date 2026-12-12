import { test } from "node:test";
import assert from "node:assert/strict";
import { catalog } from "./catalog.ts";
import { credentials, admin } from "./fixture.ts";

test("flexible checkout confirms one payer once and releases unpaid seats", async (t) => {
  const { request: r, path, fan, staff, list } = await catalog(t);
  const selection = { tickets: 3, seats: [1, 2, 3] };
  const hold = (await r(path + "/holds", selection, fan)).data;
  const group = await r(path + "/groups", { holdId: hold.id }, fan);
  assert.equal(group.status, 201);
  const url = "/groups/" + group.data.id;
  assert.equal(
    (await r(path + "/book", { ...selection, holdId: hold.id }, fan)).status,
    409,
  );
  const pay = () => r(url + "/pay", { share: 1 }, staff);
  const pair = await Promise.all([pay(), pay()]);
  assert.equal(pair[0].data.id, pair[1].data.id);
  assert.equal((await r(url + "/pay", { share: 1 }, fan)).status, 409);
  assert.equal((await r(url, undefined, staff, "DELETE")).status, 403);
  assert.equal((await r(url, undefined, fan, "DELETE")).status, 200);
  assert.deepEqual((await list())[0].taken, [1]);
  assert.equal((await r(url + "/pay", { share: 2 }, fan)).status, 409);
  assert.equal((await r("/bookings/me", undefined, staff)).data.length, 1);
});

test("standing split expires safely without releasing another buyer's hold", async (t) => {
  const { request: r, path, fan, staff, db, list } = await catalog(t);
  await r(
    path,
    { zones: [{ name: "Floor", capacity: 2, price: 700 }] },
    staff,
    "PUT",
  );
  const selection = { tickets: 2, zone: "Floor" };
  const h = (await r(path + "/holds", selection, fan)).data;
  const group = await r(path + "/groups", { holdId: h.id }, fan);
  assert.equal(group.status, 201);
  const url = "/groups/" + group.data.id;
  assert.equal((await r(url + "/pay", { share: 1 }, fan)).data.zone, "Floor");
  await db.query("UPDATE holds SET expires=now()-interval '1 minute'");
  assert.equal(
    (await r(path + "/holds", { tickets: 1, zone: "Floor" }, staff)).status,
    201,
  );
  assert.equal((await r(url + "/pay", { share: 2 }, fan)).status, 409);
  assert.equal((await list())[0].zones[0].held, 1);
});

test("a cancellation offers the waiting buyer a private ten-minute hold", async (t) => {
  const { request: r, path, fan, staff, list } = await catalog(t);
  const full = await r(path + "/book", { tickets: 4 }, fan);
  assert.equal((await r(path + "/waitlist", {}, staff)).status, 201);
  await r("/bookings/" + full.data.id + "/cancel", {}, fan);
  const offer = (await r("/activity", undefined, staff)).data.offers[0];
  assert.equal(offer.seats.length, 1);
  assert.equal((await list())[0].available, 3);
  assert.equal(
    (await r(path + "/book", { tickets: 1, seats: offer.seats }, fan)).status,
    409,
  );
  assert.equal(
    (
      await r(
        path + "/book",
        { tickets: 1, seats: offer.seats, holdId: offer.id },
        staff,
      )
    ).status,
    201,
  );
});

test("resale keeps the original price and can only transfer claims once", async (t) => {
  const { request: r, fan, staff, path, list } = await catalog(t);
  const orig = (await r(path + "/book", { tickets: 2 }, fan)).data;
  const url = "/bookings/" + orig.id;
  assert.equal(
    (await r(url + "/listing", { listed: true }, staff)).status,
    403,
  );
  assert.equal((await r(url + "/listing", { listed: true }, fan)).status, 200);
  await r(path, { price: 1200 }, staff, "PUT");
  const results = await Promise.all(
    [1, 2].map(() => r(url + "/buy", { total: orig.total }, staff)),
  );
  assert.deepEqual(results.map((a) => a.status).sort(), [201, 409]);
  assert.equal(results.find((a) => a.status === 201)!.data.total, orig.total);
  assert.equal((await list())[0].available, 2);
  assert.equal(
    (await r("/bookings/me", undefined, fan)).data[0].reason,
    "resold",
  );
});
test("transfers move ownership, event cancellation refunds paid orders once", async (t) => {
  const { request: r, fan, staff, path, list } = await catalog(t);
  const orig = (await r(path + "/book", { tickets: 2 }, fan)).data;
  const url = "/bookings/" + orig.id;
  assert.equal(
    (await r(url + "/transfer", { email: credentials.email }, staff)).status,
    403,
  );
  assert.equal(
    (await r(url + "/transfer", { email: admin.email }, fan)).status,
    200,
  );
  assert.equal((await r(url + "/cancel", {}, fan)).status, 403);
  assert.equal((await r("/bookings/me", undefined, staff)).data[0].id, orig.id);
  assert.equal((await r(path + "/cancel", {}, fan)).status, 403);
  const sales = await r(path + "/analytics", undefined, staff);
  assert.equal(sales.data.revenue, orig.total);
  assert.equal((await r(path + "/cancel", {}, staff)).data.refunded, 2);
  assert.equal((await list()).length, 0);
  const cancelled = (await r("/bookings/me", undefined, staff)).data[0];
  assert.equal(cancelled.reason, "event cancelled");
  assert.ok(cancelled.refundBy);
  assert.equal((await r(path + "/cancel", {}, staff)).status, 404);
});
test("queue gates direct purchases and holds, accessible pairs stay together", async (t) => {
  const { request: r, fan, staff, path } = await catalog(t);
  assert.equal(
    (
      await r(
        path,
        { accessRows: 1, waitingRoom: true, batchSize: 1 },
        staff,
        "PUT",
      )
    ).status,
    200,
  );
  assert.equal((await r(path + "/book", { tickets: 1 }, fan)).status, 403);
  assert.equal(
    (await r(path + "/holds", { tickets: 1, seats: [3] }, fan)).status,
    403,
  );
  await r(path + "/priority", { email: credentials.email }, staff);
  await r(path + "/queue", {}, fan);
  await r(path + "/queue", {}, staff);
  assert.equal((await r(path + "/draw", {}, fan)).status, 403);
  assert.equal((await r(path + "/draw", {}, staff)).data.admitted, 1);
  assert.ok((await r(path + "/queue", undefined, fan)).data.until);
  assert.equal(
    (await r(path + "/book", { tickets: 1, seats: [2] }, fan)).status,
    400,
  );
  assert.equal((await r(path + "/book", { tickets: 1 }, fan)).data.seats[0], 3);
  assert.equal(
    (
      await r(
        path + "/book",
        { tickets: 2, seats: [1, 2], accessible: true },
        fan,
      )
    ).status,
    201,
  );
});
