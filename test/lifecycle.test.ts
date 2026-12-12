import { test } from "node:test";
import assert from "node:assert/strict";
import { catalog } from "./catalog.ts";
import { credentials, admin } from "./fixture.ts";
import { processDue } from "../server/waitlist.ts";

test("the background worker draws a batch and rolls an expired standing offer to the next fan", async (t) => {
  const { request: r, fan, staff, path, db } = await catalog(t);
  await r(
    path,
    { zones: [{ name: "Pit", capacity: 1, price: 750 }] },
    staff,
    "PUT",
  );
  const event = (await r(path + "/book", { zone: "Pit", tickets: 1 }, fan))
    .data;
  await r(path + "/waitlist", { zone: "Pit" }, staff);
  await r(path + "/waitlist", { zone: "Pit" }, fan);
  await r("/bookings/" + event.id + "/cancel", {}, fan);
  const activity = () => r("/activity", undefined, fan);
  assert.equal((await activity()).data.offers.length, 0);
  await db.query("UPDATE holds SET expires=now()-interval '1 second'");
  await r(path, { waitingRoom: true }, staff, "PUT");
  await r(path + "/queue", {}, staff);
  await db.query("UPDATE events SET next_draw=now()-interval '1 second'");
  assert.ok(await processDue(db));
  assert.ok((await r(path + "/queue", undefined, staff)).data.until);
  const offer = (await activity()).data.offers[0];
  assert.equal(offer.zone, "Pit");
  assert.equal(
    (
      await r(
        path + "/book",
        { zone: "Pit", tickets: 1, holdId: offer.id },
        fan,
      )
    ).status,
    201,
  );
});

test("paid split shares stay private, can be resold at face value, and show up in listings", async (t) => {
  const { request: r, fan, staff, path } = await catalog(t);
  const hold = await r(path + "/holds", { seats: [2, 3], tickets: 2 }, fan);
  const id = hold.data.id;
  await r(
    path + "/groups",
    { holdId: id, payShare: 1, expectedPrice: hold.data.price },
    fan,
  );
  const url = "/groups/" + id;
  const paid = await r(url + "/pay", { share: 1 }, fan);
  const guest = await r(url, undefined, staff);
  assert.equal(guest.data.shares[0].paid, true);
  assert.equal(guest.data.shares[0].mine, false);
  assert.equal(guest.data.shares[1].available, true);
  assert.equal(guest.data.leader, false);
  const order = "/bookings/" + paid.data.id;
  await r(order + "/listing", { listed: true }, fan);
  const available = (await r(path + "/resale", undefined, staff)).data;
  assert.equal(available.length, 1);
  assert.equal(available[0].owner, undefined);
  assert.equal((await r(order + "/buy", { total: 1 }, staff)).status, 409);
  await r(order + "/listing", { listed: false }, fan);
  assert.equal((await r(path + "/resale", undefined, staff)).data.length, 0);
});

test("flexible checkout confirms one payer once and releases unpaid seats", async (t) => {
  const { request: r, path, fan, staff, list } = await catalog(t);
  const selection = { tickets: 3, seats: [1, 2, 3] };
  const hold = (await r(path + "/holds", selection, fan)).data;
  assert.equal(
    (await r(path + "/groups", { holdId: hold.id }, fan)).status,
    400,
  );
  const start = { holdId: hold.id, payShare: 2, expectedPrice: hold.price };
  const group = await r(path + "/groups", start, fan);
  assert.equal(group.status, 201);
  assert.equal((await r(path + "/groups", start, fan)).data.id, group.data.id);
  assert.deepEqual(
    (await r("/bookings/me", undefined, fan)).data.map(
      (b: { seats: number[] }) => b.seats,
    ),
    [[2]],
  );
  assert.equal(
    (await r(path + "/holds", { tickets: 1, seats: [4] }, fan)).status,
    429,
  );
  assert.ok(Date.parse(group.data.expires) <= Date.now() + 181000);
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
  assert.deepEqual((await list())[0].taken, [1, 2]);
  assert.equal((await r(url + "/pay", { share: 3 }, fan)).status, 409);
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
  const group = await r(
    path + "/groups",
    { holdId: h.id, payShare: 1, expectedPrice: 700 },
    fan,
  );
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

test("a cancellation offers the waiting buyer a private two-minute hold", async (t) => {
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
