import { test } from "node:test";
import assert from "node:assert/strict";
import { TOTP } from "otpauth";
import { admin, credentials, fixture } from "./fixture.ts";

for (const profile of [admin, credentials])
  test(
    profile.email + " can verify an address, change passwords and reset once",
    async (t) => {
      const { request: r, mail, db, setTime } = await fixture(t);
      const login = profile === admin ? "/auth/login" : "/auth/register";
      const first = (await r(login, profile)).data;
      const other = (await r("/auth/login", profile)).data;
      const email = "real@example.test";
      const change = { email, password: profile.password };
      const send = () => r("/account/email", change, first.token);
      assert.equal(
        (
          await r(
            "/account/email",
            { ...change, password: "wrong-password" },
            first.token,
          )
        ).status,
        403,
      );
      assert.equal((await send()).status, 200);
      assert.equal(mail[0].to, email);
      const code = mail[0].code;
      assert.equal(
        (await r("/account/email/confirm", { code }, other.token)).status,
        400,
      );
      assert.equal(
        (await r("/auth/login", { email, password: profile.password })).status,
        401,
      );
      assert.equal(
        (await r("/account/email/confirm", { code }, first.token)).status,
        200,
      );
      assert.equal(
        (await r("/account/email/confirm", { code }, first.token)).status,
        400,
      );
      assert.equal((await r("/account", undefined, other.token)).status, 401);
      const signed = (
        await r("/auth/login", { email, password: profile.password })
      ).data;
      assert.equal(signed.user.role, first.user.role);
      assert.equal(signed.user.id, first.user.id);
      const pass = "a-long-new-password";
      assert.equal(
        (
          await r(
            "/account/password",
            { password: profile.password, newPassword: pass },
            first.token,
          )
        ).status,
        200,
      );
      assert.equal((await r("/account", undefined, signed.token)).status, 401);
      assert.equal(
        (await r("/auth/login", { email, password: profile.password })).status,
        401,
      );
      assert.equal(
        (await r("/auth/login", { email, password: pass })).status,
        200,
      );
      const forgot = await r("/auth/forgot", { email });
      assert.equal(forgot.status, 202);
      assert.deepEqual(
        forgot.data,
        (await r("/auth/forgot", { email: "unknown@example.test" })).data,
      );
      const reset = () =>
        r("/auth/reset", {
          email,
          code: mail.at(-1)!.code,
          newPassword: "another-password",
        });
      assert.equal(mail.length, 2);
      assert.ok(
        !JSON.stringify(
          (await db.query("SELECT * FROM account_codes")).rows,
        ).includes(mail[1].code),
      );
      setTime("2030-02-01T00:11:00Z");
      assert.equal((await reset()).status, 400);
      await r("/auth/forgot", { email });
      assert.deepEqual(
        (await Promise.all([reset(), reset()])).map((x) => x.status).sort(),
        [200, 400],
      );
      assert.equal((await r("/account", undefined, first.token)).status, 401);
      assert.equal(
        (await r("/auth/login", { email, password: "another-password" }))
          .status,
        200,
      );
    },
  );
test("session revocation is owner scoped and never exposes tokens", async (t) => {
  const { request: r } = await fixture(t);
  const a = (await r("/auth/login", admin)).data.token;
  const b = (await r("/auth/login", admin)).data.token;
  const fan = (await r("/auth/register", credentials)).data.token;
  const { sessions } = (await r("/account", undefined, a)).data;
  assert.equal(sessions.length, 2);
  assert.ok(!JSON.stringify(sessions).includes(a));
  const target = sessions.find((x: { current: boolean }) => !x.current);
  const path = "/account/sessions/" + target.id;
  assert.equal((await r(path, undefined, fan, "DELETE")).status, 404);
  assert.equal((await r(path, undefined, a, "DELETE")).status, 200);
  assert.equal((await r("/account", undefined, b)).status, 401);
  assert.equal((await r("/account", undefined, a)).status, 200);
});
test("two-factor enrollment requires proof, prevents replay and preserves protection after reset", async (t) => {
  const { request: r, db, setTime, mail } = await fixture(t);
  const token = (await r("/auth/register", credentials)).data.token;
  const { secret, qr } = (await r("/account/totp/start", credentials, token))
    .data;
  assert.match(qr, /^data:image\/png/);
  const generator = new TOTP({ secret });
  const time = "2030-02-01T00:00:00Z";
  const code = generator.generate({ timestamp: Date.parse(time) });
  const enable = await r("/account/totp/enable", { code }, token);
  assert.equal(enable.status, 200);
  const backup = enable.data.codes[0];
  const stored = (await db.query("SELECT * FROM users WHERE role='fan'"))
    .rows[0];
  assert.ok(
    !JSON.stringify(stored).includes(secret) &&
      !JSON.stringify(stored).includes(backup),
  );
  const login = (factor?: string) =>
    r("/auth/login", { ...credentials, factor });
  assert.deepEqual((await login()).data, { requiresFactor: true });
  assert.equal((await login(code)).status, 403);
  setTime("2030-02-01T00:01:00Z");
  const next = generator.generate({ timestamp: Date.parse(time) + 60000 });
  assert.deepEqual(
    (await Promise.all([login(next), login(next)])).map((x) => x.status).sort(),
    [200, 403],
  );
  assert.equal((await login(backup)).status, 200);
  assert.equal((await login(backup)).status, 403);
  assert.equal(
    (await r("/account/totp/disable", credentials, token)).status,
    403,
  );
  await r("/auth/forgot", { email: credentials.email });
  const updated = { email: credentials.email, password: "new-password-456" };
  await r("/auth/reset", {
    ...updated,
    code: mail[0].code,
    newPassword: updated.password,
  });
  assert.deepEqual((await r("/auth/login", updated)).data, {
    requiresFactor: true,
  });
  const session = await r("/auth/login", {
    ...updated,
    factor: enable.data.codes[1],
  });
  assert.equal(
    (
      await r(
        "/account/totp/disable",
        { ...updated, factor: enable.data.codes[2] },
        session.data.token,
      )
    ).status,
    200,
  );
  assert.ok((await r("/auth/login", updated)).data.token);
});
test("repeated reset attempts hit a limit even for nonexistent accounts", async (t) => {
  const { request: r } = await fixture(t);
  for (let i = 0; i < 5; i++)
    assert.equal(
      (
        await r("/auth/reset", {
          email: credentials.email,
          code: "12345678",
          newPassword: "long-password",
        })
      ).status,
      400,
    );
  assert.equal(
    (
      await r("/auth/reset", {
        email: credentials.email,
        code: "12345678",
        newPassword: "long-password",
      })
    ).status,
    429,
  );
});
