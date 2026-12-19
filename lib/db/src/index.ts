import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema";

const { Pool } = pg;

if (!process.env.DATABASE_URL) {
  throw new Error(
    "DATABASE_URL must be set. Did you forget to provision a database?",
  );
}

export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 10,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000,
});

// Prevent idle PostgreSQL connection resets (e.g. 57P01 during managed DB recycle)
// from throwing an unhandled 'error' event and crashing the production server.
pool.on("error", (err) => {
  console.error("[db] Idle PostgreSQL client error (reconnecting on next query):", err.message);
});

export const db = drizzle(pool, { schema });

export * from "./schema";
