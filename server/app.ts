import express, { type ErrorRequestHandler } from "express";
import type { Pool } from "pg";
import { ZodError } from "zod";
import { auth, type Login } from "./auth.ts";
import { accountServices, type AccountServices } from "./security.ts";
import { events, publicListing } from "./events.ts";
import { bookings } from "./bookings.ts";
import { Problem } from "./problem.ts";
import { catalogCache, upstash } from "./cache.ts";
import { holds } from "./checkout.ts";
import { readReviews, reviews } from "./reviews.ts";
import { queue } from "./queue.ts";
import { waitlist } from "./waitlist.ts";
import { exchange } from "./exchange.ts";
import { groups } from "./groups.ts";

export async function createApp(
  db: Pool,
  now = Date.now,
  admin?: Login,
  cache?: ReturnType<typeof upstash>,
  services: AccountServices = accountServices(),
) {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "20kb" }));
  const api = express.Router();
  app.use("/api", api);
  api.use((_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });
  const cached = catalogCache(cache, now);
  api.get("/preview/events/:id/reviews", readReviews(db, true));
  api.get("/preview", cached, async (_req, res) => {
    const result = await db.query(
      "SELECT * FROM catalog WHERE date>$1 AND id IN (SELECT id FROM events WHERE sample) ORDER BY date,id",
      [new Date(now())],
    );
    res.json(result.rows.map(publicListing));
  });
  await auth(api, db, now, services, admin);
  api.use(cached);
  api.use((req, res, next) => {
    if (req.method !== "GET" && !req.path.endsWith("/reviews"))
      res.on("finish", () => {
        if (res.statusCode < 300 || res.statusCode === 402)
          app.locals.publish?.();
      });
    next();
  });
  queue(api, db, now);
  groups(api, db, now);
  exchange(api, db, now);
  waitlist(api, db, now);
  holds(api, db, now);
  reviews(api, db);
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
    if (error.type === "entity.too.large")
      return res
        .status(413)
        .json({ error: "Request too large. Shorten the text and try again." });
    if (error.type === "entity.parse.failed")
      return res.status(400).json({ error: "Invalid JSON body" });
    if (error.status === 415)
      return res.status(415).json({ error: "Send a JSON request in UTF-8." });
    if (error.code === "23505") {
      const conflict =
        error.constraint === "users_email_key"
          ? "Email already registered"
          : error.constraint === "events_code_key"
            ? "Event code already exists"
            : "These seats are no longer available. Select another group.";
      return res.status(409).json({ error: conflict });
    }
    if (
      [
        "40001",
        "40P01",
        "55P03",
        "57P01",
        "ECONNRESET",
        "ECONNREFUSED",
        "ETIMEDOUT",
        "ENOTFOUND",
      ].includes(error.code)
    )
      return res.status(503).json({
        error:
          "Booking service temporarily unavailable. Check My bookings before retrying.",
      });
    console.error(error.code ?? error.name);
    res.status(500).json({
      error:
        "We couldn't complete this request. Check My bookings before retrying.",
    });
  };
  app.use(errors);
  return app;
}
