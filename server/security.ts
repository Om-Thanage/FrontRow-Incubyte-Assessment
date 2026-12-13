import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  scrypt,
  timingSafeEqual,
} from "node:crypto";
import { promisify } from "node:util";
import { TOTP } from "otpauth";
import { waitUntil } from "@vercel/functions";
import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import { Problem } from "./problem.ts";

export const address = z
  .email("Enter a valid email address.")
  .max(254)
  .toLowerCase();
export const password = z
  .string()
  .min(8, "Use at least 8 characters.")
  .max(128);
export const factor = z.string().trim().max(32).optional();
const derive = promisify(scrypt);
export const digest = (token: string) =>
  createHash("sha256").update(token).digest("hex");

export async function encode(value: string) {
  const salt = randomBytes(16).toString("hex");
  const key = (await derive(value, salt, 64)) as Buffer;
  return salt + "." + key.toString("hex");
}
export async function matches(value: string, encoded?: string) {
  const [salt, hash] = encoded?.split(".") ?? ["missing", ""];
  const key = (await derive(value, salt, 64)) as Buffer;
  return hash.length === 128 && timingSafeEqual(key, Buffer.from(hash, "hex"));
}

type Send = (
  to: string,
  code: string,
  purpose: "email" | "reset",
) => Promise<void>;
export type AccountServices = {
  key?: Buffer;
  send?: Send;
  defer?: (p: Promise<void>) => void;
};
export function accountServices(): AccountServices {
  const { ACCOUNT_KEY, RESEND_API_KEY, MAIL_FROM } = process.env;
  const key = ACCOUNT_KEY ? Buffer.from(ACCOUNT_KEY, "hex") : undefined;
  const send: Send = async (to, code, purpose) => {
    const action =
      purpose === "reset"
        ? "Reset your Frontrow password"
        : "Verify your Frontrow email";
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + RESEND_API_KEY,
        "Content-Type": "application/json",
      },
      signal: AbortSignal.timeout(8000),
      body: JSON.stringify({
        from: MAIL_FROM || "Frontrow <accounts@mail.frontrow.omthanage.dev>",
        to: [to],
        subject: action,
        text:
          action +
          "\n\nYour one-time code is " +
          code +
          ". Enter it in Frontrow within 10 minutes. Never share this code. If you didn't request it, ignore this email.",
      }),
    });
    if (!response.ok) throw new Error("Email delivery unavailable");
  };
  return {
    key,
    send: RESEND_API_KEY ? send : undefined,
    defer: process.env.VERCEL ? waitUntil : undefined,
  };
}
export function keyFor(s: AccountServices) {
  if (s.key?.length !== 32)
    throw new Problem(503, "Account security is temporarily unavailable.");
  return s.key;
}
export function proof(
  s: AccountServices,
  owner: string,
  purpose: string,
  code: string,
) {
  return createHmac("sha256", keyFor(s))
    .update([owner, purpose, code].join(":"))
    .digest("hex");
}
export function seal(s: AccountServices, id: string, secret: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyFor(s), iv);
  cipher.setAAD(Buffer.from(id));
  return Buffer.concat([
    iv,
    cipher.update(secret),
    cipher.final(),
    cipher.getAuthTag(),
  ]).toString("base64");
}
export function checkTimeCode(
  s: AccountServices,
  id: string,
  sealed: string,
  token: string,
  now: number,
  last: string | null,
) {
  const data = Buffer.from(sealed, "base64");
  const cipher = createDecipheriv(
    "aes-256-gcm",
    keyFor(s),
    data.subarray(0, 12),
  );
  cipher.setAAD(Buffer.from(id));
  cipher.setAuthTag(data.subarray(-16));
  const secret = Buffer.concat([
    cipher.update(data.subarray(12, -16)),
    cipher.final(),
  ]).toString();
  const delta = new TOTP({ secret }).validate({
    token,
    timestamp: now,
    window: 1,
  });
  const step = Math.floor(now / 30000) + (delta ?? 0);
  if (delta === null || (last !== null && step <= Number(last)))
    throw new Problem(403, "Invalid or already used code. Try a fresh code.");
  return step;
}
export type User = {
  id: string;
  email: string;
  role: string;
  password: string;
  totp: string | null;
  last_step: string | null;
  backups: string[];
};
// The caller locks the user for the full sign-in or account-change transaction.
export async function verifyFactor(
  c: PoolClient,
  s: AccountServices,
  user: User,
  token: string | undefined,
  now: number,
) {
  if (!user.totp) return;
  if (!token)
    throw new Problem(403, "Enter your authenticator or recovery code.");
  const hash = digest(token.toLowerCase().replaceAll("-", ""));
  if (user.backups.includes(hash)) {
    await c.query(
      "UPDATE users SET backups=array_remove(backups,$2) WHERE id=$1",
      [user.id, hash],
    );
    return;
  }
  const step = checkTimeCode(s, user.id, user.totp, token, now, user.last_step);
  await c.query("UPDATE users SET last_step=$2 WHERE id=$1", [user.id, step]);
}

// Independent of the protected transaction so failed attempts still count across instances.
export async function limit(
  db: Pool,
  key: string,
  max: number,
  now: number,
  seconds = 600,
) {
  const at = new Date(now);
  const result = await db.query(
    `INSERT INTO auth_limits VALUES($1,1,$3)
 ON CONFLICT(bucket) DO UPDATE SET
 hits=CASE WHEN auth_limits.until_time<=$2 THEN 1 ELSE auth_limits.hits+1 END,
 until_time=CASE WHEN auth_limits.until_time<=$2 THEN $3 ELSE auth_limits.until_time END
 RETURNING hits,until_time`,
    [digest(key), at, new Date(now + seconds * 1000)],
  );
  const { hits, until_time } = result.rows[0];
  if (hits > max)
    throw new Problem(
      429,
      "Too many attempts. Try again in " +
        Math.max(1, Math.ceil((until_time.getTime() - now) / 60000)) +
        " min.",
    );
  if (Math.random() < 0.02)
    await db.query("DELETE FROM auth_limits WHERE until_time<=$1", [at]);
}
