import "dotenv/config";
import { eq, inArray, like, or } from "drizzle-orm";
import { createCaller } from "@hostel/api";
import { auth, type Session } from "@hostel/auth";
import { client, db } from "@hostel/db";
import { user, verification } from "@hostel/db/schema";

// Email OTP verification (D-123), OTP password reset (D-124) and saved language (D-122).

// Always use the console transport here so the smoke never sends real mail
// through Supabase (D-135). `pnpm email:check` tests the Supabase path.
delete process.env.SUPABASE_URL;
delete process.env.SUPABASE_ANON_KEY;
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

const STUDENT_EMAIL = "msmoke_b24@it.vjti.ac.in";
const STAFF_EMAIL = "m7.authstaff@vjti.ac.in";
const PASSWORD = "ChangeMe123!";
const NEW_PASSWORD = "Changed456!";

// The dev transport prints codes; capture them instead.
const codes: Array<{ email: string; type: string; otp: string }> = [];
const originalLog = console.log;
console.log = (...args: unknown[]) => {
  const match = /^\[email-otp\] (\S+) code for (\S+): (\d{6})$/.exec(String(args[0]));
  if (match) {
    codes.push({ type: match[1]!, email: match[2]!, otp: match[3]! });
    return;
  }
  originalLog(...args);
};

function latestCode(type: string, email: string) {
  const found = [...codes].reverse().find((row) => row.type === type && row.email === email);
  assert(found, `a ${type} code was sent to ${email}`);
  return found.otp;
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`ASSERT: ${message}`);
}

async function expectAuthFailure(fn: () => Promise<unknown>, label: string, code?: string) {
  try {
    await fn();
  } catch (error) {
    if (code) {
      const body = (error as { body?: { code?: string } }).body;
      assert(body?.code === code, `${label}: expected ${code}, got ${body?.code}`);
    }
    return;
  }
  throw new Error(`ASSERT: ${label}: call succeeded`);
}

async function cleanup() {
  await db.delete(user).where(inArray(user.email, [STUDENT_EMAIL, STAFF_EMAIL]));
  await db
    .delete(verification)
    .where(
      or(
        like(verification.identifier, `%${STUDENT_EMAIL}`),
        like(verification.identifier, `%${STAFF_EMAIL}`),
      ),
    );
}

async function main() {
  try {
    await cleanup();

    // Signup sends a verification code and does not sign the student in.
    const signup = await auth.api.signUpEmail({
      body: { email: STUDENT_EMAIL, password: PASSWORD, name: "M7 Auth Smoke" },
    });
    assert(signup.user && !signup.token, "signup returns no session before verification");
    const firstCode = latestCode("email-verification", STUDENT_EMAIL);

    await expectAuthFailure(
      () => auth.api.signInEmail({ body: { email: STUDENT_EMAIL, password: PASSWORD } }),
      "unverified student cannot sign in",
      "EMAIL_NOT_VERIFIED",
    );
    const resentCode = latestCode("email-verification", STUDENT_EMAIL);
    assert(codes.filter((row) => row.email === STUDENT_EMAIL).length >= 2, "sign-in resends a code");

    const wrong = resentCode === "000000" ? "111111" : "000000";
    await expectAuthFailure(
      () => auth.api.verifyEmailOTP({ body: { email: STUDENT_EMAIL, otp: wrong } }),
      "wrong verification code rejected",
    );
    await auth.api.verifyEmailOTP({ body: { email: STUDENT_EMAIL, otp: resentCode } });
    const [verified] = await db
      .select({ emailVerified: user.emailVerified })
      .from(user)
      .where(eq(user.email, STUDENT_EMAIL));
    assert(verified?.emailVerified, "student is verified");
    assert(firstCode.length === 6, "codes are 6 digits");

    const login = await auth.api.signInEmail({ body: { email: STUDENT_EMAIL, password: PASSWORD } });
    assert(login.token, "verified student can sign in");

    // Seeded staff accounts count as verified (D-123).
    process.env.SEED_STAFF_SIGNUP = "1";
    await auth.api.signUpEmail({ body: { email: STAFF_EMAIL, password: PASSWORD, name: "M7 Staff" } });
    delete process.env.SEED_STAFF_SIGNUP;
    const staffLogin = await auth.api.signInEmail({ body: { email: STAFF_EMAIL, password: PASSWORD } });
    assert(staffLogin.token, "seeded staff signs in without a code");

    // Password reset: wrong codes burn the 5 attempts.
    await auth.api.requestPasswordResetEmailOTP({ body: { email: STUDENT_EMAIL } });
    const resetCode = latestCode("forget-password", STUDENT_EMAIL);
    const badReset = resetCode === "000000" ? "111111" : "000000";
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await expectAuthFailure(
        () =>
          auth.api.resetPasswordEmailOTP({
            body: { email: STUDENT_EMAIL, otp: badReset, password: NEW_PASSWORD },
          }),
        `wrong reset code ${attempt + 1}`,
      );
    }
    await expectAuthFailure(
      () =>
        auth.api.resetPasswordEmailOTP({
          body: { email: STUDENT_EMAIL, otp: resetCode, password: NEW_PASSWORD },
        }),
      "correct code fails after 5 wrong attempts",
    );

    // Expired codes are refused.
    await auth.api.requestPasswordResetEmailOTP({ body: { email: STUDENT_EMAIL } });
    const expiringCode = latestCode("forget-password", STUDENT_EMAIL);
    await db
      .update(verification)
      .set({ expiresAt: new Date(Date.now() - 60_000) })
      .where(eq(verification.identifier, `forget-password-otp-${STUDENT_EMAIL}`));
    await expectAuthFailure(
      () =>
        auth.api.resetPasswordEmailOTP({
          body: { email: STUDENT_EMAIL, otp: expiringCode, password: NEW_PASSWORD },
        }),
      "expired code rejected",
    );

    // A fresh code resets the password.
    await auth.api.requestPasswordResetEmailOTP({ body: { email: STUDENT_EMAIL } });
    await auth.api.resetPasswordEmailOTP({
      body: {
        email: STUDENT_EMAIL,
        otp: latestCode("forget-password", STUDENT_EMAIL),
        password: NEW_PASSWORD,
      },
    });
    await expectAuthFailure(
      () => auth.api.signInEmail({ body: { email: STUDENT_EMAIL, password: PASSWORD } }),
      "old password no longer works",
    );
    const afterReset = await auth.api.signInEmail({
      body: { email: STUDENT_EMAIL, password: NEW_PASSWORD },
    });
    assert(afterReset.token, "new password works");

    // Saved language.
    const caller = createCaller({
      db,
      session: { session: { userId: signup.user.id }, user: signup.user } as unknown as Session,
      headers: new Headers(),
    });
    assert((await caller.auth.me()).user.locale === null, "no language before first choice");
    await caller.auth.setLocale({ locale: "mr" });
    assert((await caller.auth.me()).user.locale === "mr", "language is saved on the account");
    let badLocale = false;
    try {
      await caller.auth.setLocale({ locale: "fr" as "en" });
    } catch (error) {
      badLocale = (error as { code?: string }).code === "BAD_REQUEST";
    }
    assert(badLocale, "unknown language rejected");

    originalLog("M7 auth smoke test passed", {
      codesSent: codes.length,
      locale: "mr",
    });
  } finally {
    await cleanup();
    console.log = originalLog;
    await client.end({ timeout: 5 });
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
