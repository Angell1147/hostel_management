import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema/index";

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  console.warn(
    "[db] DATABASE_URL is not set. Falling back to a local placeholder; database calls will fail until it is configured.",
  );
}

function createDb() {
  const client = postgres(connectionString ?? "postgres://localhost:5432/postgres", {
    prepare: false,
    max: Number(process.env.DATABASE_POOL_MAX ?? 5),
    // One query in flight per connection. With all pool connections busy,
    // postgres.js would otherwise pipeline extra queries onto them, and
    // Supabase's transaction-mode pooler (port 6543) can leave a pipelined
    // query half-received, so it hangs until statement_timeout (this froze
    // /dashboard after sign-in). Extra queries now wait for a free connection.
    // @ts-expect-error -- supported at runtime (postgres@3.4.x) but missing from its typings.
    max_pipeline: 0,
    idle_timeout: 20,
    connect_timeout: 10,
  });

  return { client, db: drizzle(client, { schema }) };
}

type DbBundle = ReturnType<typeof createDb>;

const globalForDb = globalThis as unknown as { __hostelDb?: DbBundle };
const bundle = globalForDb.__hostelDb ?? createDb();

if (process.env.NODE_ENV !== "production") {
  globalForDb.__hostelDb = bundle;
}

export const db = bundle.db;
export type Database = typeof db;
export const client = bundle.client;
