import { test } from "node:test";
import assert from "node:assert/strict";
import { catalog } from "./catalog.ts";

test("lineups appear in search and authenticated fans can update one public review", async (t) => {
  const { request, staff, fan, path, list } = await catalog(t);
  const change = await request(
    path,
    { performers: "Noor, The Lights", description: "A live session." },
    staff,
    "PUT",
  );
  assert.equal(change.status, 200);
  assert.equal(
    (await list("/search?q=noor"))[0].description,
    "A live session.",
  );
  const url = path + "/reviews";
  const body = { rating: 4, comment: "Loved this set" };
  assert.equal((await request(url, body, "", "PUT")).status, 401);
  assert.equal(
    (await request(url, { ...body, rating: 6 }, fan, "PUT")).status,
    400,
  );
  assert.equal((await request(url, body, fan, "PUT")).status, 200);
  await request(url, { ...body, rating: 5 }, fan, "PUT");
  const results = await request(url, undefined, staff);
  assert.equal(results.data.length, 1);
  assert.equal(results.data[0].rating, 5);
  assert.equal(results.data[0].mine, false);
  assert.equal(results.data[0].email, undefined);
  assert.equal((await request(url, undefined, fan)).data[0].mine, true);
  assert.equal((await request("/preview" + url)).status, 404);
});
test("invalid IDs and oversized requests produce clear errors", async (t) => {
  const { request, fan, path } = await catalog(t);
  assert.equal(
    (
      await request(
        path + "/book",
        { tickets: 1, extra: "a".repeat(25000) },
        fan,
      )
    ).status,
    413,
  );
  const invalid = await request("/events/bad/book", { tickets: 1 }, fan);
  assert.equal(invalid.status, 400);
  assert.match(invalid.data.error, /ID/i);
});
