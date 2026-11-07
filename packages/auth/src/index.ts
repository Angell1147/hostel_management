import { betterAuth } from "better-auth";
import { APIError } from "better-auth/api";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { db } from "@hostel/db";
import * as schema from "@hostel/db/schema";
import { eq } from "drizzle-orm";
import { roleAssignments, user as users } from "@hostel/db/schema";
import {
  COLLEGE_EMAIL_ERROR,
  isCollegeEmail,
  normalizeCollegeEmail,
} from "./college-email";

const baseURL = process.env.BETTER_AUTH_URL ?? "http://localhost:3000";

export const auth = betterAuth({
  appName: "Hostel Management",
  baseURL,
  secret:
    process.env.BETTER_AUTH_SECRET ?? "dev-only-insecure-secret-change-me",
  database: drizzleAdapter(db, { provider: "pg", schema }),
  emailAndPassword: {
    enabled: true,
    requireEmailVerification: false,
  },
  session: {
    expiresIn: 60 * 60 * 24 * 7,
    updateAge: 60 * 60 * 24,
  },
  trustedOrigins: [baseURL],
  databaseHooks: {
    user: {
      create: {
        before: async (user) => {
          const email = normalizeCollegeEmail(user.email);
          if (process.env.SEED_STAFF_SIGNUP === "1") {
            return { data: { ...user, email } };
          }
          if (!isCollegeEmail(email)) {
            throw new APIError("BAD_REQUEST", { message: COLLEGE_EMAIL_ERROR });
          }
          return { data: { ...user, email } };
        },
        after: async (user) => {
          if (process.env.SEED_STAFF_SIGNUP === "1") return;
          await db
            .insert(roleAssignments)
            .values({ userId: user.id, role: "student" });
        },
      },
    },
    session: {
      create: {
        before: async (session) => {
          const [account] = await db
            .select({ disabledAt: users.disabledAt })
            .from(users)
            .where(eq(users.id, session.userId))
            .limit(1);
          if (account?.disabledAt) {
            throw new APIError("FORBIDDEN", {
              message: "This account has been disabled. Contact the hostel office.",
            });
          }
          return { data: session };
        },
      },
    },
  },
});

export type Session = NonNullable<
  Awaited<ReturnType<typeof auth.api.getSession>>
>;
