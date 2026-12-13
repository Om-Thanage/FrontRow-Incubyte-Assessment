import { randomBytes, randomInt } from "node:crypto";
import type { Response, Router } from "express";
import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import { TOTP, Secret } from "otpauth";
import QRCode from "qrcode";
import { transaction } from "./db.ts";
import { Problem } from "./problem.ts";
import {
  type AccountServices,
  type User,
  address,
  password,
  factor,
  digest,
  encode,
  matches,
  limit,
  proof,
  seal,
  checkTimeCode,
  verifyFactor,
  keyFor,
} from "./security.ts";

const challenge = z.object({ password, factor });
const emailCode = z.string().regex(/^\d{8}$/, "Enter the 8-digit code.");
const invalid = () =>
  new Problem(
    400,
    "Invalid or expired code. Check your latest email or request a new code.",
  );
function mailer(s: AccountServices) {
  keyFor(s);
  if (!s.send)
    throw new Problem(
      503,
      "Email delivery is not configured yet. Please try again later.",
    );
  return s.send;
}

async function issue(
  c: PoolClient,
  id: string,
  purpose: string,
  value: string,
  expires: number,
  target?: string,
  session?: string,
) {
  await c.query(
    `INSERT INTO account_codes(owner,purpose,proof,expires,target,session_digest) VALUES ($1,$2,$3,$4,$5,$6)
 ON CONFLICT(owner,purpose) DO UPDATE SET proof=$3,expires=$4,target=$5,session_digest=$6`,
    [id, purpose, value, new Date(expires), target, session],
  );
}
async function consume(
  c: PoolClient,
  id: string,
  purpose: string,
  now: number,
  session?: string,
) {
  const row = (
    await c.query(
      "DELETE FROM account_codes WHERE owner=$1 AND purpose=$2 AND expires>$3 AND session_digest IS NOT DISTINCT FROM $4 RETURNING proof,target",
      [id, purpose, new Date(now), session],
    )
  ).rows[0];
  if (!row) throw invalid();
  return row;
}
async function revoke(c: PoolClient, id: string, keep?: string) {
  await c.query(
    "DELETE FROM sessions WHERE owner=$1 AND digest IS DISTINCT FROM $2",
    [id, keep],
  );
  await c.query("DELETE FROM account_codes WHERE owner=$1", [id]);
}
const newCode = () => randomInt(100000000).toString().padStart(8, "0");

export function recoveryRoutes(
  api: Router,
  db: Pool,
  now: () => number,
  s: AccountServices,
) {
  api.post("/auth/forgot", async (req, res) => {
    const email = address.parse(req.body?.email);
    const send = mailer(s);
    await limit(db, "forgot:" + email, 3, now());
    if (process.env.VERCEL)
      await limit(
        db,
        "source:" + (req.get("x-vercel-forwarded-for") || req.ip),
        10,
        now(),
      );
    const code = newCode();
    const deliver = async () => {
      const id = await transaction(db, async (c) => {
        const user = (
          await c.query("SELECT id FROM users WHERE email=$1 FOR UPDATE", [
            email,
          ])
        ).rows[0];
        if (!user) return;
        await issue(
          c,
          user.id,
          "reset",
          proof(s, user.id, "reset", code),
          now() + 600000,
          email,
        );
        return user.id;
      });
      if (id) await send(email, code, "reset");
    };
    // Keep the public response independent of whether the address is registered.
    const work = deliver().catch(() =>
      console.warn("Password recovery delivery failed."),
    );
    if (s.defer) s.defer(work);
    else await work;
    res.status(202).json({ ok: true });
  });
  api.post("/auth/reset", async (req, res) => {
    const input = z
      .object({ email: address, code: emailCode, newPassword: password })
      .parse(req.body);
    await limit(db, "reset:" + input.email, 5, now());
    await transaction(db, async (c) => {
      const user = (
        await c.query("SELECT id FROM users WHERE email=$1 FOR UPDATE", [
          input.email,
        ])
      ).rows[0];
      if (!user) throw invalid();
      const row = await consume(c, user.id, "reset", now());
      if (
        row.target !== input.email ||
        row.proof !== proof(s, user.id, "reset", input.code)
      )
        throw invalid();
      await c.query("UPDATE users SET password=$1 WHERE id=$2", [
        await encode(input.newPassword),
        user.id,
      ]);
      await revoke(c, user.id);
    });
    res.json({ ok: true });
  });
}

