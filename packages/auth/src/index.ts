import { betterAuth } from "better-auth";
import { APIError } from "better-auth/api";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { emailOTP } from "better-auth/plugins/email-otp";
import { db } from "@hostel/db";
import * as schema from "@hostel/db/schema";
import { eq } from "drizzle-orm";
import { roleAssignments, user as users } from "@hostel/db/schema";
import {
  COLLEGE_EMAIL_ERROR,
  isCollegeEmail,
  normalizeCollegeEmail,
} from "./college-email";
import {
  isSupabaseMailConfigured,
  sendPasswordResetOtp,
  sendVerificationOtp,
} from "./supabase-mail";
import { isEmailSuppressed } from "./mail-control";

const baseURL = process.env.BETTER_AUTH_URL ?? "http://localhost:3000";

export const auth = betterAuth({
  appName: "Hostel Management",
  baseURL,
  secret:
    process.env.BETTER_AUTH_SECRET ?? "dev-only-insecure-secret-change-me",
  database: drizzleAdapter(db, { provider: "pg", schema }),
  // better-auth logs a failed query as the whole drizzle error, whose text
  // ends with the query params (session tokens, emails). Those would land in
  // the Vercel logs on every database hiccup, so print the error chain
  // without them.
  logger: {
    log(level, message, ...args) {
      const write = level === "error" ? console.error : level === "warn" ? console.warn : console.log;
      write(`[better-auth] ${level.toUpperCase()} ${message}`, ...args.map(withoutQueryParams));
    },
  },
  emailAndPassword: {
    enabled: true,
    // New signups must verify their email with a 6-digit code (D-123).
    requireEmailVerification: true,
  },
  emailVerification: {
    sendOnSignUp: true,
    sendOnSignIn: true,
    autoSignInAfterVerification: true,
  },
  plugins: [
    emailOTP({
      otpLength: 6,
      expiresIn: 10 * 60,
      allowedAttempts: 5,
      storeOTP: "hashed",
      overrideDefaultEmailVerification: true,
      // Supabase Auth sends and checks the one-time code (custom SMTP is set
      // in the Supabase dashboard). Without it, fall back to the dev console.
      async sendVerificationOTP({ email, otp, type }) {
        // Bulk imports mark their accounts verified and supply a temporary
        // password, so a code is pointless there (and placeholder addresses
        // bounce). See packages/auth/src/mail-control.ts.
        if (isEmailSuppressed()) {
          console.log(`[email-otp] suppressed ${type} code for ${email}`);
          return;
        }
        if (!isSupabaseMailConfigured()) {
          console.log(`[email-otp] ${type} code for ${email}: ${otp}`);
          return;
        }
        try {
          if (type === "forget-password") {
            await sendPasswordResetOtp(email);
          } else {
            await sendVerificationOtp(email);
          }
        } catch (error) {
          // Never fail signup because the mail provider rejected a message.
          console.error(`[email-otp] could not send ${type} mail to ${email}`, error);
        }
      },
    }),
  ],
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
          // Seeded staff and imported residents count as verified (D-123).
          if (process.env.SEED_STAFF_SIGNUP === "1") {
            return { data: { ...user, email, emailVerified: true } };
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

export {
  isSupabaseMailConfigured,
  resetPasswordWithSupabase,
  sendPasswordResetOtp,
  sendVerificationOtp,
  verifyEmailWithSupabase,
} from "./supabase-mail";

export { isEmailSuppressed, withoutEmails } from "./mail-control";

// Reads the session cookie without touching the database.
export { getSessionCookie } from "better-auth/cookies";

function withoutQueryParams(arg: unknown): unknown {
  if (!(arg instanceof Error)) return arg;
  const chain: string[] = [];
  let current: unknown = arg;
  for (let depth = 0; current instanceof Error && depth < 5; depth++) {
    const code = (current as { code?: unknown }).code;
    const text = current.message.split("\nparams:")[0];
    chain.push(`${current.name}${typeof code === "string" ? ` [${code}]` : ""}: ${text}`);
    current = current.cause;
  }
  return chain.join("\n  caused by ");
}
