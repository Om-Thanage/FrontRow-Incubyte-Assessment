import { createHash, randomBytes, timingSafeEqual, scrypt } from "node:crypto";
import { promisify } from "node:util";
import { z } from "zod";
import type { Router, RequestHandler } from "express";
import type { Pool } from "pg";
import { Problem } from "./problem.ts";

const login = z.object({
  email: z.email().max(254).toLowerCase(),
  password: z.string().min(8).max(128),
});
export type Login = z.infer<typeof login>;
const derive = promisify(scrypt);
const digest = (token: string) =>
  createHash("sha256").update(token).digest("hex");
async function encode(password: string) {
  const salt = randomBytes(16).toString("hex");
  const key = (await derive(password, salt, 64)) as Buffer;
  return salt + "." + key.toString("hex");
}

export const adminOnly: RequestHandler = (_req, res, next) => {
  if (res.locals.user.role !== "admin")
    throw new Problem(403, "Admin access required");
  next();
};

export async function auth(
  api: Router,
  db: Pool,
  now: () => number,
  admin?: Login,
) {
  if (admin) {
    const { email, password } = login.parse(admin);
    await db.query(
      "INSERT INTO users(email,password,role) VALUES($1,$2,'admin') ON CONFLICT(email) DO NOTHING",
      [email, await encode(password)],
    );
  }
  for (const action of ["register", "login"]) {
    api.post("/auth/" + action, async (req, res) => {
      const { email, password } = login.parse(req.body);
      let user;
      if (action === "register") {
        const result = await db.query(
          "INSERT INTO users(email,password,role) VALUES($1,$2,'fan') RETURNING id,email,role",
          [email, await encode(password)],
        );
        user = result.rows[0];
      } else {
        const account = (
          await db.query("SELECT * FROM users WHERE email=$1", [email])
        ).rows[0];
        const [salt, hash] = account?.password.split(".") ?? ["missing", ""];
        const key = (await derive(password, salt, 64)) as Buffer;
        if (!account || !timingSafeEqual(key, Buffer.from(hash, "hex")))
          throw new Problem(401, "Invalid email or password");
        user = { id: account.id, role: account.role, email };
      }
      const token = randomBytes(32).toString("hex");
      await db.query("INSERT INTO sessions VALUES($1,$2,$3)", [
        digest(token),
        user.id,
        new Date(now() + 86400000),
      ]);
      res.status(action === "register" ? 201 : 200).json({ user, token });
    });
  }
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
}
