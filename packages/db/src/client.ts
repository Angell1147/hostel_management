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
