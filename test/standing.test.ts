import { test } from "node:test";
import assert from "node:assert/strict";
import { catalog } from "./catalog.ts";

const pit = { name: "Fan pit", capacity: 4, price: 1999 };
const floor = { name: "General", capacity: 6, price: 750 };
const zones = [pit, floor];
const group = { zone: pit.name, tickets: 3, expectedPrice: pit.price };

test("only organizers can set distinct standing zones, with separate fixed prices", async (t) => {
  const { request, fan, staff, path, list } = await catalog(t);
  const edit = (zones: (typeof pit)[], token = staff) =>
    request(path, { zones }, token, "PUT");
  assert.equal((await edit(zones, fan)).status, 403);
  for (const invalid of [
    [pit, { ...pit, name: " FAN PIT " }],
    [{ ...pit, capacity: 0 }],
    [{ ...pit, price: -1 }],
  ])
    assert.equal((await edit(invalid)).status, 400);
  const result = await edit(zones);
  assert.equal(result.status, 200);
  assert.equal(result.data.available, 14);
  assert.equal((await list("/search?minPrice=1900"))[0].zones[0].available, 4);
  assert.equal((await list("/search?minPrice=800&maxPrice=900")).length, 0);
  assert.equal(
    (await request(path + "/book", { ...group, seats: [1, 2, 3] }, fan)).status,
    400,
  );
  assert.equal(
    (await request(path + "/book", { ...group, expectedPrice: 1 }, fan)).status,
    409,
  );
  assert.equal(
    (await request(path + "/book", { ...group, zone: "Backstage" }, fan))
      .status,
    409,
  );
  assert.equal(
    (await request(path + "/book", { tickets: 5 }, fan)).status,
    409,
  );
});

test("competing standing groups stay in their chosen zone and leave numbered seats alone", async (t) => {
  const { request, fan, staff, path, list } = await catalog(t);
  await request(path, { zones }, staff, "PUT");
  const buyers = [fan, staff];
  const attempts = await Promise.all(
    buyers.map((b) => request(path + "/holds", group, b)),
  );
  assert.deepEqual(attempts.map((a) => a.status).sort(), [201, 409]);
  const winner = attempts.findIndex((a) => a.status === 201);
  const token = buyers[winner];
  const hold = attempts[winner].data;
  assert.deepEqual(hold.seats, []);
  assert.equal(hold.zone, pit.name);
  assert.equal((await list())[0].zones[0].held, 3);
  assert.equal((await request(path, { zones: [] }, staff, "PUT")).status, 409);
  const order = { ...group, holdId: hold.id, payment: "UPI" };
  assert.equal(
    (
      await request(
        path + "/book",
        { ...order, zone: floor.name, expectedPrice: floor.price },
        token,
      )
    ).status,
    409,
  );
  const pay = () => request(path + "/book", order, token, "POST", hold.id);
  const receipt = await pay();
  assert.equal(receipt.status, 201);
  assert.equal(receipt.data.zone, pit.name);
  assert.deepEqual(receipt.data.seats, []);
  assert.equal(receipt.data.total, 5997);
  assert.equal((await pay()).data.id, receipt.data.id);
  assert.equal(
    (await request(path + "/book", group, buyers[1 - winner])).status,
    409,
  );
  assert.equal(
    (await request(path + "/book", { tickets: 6, zone: floor.name }, fan))
      .status,
    201,
  );
  const event = (await list())[0];
  assert.equal(event.available, 5);
  assert.deepEqual(event.taken, []);
  assert.equal(event.zones[1].available, 0);
  assert.equal(
    (await request("/bookings/" + receipt.data.id + "/cancel", {}, token))
      .status,
    200,
  );
  assert.equal((await list())[0].zones[0].available, 4);
});

test("standing-only shows require a zone and failed payments release every pass", async (t) => {
  const { request, staff, fan, add, db } = await catalog(t);
  const created = await add({ code: "FLOOR", seats: 0, price: 0, zones });
  assert.equal(created.data.available, 10);
  const path = "/events/" + created.data.id;
  assert.equal(
    (await request(path + "/book", { tickets: 1 }, fan)).status,
    400,
  );
  const hold = await request(path + "/holds", group, fan);
  assert.equal(hold.status, 201);
  await db.query("UPDATE holds SET expires=now()-interval '1 second'");
  const next = await request(path + "/holds", group, staff);
  assert.equal(next.status, 201);
  assert.equal(
    (
      await request(
        path + "/book",
        {
          ...group,
          holdId: next.data.id,
          payment: "Card",
          simulateIssue: true,
        },
        staff,
      )
    ).status,
    402,
  );
  assert.equal(
    (await request(path + "/book", { tickets: 4, zone: pit.name }, fan)).status,
    201,
  );
});
