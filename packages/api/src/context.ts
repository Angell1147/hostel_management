import { auth, type Session } from "@hostel/auth";
import { db } from "@hostel/db";
import type { Context } from "./trpc";

export async function createContext(opts: { headers: Headers }): Promise<Context> {
  let session: Session | null = null;

  try {
    session = await auth.api.getSession({ headers: opts.headers });
  } catch (error) {
    console.error("[auth] session lookup failed", error);
    session = null;
  }

  return { db, session, headers: opts.headers };
}
