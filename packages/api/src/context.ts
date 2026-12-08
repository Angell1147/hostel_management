import { auth, getSessionCookie, type Session } from "@hostel/auth";
import { db } from "@hostel/db";
import type { Context } from "./trpc";

export async function createContext(opts: { headers: Headers }): Promise<Context> {
  const session = await lookupSession(opts.headers);
  return { db, session, headers: opts.headers };
}

const LOOKUP_ATTEMPTS = 3;

// A failed lookup is not the same as "signed out". Treating it as signed out
// showed signed-in users "Sign in required", and the server-rendered
// dashboard sent them back to /login, whenever the database misbehaved.
//
// When a pooled connection drops mid-query (Supabase pooler resets, a Vercel
// function thawing with dead sockets), postgres.js usually rejects the query,
// but can also resolve it with an empty result. Both were reproduced locally
// by resetting connections through a proxy. So:
// - an error is retried briefly, then surfaces as a 500 the UI can retry;
// - a lookup stuck for LOOKUP_TIMEOUT_MS counts as an error (a query on a
//   lost connection can also hang, which kept pages loading forever);
// - "no session" while the browser did send a session cookie is checked once
//   more. Sign-out and expiry remove the cookie, so this rarely costs a query.
// A 401 from better-auth means the session really is gone.
const LOOKUP_TIMEOUT_MS = 5000;

async function lookupSession(headers: Headers): Promise<Session | null> {
  let recheckedEmpty = false;
  for (let attempt = 1; ; attempt++) {
    try {
      const session = await withTimeout(auth.api.getSession({ headers }), LOOKUP_TIMEOUT_MS);
      if (session || recheckedEmpty || !getSessionCookie(headers)) return session;
      recheckedEmpty = true;
      console.warn("[auth] no session found for a session cookie, checking again");
    } catch (error) {
      if ((error as { statusCode?: number }).statusCode === 401) return null;
      // Keep only the cause's code: the query error carries the session token
      // in its params, and Next.js prints a thrown error in full.
      if (attempt >= LOOKUP_ATTEMPTS) throw new Error(`Session lookup failed (${rootCode(error)})`);
      console.warn(`[auth] session lookup failed (${rootCode(error)}), retry ${attempt}/${LOOKUP_ATTEMPTS - 1}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 100 * attempt));
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(Object.assign(new Error("Session lookup timed out"), { code: "TIMEOUT" })), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function rootCode(error: unknown): string {
  let current = error as { cause?: unknown; code?: unknown } | undefined;
  for (let depth = 0; current?.cause && depth < 5; depth++) {
    current = current.cause as typeof current;
  }
  return typeof current?.code === "string" ? current.code : "unknown";
}
