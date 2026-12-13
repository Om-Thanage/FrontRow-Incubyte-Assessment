import type { RequestHandler } from "express";

type Command = (args: string[]) => Promise<unknown>;
export function upstash(url?: string, token?: string): Command | undefined {
  if (!url || !token) return;
  return async (args) => {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(1200),
    });
    if (!response.ok) throw Error("Redis unavailable");
    const { result, error } = await response.json();
    if (error) throw Error("Redis command failed");
    return result;
  };
}

// Only the two fixed, non-personalized catalog responses pass through this cache.
export function catalogCache(
  command: Command | undefined,
  now: () => number,
): RequestHandler {
  const version = "frontrow:v4:revision";
  const preview = "frontrow:v4:preview",
    events = "frontrow:v4:events";
  return async (req, res, next) => {
    if (!command) return next();
    if (req.method !== "GET") {
      if (/^\/(events|bookings|groups)(\/|$)/.test(req.path))
        res.on("finish", () => {
          if (res.statusCode < 300 || res.statusCode === 402)
            void command([
              "EVAL",
              "redis.call('incr',KEYS[1]) return redis.call('del',KEYS[2],KEYS[3])",
              "3",
              version,
              preview,
              events,
            ]).catch(() => {});
        });
      return next();
    }
    const key =
      req.path === "/preview"
        ? preview
        : req.path === "/events"
          ? events
          : null;
    // Vercel passes the :path* rewrite through as a query parameter.
    // Any actual filter or explicit freshness request still bypasses Redis.
    if (!key || Object.keys(req.query).some((name) => name !== "path"))
      return next();
    try {
      const [epoch, hit] = (await command(["MGET", version, key])) as (
        string | null
      )[];
      if (hit) {
        const data = JSON.parse(hit);
        if (Array.isArray(data)) {
          res
            .set("X-Catalog-Cache", "HIT")
            .json(data.filter((e) => Date.parse(e.date) > now()));
          return;
        }
      }
      res.set("X-Catalog-Cache", "MISS");
      const send = res.json.bind(res);
      res.json = (data) => {
        if (res.statusCode === 200 && Array.isArray(data)) {
          // Discard a slow fill if a writer invalidated the catalog in the meantime.
          void command([
            "EVAL",
            "if (redis.call('get',KEYS[1]) or '0')==ARGV[1] then return redis.call('set',KEYS[2],ARGV[2],'EX',15) end return 0",
            "2",
            version,
            key,
            epoch ?? "0",
            JSON.stringify(data),
          ]).catch(() => {});
        }
        return send(data);
      };
    } catch {
      res.set("X-Catalog-Cache", "BYPASS");
    }
    next();
  };
}
