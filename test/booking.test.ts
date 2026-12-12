import { test } from "node:test";
import assert from "node:assert/strict";
import { catalog, show } from "./catalog.ts";
import { credentials } from "./fixture.ts";

test("a database error during claim insertion rolls back the whole receipt", async (t) => {
  const { db, request, fan, path, list } = await catalog(t);
  await db.query(
    "ALTER TABLE claims ADD CONSTRAINT test_unavailable CHECK(seat<>2)",
  );
  const failed = await request(path + "/book", { tickets: 2 }, fan);
  assert.equal(failed.status, 500);
  assert.deepEqual((await request("/bookings/me", undefined, fan)).data, []);
  assert.equal((await list())[0].available, 4);
  assert.equal(
    (await request(path + "/book", { tickets: 1 }, fan)).status,
    201,
  );
});

test("capacity additions racing a sale preserve the inventory balance", async (t) => {
  const { request, fan, staff, path, list } = await catalog(t);
  const results = await Promise.all([
    request(path + "/book", { tickets: 3 }, fan),
    request(path + "/add-seats", { seats: 5 }, staff),
    request(path + "/add-seats", { seats: 2 }, staff),
  ]);
  assert.deepEqual(
    results.map((r) => r.status),
    [201, 200, 200],
  );
  const [event] = await list();
  assert.equal(event.seats, 11);
  assert.equal(event.available, 8);
});

test("counts and explicit seat lists must agree and be in range; failed groups consume nothing", async (t) => {
  const { request, path, fan, list } = await catalog(t);
  for (const tickets of [0, -1, 1.5, "1", null, undefined]) {
    assert.equal((await request(path + "/book", { tickets }, fan)).status, 400);
  }
  for (const seats of [[2], [1, 1], [1, 5], [0, 2]]) {
    assert.equal(
      (await request(path + "/book", { tickets: 2, seats }, fan)).status,
      400,
    );
  }
  assert.equal(
    (await request(path + "/book", { tickets: 5 }, fan)).status,
    409,
  );
  assert.equal((await list())[0].available, 4);
});
test("price snapshots, privacy and cancellation before start", async (t) => {
  const { request, path, fan, staff, list, event } = await catalog(t);
  const booking = await request(path + "/book", { tickets: 3 }, fan);
  assert.equal(booking.status, 201);
  assert.deepEqual(booking.data.seats, [1, 2, 3]);
  assert.equal(booking.data.total, 1501.65);
  assert.equal(booking.data.status, "confirmed");
  assert.equal(booking.data.eventId, event.id);
  assert.equal(booking.data.bookedAt, "2030-02-01T00:00:00.000Z");
  assert.equal((await list())[0].available, 1);
  assert.equal((await request(path, undefined, staff, "DELETE")).status, 409);
  await request(path, { price: 200 }, staff, "PUT");
  assert.equal(
    (await request("/bookings/me", undefined, fan)).data[0].total,
    1501.65,
  );
  assert.deepEqual((await request("/bookings/me", undefined, staff)).data, []);
  const url = "/bookings/" + booking.data.id + "/cancel";
  assert.equal((await request(url, {}, staff)).status, 403);
  const results = await Promise.all([
    request(url, {}, fan),
    request(url, {}, fan),
  ]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  assert.equal((await list())[0].available, 4);
  assert.equal(
    (await request("/bookings/me", undefined, fan)).data[0].status,
    "cancelled",
  );
  assert.equal(
    (await request(path + "/book", { tickets: 4 }, fan)).status,
    201,
  );
});
test("booking and cancellation close exactly at start", async (t) => {
  const { request, path, fan, setTime } = await catalog(t);
  const { data } = await request(path + "/book", { tickets: 1 }, fan);
  setTime(show.date);
  assert.equal(
    (await request(path + "/book", { tickets: 1 }, fan)).status,
    409,
  );
  assert.equal(
    (await request("/bookings/" + data.id + "/cancel", {}, fan)).status,
    409,
  );
});
test("overlapping groups from separate buyers cannot partially succeed", async (t) => {
  const { request, path, fan, list } = await catalog(t);
  const second = (
    await request("/auth/register", {
      ...credentials,
      email: "other@example.test",
    })
  ).data.token;
  const results = await Promise.all([
    request(path + "/book", { tickets: 2, seats: [1, 2] }, fan),
    request(path + "/book", { tickets: 2, seats: [2, 3] }, second),
  ]);
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
  assert.deepEqual(
    (await list())[0].taken,
    results.find((r) => r.status === 201)!.data.seats,
  );
});
test("a burst of 32 requests sells exactly four seats", async (t) => {
  const { request, path, fan, list } = await catalog(t);
  const results = await Promise.all(
    Array.from({ length: 32 }, () =>
      request(path + "/book", { tickets: 1 }, fan),
    ),
  );
  assert.equal(results.filter((r) => r.status === 201).length, 4);
  assert.equal(results.filter((r) => r.status === 409).length, 28);
  assert.deepEqual((await list())[0].taken, [1, 2, 3, 4]);
});
test("a retried request returns the same receipt, never a second order", async (t) => {
  const { request, path, fan, list } = await catalog(t);
  const retry = (tickets: number) =>
    request(path + "/book", { tickets }, fan, "POST", "same-click");
  const results = await Promise.all([retry(2), retry(2)]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 201]);
  assert.equal(results[0].data.id, results[1].data.id);
  assert.equal((await retry(1)).status, 409);
  assert.equal((await list())[0].available, 2);
});
test("stale prices do not silently charge a different total", async (t) => {
  const { request, path, fan } = await catalog(t);
  assert.equal(
    (await request(path + "/book", { tickets: 1, expectedPrice: 350 }, fan))
      .status,
    409,
  );
});
