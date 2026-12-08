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
  client.begin = beginOnReservedConnection(client);

  return { client, db: drizzle(client, { schema }) };
}

// postgres.js claims a transaction's connection inside its pipelining check,
// which never passes with max_pipeline: 0, so sql.begin() (and every
// db.transaction()) failed with UNSAFE_TRANSACTION. Run transactions on a
// connection from sql.reserve() instead, which needs no pipelining. Nested
// transactions become savepoints, as in postgres.js.
function beginOnReservedConnection(client: postgres.Sql): postgres.Sql["begin"] {
  type Body = (sql: postgres.TransactionSql) => unknown;

  async function begin(...args: [Body] | [string, Body]) {
    const [mode, body] = args.length === 1 ? ["", args[0]] : args;
    const conn = await client.reserve();
    let savepoints = 0;
    let lost = false;

    async function scope(fn: Body, savepoint?: string) {
      let committing = false;
      try {
        await conn.unsafe(savepoint ? `savepoint ${savepoint}` : `begin ${mode.replace(/[^a-z ]/gi, "")}`);
        const out = await fn(tx);
        const result = Array.isArray(out) ? await Promise.all(out) : out;
        if (!savepoint) {
          // COMMIT after a failed statement whose error was caught inside the
          // transaction silently rolls back. Surface it instead.
          committing = true;
          const done = await conn.unsafe("commit");
          if (done.command === "ROLLBACK") throw new Error("Transaction rolled back after an earlier error.");
        }
        return result;
      } catch (error) {
        lost ||= isConnectionLost(error);
        if (!lost && !committing) {
          await conn.unsafe(savepoint ? `rollback to savepoint ${savepoint}` : "rollback").catch(() => {});
        }
        throw error;
      }
    }

    const tx = Object.assign(conn, {
      savepoint: (nameOrFn: string | Body, fn?: Body) =>
        typeof nameOrFn === "function"
          ? scope(nameOrFn, `s${savepoints++}`)
          : scope(fn!, `s${savepoints++}_${nameOrFn.replace(/\W/g, "")}`),
      prepare: () => Promise.reject(new Error("Prepared transactions are not supported.")),
    }) as unknown as postgres.TransactionSql;

    try {
      return await scope(body);
    } finally {
      // A connection that dropped mid-transaction is already back in the
      // pool's closed list; releasing it would hand out a dead socket.
      if (!lost) conn.release();
    }
  }

  return begin as unknown as postgres.Sql["begin"];
}

const CONNECTION_LOST = new Set([
  "CONNECTION_CLOSED",
  "CONNECTION_DESTROYED",
  "CONNECTION_ENDED",
  "CONNECT_TIMEOUT",
  "ECONNRESET",
  "EPIPE",
]);

function isConnectionLost(error: unknown): boolean {
  let current = error;
  for (let depth = 0; current instanceof Error && depth < 5; depth++) {
    const code = (current as { code?: unknown }).code;
    if (typeof code === "string" && CONNECTION_LOST.has(code)) return true;
    current = current.cause;
  }
  return false;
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
