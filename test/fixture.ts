import { randomBytes } from "node:crypto";
import { database, migrate } from "../server/db.ts";
import { once } from "node:events";
import type { TestContext } from "node:test";
import { createApp } from "../server/app.ts";

export const credentials = {
  email: "fan@example.test",
  password: "safe-test-pw",
};
export const admin = { email: "staff@example.test", password: "admin-test-pw" };

export async function fixture(
  t: TestContext,
  cache?: Parameters<typeof createApp>[3],
) {
  const schema = "test_" + randomBytes(8).toString("hex");
  const db = database(process.env.DATABASE_URL!, schema);
  await db.query("CREATE SCHEMA " + schema);
  await migrate(db);
  let time = Date.parse("2030-02-01T00:00:00Z");
  const mail: { to: string; code: string }[] = [];
  const app = await createApp(db, () => time, admin, cache, {
    key: randomBytes(32),
    send: async (to, code) => {
      mail.push({ to, code });
    },
  });
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await db.query("DROP SCHEMA " + schema + " CASCADE");
    await db.end();
  });
  const address = server.address();
  if (!address || typeof address === "string") throw Error("Missing port");
  const port = address.port;
  async function request(
    path: string,
    body?: unknown,
    token = "",
    method = body === undefined ? "GET" : "POST",
    key = "",
  ) {
    const response = await fetch("http://127.0.0.1:" + port + "/api" + path, {
      method,
      headers: {
        "Content-Type": "application/json",
        authorization: "Bearer " + token,
        ...(key ? { "Idempotency-Key": key } : {}),
      },
      body: JSON.stringify(body),
    });
    return {
      status: response.status,
      data: await response.json(),
      cache: response.headers.get("X-Catalog-Cache"),
    };
  }
  return {
    request,
    mail,
    db,
    setTime: (value: string) => (time = Date.parse(value)),
  };
}
