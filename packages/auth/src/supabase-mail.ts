import { and, eq } from "drizzle-orm";
import { hashPassword } from "better-auth/crypto";
import { db } from "@hostel/db";
import { account, session, user as users } from "@hostel/db/schema";

type SupabaseConfig = { url: string; key: string };

function config(): SupabaseConfig | null {
  const url = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key =
    process.env.SUPABASE_ANON_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return null;
  return { url: url.replace(/\/$/, ""), key };
}

export function isSupabaseMailConfigured(): boolean {
  return config() !== null;
}

async function call(path: string, body: Record<string, unknown>) {
  const cfg = config();
  if (!cfg) {
    throw new Error(
      "Supabase mail is not configured. Set SUPABASE_URL and SUPABASE_ANON_KEY.",
    );
  }

  const response = await fetch(`${cfg.url}/auth/v1/${path}`, {
    method: "POST",
    headers: {
      apikey: cfg.key,
      Authorization: `Bearer ${cfg.key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });

  const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    const message =
      (data.msg as string | undefined) ??
      (data.message as string | undefined) ??
      (data.error_description as string | undefined) ??
      `Supabase mail request failed (${response.status}).`;
    throw new Error(message);
  }
  return data;
}

// Supabase's email OTP is the only mail transport whose credentials live with
// the hosted project. The app keeps Better Auth for password + sessions; these
// calls only send and check the one-time code.
//
// Both flows use /otp, never /recover: /recover silently skips addresses that
// have no Supabase shadow user yet (seeded staff, imported residents, anyone
// verified before D-135), so their reset mail never went out (D-136). Callers
// must check the address belongs to an app account first, because
// create_user lets /otp mail any address.
export async function sendVerificationOtp(email: string) {
  await call("otp", {
    email,
    create_user: true,
    gotrue_meta_security: {},
  });
}

export async function sendPasswordResetOtp(email: string) {
  await sendVerificationOtp(email);
}

// "email" accepts both the Confirm signup and the Magic Link code, whichever
// template Supabase used for this shadow user.
async function verifyOtp(email: string, token: string) {
  const data = await call("verify", { email, token, type: "email" });
  const verifiedEmail =
    ((data.user as { email?: string } | undefined)?.email ?? email).toLowerCase();
  return verifiedEmail;
}

export async function verifyEmailWithSupabase(email: string, token: string) {
  const verifiedEmail = await verifyOtp(email, token);
  const [row] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, verifiedEmail))
    .limit(1);
  if (!row) throw new Error("No account matches that email address.");

  await db
    .update(users)
    .set({ emailVerified: true, updatedAt: new Date() })
    .where(eq(users.id, row.id));

  return { email: verifiedEmail };
}

export async function resetPasswordWithSupabase(
  email: string,
  token: string,
  password: string,
) {
  const verifiedEmail = await verifyOtp(email, token);
  const [row] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, verifiedEmail))
    .limit(1);
  if (!row) throw new Error("No account matches that email address.");

  const hashed = await hashPassword(password);
  const [existing] = await db
    .select({ id: account.id })
    .from(account)
    .where(and(eq(account.userId, row.id), eq(account.providerId, "credential")))
    .limit(1);

  if (existing) {
    await db
      .update(account)
      .set({ password: hashed, updatedAt: new Date() })
      .where(eq(account.id, existing.id));
  } else {
    await db.insert(account).values({
      id: crypto.randomUUID(),
      accountId: row.id,
      providerId: "credential",
      userId: row.id,
      password: hashed,
    });
  }

  // A password reset signs out every existing session (same as Better Auth).
  await db.delete(session).where(eq(session.userId, row.id));

  return { email: verifiedEmail };
}
