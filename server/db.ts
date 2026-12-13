import { Pool, type PoolClient } from "pg";
import { readFileSync } from "node:fs";

export function database(connectionString: string, schema = "public") {
  if (!connectionString)
    throw Error("Set DATABASE_URL to a PostgreSQL connection string");
  return new Pool({
    connectionString,
    connectionTimeoutMillis: 10000,
    ...(schema === "public" ? {} : { options: "-c search_path=" + schema }),
  });
}

export async function transaction<T>(
  pool: Pool,
  work: (connection: PoolClient) => Promise<T>,
) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export const migrate = (pool: Pool) =>
  transaction(pool, async (client) => {
    await client.query("SELECT pg_advisory_xact_lock(902601)");
    await client.query(
      readFileSync(new URL("./schema.sql", import.meta.url), "utf8"),
    );
    await client.query(
      readFileSync(new URL("./account.sql", import.meta.url), "utf8"),
    );
  });
