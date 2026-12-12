import express, { type ErrorRequestHandler } from "express";
import type { Pool } from "pg";
import { ZodError } from "zod";
import { auth, type Login } from "./auth.ts";
import { events } from "./events.ts";
import { bookings } from "./bookings.ts";
import { Problem } from "./problem.ts";

export async function createApp(db: Pool, now = Date.now, admin?: Login) {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "20kb" }));
  const api = express.Router();
  app.use("/api", api);
  api.use((_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });
  api.get("/preview", async (_req, res) => {
    const result = await db.query(
      "SELECT * FROM catalog WHERE date>$1 AND id IN (SELECT id FROM events WHERE sample) ORDER BY date,id",
      [new Date(now())],
    );
    res.json(result.rows);
  });
  await auth(api, db, now, admin);
  events(api, db, now);
  bookings(api, db, now);
  api.use((_req, res) => {
    res.status(404).json({ error: "Route not found" });
  });
  const errors: ErrorRequestHandler = (error, _req, res, _next) => {
    if (error instanceof Problem)
      return res.status(error.status).json({ error: error.message });
    if (error instanceof ZodError) {
      const issue = error.issues[0];
      return res.status(400).json({
        error: [issue.path.join("."), issue.message]
          .filter(Boolean)
          .join(" — "),
      });
    }
    if (
      error.type === "entity.parse.failed" ||
      error.type === "entity.too.large"
    )
      return res.status(400).json({ error: "Invalid JSON body" });
    if (error.code === "23505")
      return res.status(409).json({
        error:
          error.constraint === "users_email_key"
            ? "Email already registered"
            : "Event code already exists",
      });
    console.error(error.code ?? error.name);
    res.status(500).json({ error: "Unable to complete request" });
  };
  app.use(errors);
  return app;
}
