import { drizzle } from "drizzle-orm/node-postgres";
    import pg from "pg";
    import * as schema from "./schema";

    const { Pool } = pg;

    const connectionString =
    process.env.DATABASE_URL ||
    process.env.DATABASE_PRIVATE_URL ||
    process.env.DATABASE_PUBLIC_URL ||
    process.env.POSTGRES_URL;

    if (!connectionString) {
    throw new Error(
      "DATABASE_URL must be set. Did you forget to provision a database?",
    );
    }

    export const pool = new Pool({
    connectionString,
    max: 10,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000,
    });

    pool.on("error", (err) => {
    console.error("[db] Idle PostgreSQL client error (reconnecting on next query):", err.message);
    });

    export const db = drizzle(pool, { schema });

    export * from "./schema";
    