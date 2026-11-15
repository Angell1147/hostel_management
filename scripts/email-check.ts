import "dotenv/config";
import { existsSync, readFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { parse } from "dotenv";

// Checks the Supabase mail setup used for verification and reset codes (D-135/D-136).
//   pnpm email:check                 → env + Supabase Auth settings only
//   pnpm email:check you@vjti.ac.in  → also sends a real code and verifies it
// Does not touch the app database. The send step creates a Supabase shadow
// user for the address, which the app would create anyway.

const url = (process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL)?.replace(/\/$/, "");
const key = process.env.SUPABASE_ANON_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const target = process.argv[2]?.trim().toLowerCase();

function fail(message: string): never {
  console.error(`✗ ${message}`);
  process.exit(1);
}

async function call(method: "GET" | "POST", path: string, body?: unknown) {
  const response = await fetch(`${url}/auth/v1/${path}`, {
    method,
    headers: {
      apikey: key!,
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  return { ok: response.ok, status: response.status, data };
}

function message(data: Record<string, unknown>) {
  return String(data.msg ?? data.message ?? data.error_description ?? JSON.stringify(data));
}

async function main() {
  if (!url || !key) {
    fail(
      "SUPABASE_URL / SUPABASE_ANON_KEY are not set in the root .env. Without them the app prints codes to the server console and sends no email.",
    );
  }
  console.log(`✓ env set (${url})`);

  // Next.js reads apps/web/.env.local before the root .env, so stale values there win in `pnpm dev`.
  if (existsSync("apps/web/.env.local")) {
    const local = parse(readFileSync("apps/web/.env.local"));
    const stale = ["DATABASE_URL", "SUPABASE_URL", "SUPABASE_ANON_KEY"].filter(
      (name) => local[name] !== undefined && local[name] !== process.env[name],
    );
    if (stale.length) {
      fail(`apps/web/.env.local overrides the root .env for pnpm dev (${stale.join(", ")}). Delete it.`);
    }
    console.log("• apps/web/.env.local exists; prefer keeping everything in the root .env");
  }

  const settings = await call("GET", "settings");
  if (settings.status === 401) {
    fail(`Supabase rejected SUPABASE_ANON_KEY for ${url}. Copy the key from this same project (Settings → API Keys).`);
  }
  if (!settings.ok) fail(`GET /auth/v1/settings → ${settings.status}: ${message(settings.data)}`);
  const external = settings.data.external as Record<string, boolean> | undefined;
  if (!external?.email) fail("Email provider is disabled (Authentication → Providers → Email).");
  console.log("✓ email provider enabled");
  if (settings.data.disable_signup) {
    fail('"Allow new users to sign up" is off. /otp cannot create shadow users, so no code is sent.');
  }
  console.log("✓ signups allowed");
  console.log(
    settings.data.mailer_autoconfirm
      ? '• "Confirm email" is off → codes use the Magic Link template'
      : '• "Confirm email" is on → first code uses Confirm signup, later ones may use Magic Link',
  );
  console.log("  Both templates must contain {{ .Token }} (docs/EMAIL.md step 3).");

  if (!target) {
    console.log("\nPass an address to send a real test code: pnpm email:check you@vjti.ac.in");
    return;
  }

  const sent = await call("POST", "otp", { email: target, create_user: true });
  if (!sent.ok) fail(`POST /auth/v1/otp → ${sent.status}: ${message(sent.data)}`);
  console.log(`✓ Supabase accepted the send for ${target}`);

  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const code = (await rl.question("Code from the email (blank to skip): ")).trim();
  rl.close();
  if (!code) {
    console.log("• skipped verification. No email? Check custom SMTP and Authentication → Logs.");
    return;
  }
  if (!/^\d{6,10}$/.test(code)) {
    fail(`"${code}" is not a 6–10 digit code. The template probably uses {{ .TokenHash }} or a link instead of {{ .Token }}.`);
  }
  if (code.length !== 6) console.log(`• code has ${code.length} digits; the app accepts it, but docs/EMAIL.md assumes 6`);

  const verified = await call("POST", "verify", { email: target, token: code, type: "email" });
  if (!verified.ok) fail(`POST /auth/v1/verify → ${verified.status}: ${message(verified.data)}`);
  console.log("✓ code verified. Email delivery works end to end.");
}

main().catch((error) => fail(error instanceof Error ? error.message : String(error)));