export function accountRoutes(
  api: Router,
  db: Pool,
  now: () => number,
  s: AccountServices,
) {
  api.get("/account", async (_req, res) => {
    const id = res.locals.user.id;
    const [profile, devices] = await Promise.all([
      db.query(
        "SELECT email,role,totp IS NOT NULL AS enabled,cardinality(backups) AS remaining FROM users WHERE id=$1",
        [id],
      ),
      db.query(
        "SELECT sid AS id,device,expires,expires-interval '24 hours' AS started,digest=$2 AS current FROM sessions WHERE owner=$1 AND expires>$3 ORDER BY current DESC,expires DESC",
        [id, res.locals.digest, new Date(now())],
      ),
    ]);
    res.json({ ...profile.rows[0], sessions: devices.rows });
  });
  api.delete("/account/sessions/:sid", async (req, res) => {
    const other = req.params.sid === "others";
    const result = await db.query(
      "DELETE FROM sessions WHERE owner=$1 AND digest<>$2 AND ($3::uuid IS NULL OR sid=$3)",
      [
        res.locals.user.id,
        res.locals.digest,
        other ? null : z.uuid().parse(req.params.sid),
      ],
    );
    if (!other && !result.rowCount)
      throw new Problem(
        404,
        "Session unavailable. Use Sign out for this device.",
      );
    res.json({ ok: true });
  });

  async function change<T>(
    res: Response,
    action: string,
    work: (c: PoolClient, user: User) => Promise<T>,
  ) {
    const id = res.locals.user.id;
    await limit(db, action + ":" + id, action === "email" ? 3 : 8, now());
    return transaction(db, async (c) => {
      const user = (
        await c.query<User>("SELECT * FROM users WHERE id=$1 FOR UPDATE", [id])
      ).rows[0];
      const session = await c.query(
        "SELECT FROM sessions WHERE digest=$1 AND owner=$2 AND expires>$3 FOR UPDATE",
        [res.locals.digest, id, new Date(now())],
      );
      if (!session.rowCount) throw new Problem(401, "Please sign in again");
      return work(c, user);
    });
  }
  async function confirm(c: PoolClient, user: User, body: unknown) {
    const input = challenge.parse(body);
    if (!(await matches(input.password, user.password)))
      throw new Problem(403, "Current password is incorrect.");
    await verifyFactor(c, s, user, input.factor, now());
  }
  api.post("/account/password", async (req, res) => {
    const value = password.parse(req.body?.newPassword);
    await change(res, "password", async (c, user) => {
      await confirm(c, user, req.body);
      if (value === req.body.password)
        throw new Problem(400, "Choose a different password.");
      await c.query("UPDATE users SET password=$1 WHERE id=$2", [
        await encode(value),
        user.id,
      ]);
      await revoke(c, user.id, res.locals.digest);
    });
    res.json({ ok: true });
  });
  api.post("/account/email", async (req, res) => {
    const email = address.parse(req.body?.email);
    const send = mailer(s);
    const code = newCode();
    await change(res, "email", async (c, user) => {
      await confirm(c, user, req.body);
      if (email === user.email)
        throw new Problem(400, "Enter a different email address.");
      if ((await c.query("SELECT FROM users WHERE email=$1", [email])).rowCount)
        throw new Problem(409, "Email already registered");
      await issue(
        c,
        user.id,
        "email",
        proof(s, user.id, "email", code),
        now() + 600000,
        email,
        res.locals.digest,
      );
    });
    try {
      await send(email, code, "email");
    } catch {
      throw new Problem(
        503,
        "Could not send a verification email. Try again later.",
      );
    }
    res.json({ ok: true });
  });
  api.post("/account/email/confirm", async (req, res) => {
    const code = emailCode.parse(req.body?.code);
    const email = await change(res, "verify", async (c, user) => {
      const row = await consume(c, user.id, "email", now(), res.locals.digest);
      if (row.proof !== proof(s, user.id, "email", code)) throw invalid();
      await c.query("UPDATE users SET email=$1 WHERE id=$2", [
        row.target,
        user.id,
      ]);
      await revoke(c, user.id, res.locals.digest);
      return row.target;
    });
    res.json({ email });
  });
  api.post("/account/totp/start", async (req, res) => {
    const totp = await change(res, "start", async (c, user) => {
      if (user.totp)
        throw new Problem(409, "Two-factor authentication is already on.");
      await confirm(c, user, req.body);
      const t = new TOTP({
        issuer: "Frontrow",
        label: user.email,
        secret: new Secret({ size: 20 }),
      });
      await issue(
        c,
        user.id,
        "setup",
        seal(s, user.id, t.secret.base32),
        now() + 600000,
        undefined,
        res.locals.digest,
      );
      return t;
    });
    res.json({
      secret: totp.secret.base32,
      qr: await QRCode.toDataURL(totp.toString(), { width: 240 }),
    });
  });
  api.post("/account/totp/enable", async (req, res) => {
    const code = z
      .string()
      .regex(/^\d{6}$/, "Enter a 6-digit code.")
      .parse(req.body?.code);
    const codes = await change(res, "enable", async (c, user) => {
      if (user.totp) throw new Problem(409, "Already enabled.");
      const row = await consume(c, user.id, "setup", now(), res.locals.digest);
      const step = checkTimeCode(s, user.id, row.proof, code, now(), null);
      const codes = Array.from({ length: 8 }, () =>
        randomBytes(8).toString("hex"),
      );
      await c.query(
        "UPDATE users SET totp=$1,last_step=$2,backups=$3 WHERE id=$4",
        [row.proof, step, codes.map(digest), user.id],
      );
      await revoke(c, user.id, res.locals.digest);
      return codes;
    });
    res.json({ codes });
  });
  api.post("/account/totp/disable", async (req, res) => {
    await change(res, "disable", async (c, user) => {
      if (!user.totp)
        throw new Problem(409, "Two-factor authentication is already off.");
      await confirm(c, user, req.body);
      await c.query(
        "UPDATE users SET totp=NULL,last_step=NULL,backups='{}' WHERE id=$1",
        [user.id],
      );
      await revoke(c, user.id, res.locals.digest);
    });
    res.json({ ok: true });
  });
}
