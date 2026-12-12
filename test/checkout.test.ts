import { test } from "node:test";
import assert from "node:assert/strict";
import { catalog } from "./catalog.ts";
import { credentials } from "./fixture.ts";

test("reselecting or reopening checkout cannot extend a hold and abandoned windows cool down", async (t) => {
  const { request: r, fan, staff, path, db } = await catalog(t);
  const hold = (seat: number) =>
    r(path + "/holds", { tickets: 1, seats: [seat] }, fan);
  const first = await hold(1);
  const next = await hold(2);
  assert.equal(first.data.expires, next.data.expires);
  await r(path + "/holds/" + next.data.id, undefined, fan, "DELETE");
  assert.equal((await hold(3)).data.expires, first.data.expires);
  await db.query("UPDATE holds SET expires=now()-interval '1 second'");
  await db.query(
    "UPDATE checkout_windows SET deadline=now()-interval '1 second'",
  );
  assert.equal((await hold(3)).status, 429);
  assert.equal(
    (await r(path + "/holds", { tickets: 1, seats: [3] }, staff)).status,
    201,
  );
  await db.query(
    "UPDATE checkout_windows SET deadline=now()-interval '2 minutes'",
  );
  assert.equal((await hold(2)).status, 201);
});

test("a simulated payment issue refunds once and releases the entire hold", async (t) => {
  const { request, path, fan, list } = await catalog(t);
  const selection = { tickets: 3, seats: [1, 2, 3] };
  const hold = await request(path + "/holds", selection, fan);
  const fail = () =>
    request(
      path + "/book",
      {
        ...selection,
        holdId: hold.data.id,
        payment: "UPI",
        simulateIssue: true,
      },
      fan,
      "POST",
      "retry",
    );
  assert.equal((await fail()).status, 402);
  assert.equal((await fail()).status, 402);
  const bookings = (await request("/bookings/me", undefined, fan)).data;
  assert.equal(bookings.length, 1);
  assert.equal(bookings[0].status, "cancelled");
  assert.equal(bookings[0].refundBy, "2030-02-07");
  assert.equal((await list())[0].available, 4);
});

test("two groups of five compete for the same row and only one can pay", async (t) => {
  const { add, request, fan, db } = await catalog(t);
  const other = (
    await request("/auth/register", {
      ...credentials,
      email: "other@example.test",
    })
  ).data.token;
  const { data: e } = await add({ code: "GROUP", seats: 12 });
  const path = "/events/" + e.id;
  const orders = [
    [4, 5, 6, 7, 8],
    [5, 6, 7, 8, 9],
  ].map((seats) => ({ tickets: 5, seats, expectedPrice: e.price }));
  const users = [fan, other];
  const attempts = await Promise.all(
    orders.map((order, i) => request(path + "/holds", order, users[i])),
  );
  assert.deepEqual(attempts.map((a) => a.status).sort(), [201, 409]);
  const i = attempts.findIndex((a) => a.status === 201);
  const holdId = attempts[i].data.id;
  assert.equal(
    (await request(path + "/book", orders[1 - i], users[1 - i])).status,
    409,
  );
  assert.equal(
    (await request(path + "/book", { ...orders[i], holdId }, users[1 - i]))
      .status,
    409,
  );
  assert.equal(
    (await request(path + "/book", { ...orders[1 - i], holdId }, users[i]))
      .status,
    409,
  );
  const pay = () =>
    request(
      path + "/book",
      { ...orders[i], holdId },
      users[i],
      "POST",
      "purchase",
    );
  assert.equal((await pay()).status, 201);
  assert.equal((await pay()).status, 200);
  const current = (await db.query("SELECT * FROM catalog WHERE id=$1", [e.id]))
    .rows[0];
  assert.equal(current.available, 7);
  assert.deepEqual(current.taken, orders[i].seats);
});

test("stale groups of three and four leave the remaining seats untouched", async (t) => {
  const { request, fan, path, list, staff } = await catalog(t);
  await request(path + "/add-seats", { seats: 8 }, staff);
  await request(path + "/book", { tickets: 1, seats: [6] }, staff);
  for (const group of [
    [4, 5, 6],
    [5, 6, 7, 8],
  ]) {
    const conflict = await request(
      path + "/holds",
      { tickets: group.length, seats: group },
      fan,
    );
    assert.equal(conflict.status, 409);
    assert.deepEqual((await list())[0].taken, [6]);
  }
});
test("abandoned and expired checkouts release the complete group", async (t) => {
  const { request, fan, path, db, list } = await catalog(t);
  const order = { tickets: 3, seats: [1, 2, 3] };
  const reserve = () => request(path + "/holds", order, fan);
  const first = await reserve();
  assert.equal(first.status, 201);
  assert.equal((await list())[0].available, 1);
  await request(path + "/holds/" + first.data.id, undefined, fan, "DELETE");
  assert.equal((await list())[0].available, 4);
  const second = await reserve();
  await db.query("UPDATE holds SET expires=now()-interval '1 second'");
  assert.equal((await list())[0].available, 4);
  assert.equal(
    (await request(path + "/book", { ...order, holdId: second.data.id }, fan))
      .status,
    409,
  );
});
test("a group can reclaim seats that expired while waiting for the event lock", async (t) => {
  const { request, fan, staff, path, db, list } = await catalog(t);
  const group = { tickets: 3, seats: [1, 2, 3] };
  assert.equal((await request(path + "/holds", group, fan)).status, 201);
  const blocker = await db.connect();
  try {
    await blocker.query("BEGIN");
    await blocker.query("SELECT id FROM events FOR UPDATE");
    const pending = request(path + "/holds", group, staff);
    const deadline = Date.now() + 5000;
    while (true) {
      const blocked = await blocker.query(
        "SELECT 1 FROM pg_locks WHERE NOT granted AND pg_backend_pid() = ANY(pg_blocking_pids(pid))",
      );
      if (blocked.rowCount) break;
      assert.ok(
        Date.now() < deadline,
        "the second buyer should wait for the lock",
      );
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    await blocker.query("UPDATE holds SET expires=statement_timestamp()");
    await blocker.query("COMMIT");
    assert.equal((await pending).status, 201);
    assert.deepEqual((await list())[0].held, group.seats);
  } finally {
    blocker.release(true);
  }
});

test("cancelled tickets receive a simulated refund window skipping weekends", async (t) => {
  const { request, fan, path } = await catalog(t);
  const b = (await request(path + "/book", { tickets: 2 }, fan)).data;
  const cancel = await request("/bookings/" + b.id + "/cancel", {}, fan);
  assert.equal(cancel.status, 200);
  assert.equal(cancel.data.refundFrom, "2030-02-06");
  assert.equal(cancel.data.refundBy, "2030-02-07");
  assert.equal(
    (await request("/bookings/me", undefined, fan)).data[0].refundBy,
    "2030-02-07",
  );
});
