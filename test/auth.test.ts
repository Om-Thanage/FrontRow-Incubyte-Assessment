import { test } from "node:test";
import assert from "node:assert/strict";
import { fixture, credentials } from "./fixture.ts";

test("logout revokes only the submitted session", async (t) => {
  const { request } = await fixture(t);
  const first = (await request("/auth/register", credentials)).data.token;
  const second = (await request("/auth/login", credentials)).data.token;
  assert.equal((await request("/auth/logout", {}, first)).status, 200);
  assert.equal((await request("/events", undefined, first)).status, 401);
  assert.equal((await request("/events", undefined, second)).status, 200);
});

test("registration creates a fan even if the client requests admin rights", async (t) => {
  const { request } = await fixture(t);
  const result = await request("/auth/register", {
    ...credentials,
    role: "admin",
  });
  assert.equal(result.status, 201);
  assert.equal(result.data.user.role, "fan");
  assert.ok(result.data.token);
  assert.equal(result.data.user.password, undefined);
  assert.equal((await request("/events", {}, result.data.token)).status, 403);
  assert.equal(
    (
      await request("/auth/register", {
        ...credentials,
        email: "Fan@example.test",
      })
    ).status,
    409,
  );
});
test("login checks credentials, validates inputs and issues expiring tokens", async (t) => {
  const { request, setTime } = await fixture(t);
  assert.equal(
    (await request("/auth/register", { email: "oops", password: "x" })).status,
    400,
  );
  await request("/auth/register", credentials);
  assert.equal(
    (await request("/auth/login", { ...credentials, password: "incorrect" }))
      .status,
    401,
  );
  const { data, status } = await request("/auth/login", credentials);
  assert.equal(status, 200);
  for (const token of ["", "forged"])
    assert.equal((await request("/events", undefined, token)).status, 401);
  assert.equal((await request("/events", undefined, data.token)).status, 200);
  setTime("2030-02-03T00:00:00Z");
  assert.equal((await request("/events", undefined, data.token)).status, 401);
});
