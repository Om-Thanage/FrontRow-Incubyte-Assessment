import { randomBytes } from "node:crypto";
import { z } from "zod";
import type { Router, RequestHandler } from "express";
import type { Pool } from "pg";
import { Problem } from "./problem.ts";
import { transaction } from "./db.ts";
import { accountRoutes, recoveryRoutes } from "./account.ts";
import {
  address,
  password,
  factor,
  digest,
  encode,
  matches,
  limit,
  verifyFactor,
  type AccountServices,
  type User,
} from "./security.ts";

const login = z.object({ email: address, password });
export type Login = z.infer<typeof login>;
export const adminOnly: RequestHandler = (_req, res, next) => {
  if (res.locals.user.role !== "admin")
    throw new Problem(403, "Admin access required");
  next();
};
function device(agent: string) {
  const browser = /Edg\//.test(agent)
    ? "Edge"
    : /Firefox|FxiOS/.test(agent)
      ? "Firefox"
      : /Chrome|CriOS/.test(agent)
        ? "Chrome"
        : /Safari/.test(agent)
          ? "Safari"
          : "Browser";
  const system = /Android/.test(agent)
    ? "Android"
    : /iPhone|iPad/.test(agent)
      ? "iOS"
      : /Windows/.test(agent)
        ? "Windows"
        : /Mac OS/.test(agent)
          ? "macOS"
          : /Linux/.test(agent)
            ? "Linux"
            : "";
  return system ? browser + " on " + system : browser;
}
export async function auth(
  api: Router,
  db: Pool,
  now: () => number,
  services: AccountServices,
  admin?: Login,
) {
  if (admin) {
    const { email, password } = login.parse(admin);
    await db.query(
      "INSERT INTO users(email,password,role) SELECT $1,$2,'admin' WHERE NOT EXISTS (SELECT FROM users WHERE role='admin') ON CONFLICT(email) DO NOTHING",
      [email, await encode(password)],
    );
  }
  for (const action of ["register", "login"]) {
    api.post("/auth/" + action, async (req, res) => {
      const input = login.extend({ factor }).parse(req.body);
      const { email, password } = input;
      if (action === "login") await limit(db, "login:" + email, 15, now());
      const result = await transaction(db, async (c) => {
        let user;
        if (action === "register") {
          user = (
            await c.query(
              "INSERT INTO users(email,password,role) VALUES($1,$2,'fan') RETURNING id,email,role",
              [email, await encode(password)],
            )
          ).rows[0];
        } else {
          const account = (
            await c.query<User>(
              "SELECT * FROM users WHERE email=$1 FOR UPDATE",
              [email],
            )
          ).rows[0];
          if (!(await matches(password, account?.password)) || !account)
            throw new Problem(401, "Invalid email or password");
          if (account.totp && !input.factor) return { requiresFactor: true };
          await verifyFactor(c, services, account, input.factor, now());
          user = { id: account.id, role: account.role, email: account.email };
        }
        const token = randomBytes(32).toString("hex");
        await c.query(
          "INSERT INTO sessions(digest,owner,expires,device) VALUES($1,$2,$3,$4)",
          [
            digest(token),
            user.id,
            new Date(now() + 86400000),
            device(req.get("user-agent") || ""),
          ],
        );
        return { user, token };
      });
      res.status(action === "register" ? 201 : 200).json(result);
    });
  }
  recoveryRoutes(api, db, now, services);
  api.use(async (req, res, next) => {
    const token = req
      .get("Authorization")
      ?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
    const user =
      token &&
      (
        await db.query(
          "SELECT id,email,role FROM sessions JOIN users ON owner=id WHERE digest=$1 AND expires>$2",
          [digest(token), new Date(now())],
        )
      ).rows[0];
    if (!user) throw new Problem(401, "Please sign in again");
    res.locals.user = user;
    res.locals.digest = digest(token!);
    next();
  });
  api.post("/auth/logout", async (_req, res) => {
    await db.query("DELETE FROM sessions WHERE digest=$1", [res.locals.digest]);
    res.json({ ok: true });
  });
  accountRoutes(api, db, now, services);
}
