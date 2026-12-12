import { test } from "node:test";
import assert from "node:assert/strict";
import { catalog, show } from "./catalog.ts";

test("the guest preview excludes admin-created listings", async (t) => {
  const { request } = await catalog(t);
  assert.deepEqual((await request("/preview")).data, []);
  assert.equal((await request("/events/search")).status, 401);
});

test("admins manage event details and inventory, codes are unique even on update", async (t) => {
  const { request, add, staff, fan, event, path, list } = await catalog(t);
  assert.ok(event.id);
  assert.equal(event.available, 4);
  assert.equal((await add({ code: "live" })).status, 409);
  assert.equal((await add({ code: "OTHER", seats: 0 })).status, 201);
  for (const [url, method] of [
    [path, "PUT"],
    [path, "DELETE"],
    [path + "/add-seats", "POST"],
  ]) {
    assert.equal((await request(url, show, fan, method)).status, 403);
  }
  assert.equal(
    (await request(path, { code: "OTHER" }, staff, "PUT")).status,
    409,
  );
  assert.equal(
    (await request(path, { name: "Blue Nights" }, staff, "PUT")).data.name,
    "Blue Nights",
  );
  assert.equal(
    (await request(path + "/add-seats", { seats: 5 }, staff)).data.available,
    9,
  );
  for (const seats of [-1, 0, 1.5, "2"])
    assert.equal(
      (await request(path + "/add-seats", { seats }, staff)).status,
      400,
    );
  assert.equal((await request(path, undefined, staff, "DELETE")).status, 200);
  assert.equal((await list()).length, 1);
});
test("combine case-insensitive search with inclusive IST dates and rupee bounds", async (t) => {
  const { add, list, event, setTime } = await catalog(t);
  await add({
    code: "LATE",
    date: "2030-02-02T00:00:00+05:30",
    price: 600,
    name: "Jazz",
    venue: "Pune",
    category: "Club",
  });
  assert.deepEqual(
    (await list()).map((e: typeof show) => e.name),
    ["Blue Hour", "Jazz"],
  );
  for (const filter of [
    "name=hour",
    "venue=ncpa",
    "category=music",
    "from=2030-02-01&to=2030-02-01",
    "maxPrice=500.55&minPrice=500.55",
    "q=mumbai",
  ]) {
    assert.deepEqual(await list("/search?" + filter), [event]);
  }
  assert.deepEqual(await list("/search?q=jazz&maxPrice=550"), []);
  setTime(show.date);
  assert.equal((await list()).length, 1);
});
test("reject malformed events, inverted filters and unknown ids", async (t) => {
  const { request, add, staff } = await catalog(t);
  for (const fields of [
    { price: -1 },
    { price: 1.111 },
    { seats: 1.1 },
    { date: "not a date" },
    { name: " " },
  ])
    assert.equal((await add(fields)).status, 400);
  assert.equal(
    (await request("/events/search?maxPrice=2&minPrice=3", undefined, staff))
      .status,
    400,
  );
  assert.equal(
    (await request("/events/" + crypto.randomUUID(), {}, staff, "DELETE"))
      .status,
    404,
  );
});
