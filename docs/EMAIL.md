# Email delivery (Supabase Auth)

**Decision:** D-135, amended by D-136. Better Auth still owns passwords, sessions and roles. Supabase Auth is used **only as the mail transport**: it sends the 6-digit verification/reset code and checks it.

## Why not Supabase's default mailer

- Supabase's built-in mailer is for testing only. Hosted projects deliver only to addresses in the project's organization and rate-limit at roughly 2 messages/hour. Your friend's address will not receive anything until you configure custom SMTP.
- Because the app does not use Supabase Auth for login, the SMTP settings in the dashboard are only relevant to these code emails. They do not touch Better Auth.

## One-time setup

Until steps 1–4 are done the app sends **no email**: codes are only printed to the `pnpm dev` console as `[email-otp] ...`.

1. **Get the keys.** Supabase Dashboard → Project Settings → API. Copy the **Project URL** and **anon/public key** into the root `.env`. `apps/web/next.config.ts` loads it for `next dev` too. Don't create `apps/web/.env.local`: Next.js reads it first, so stale values in it override the root file.

   ```bash
   SUPABASE_URL=https://<project-ref>.supabase.co
   SUPABASE_ANON_KEY=<anon-key>
   ```

   The anon key is used server-side only. Do not use the service-role key.

2. **Auth settings.** Authentication → Sign In / Providers:
   - **Email** provider: enabled.
   - **Allow new users to sign up: on.** Every code is sent through `/auth/v1/otp` with `create_user`, which creates a shadow user the first time. With sign-ups off, Supabase refuses and no code is sent.
   - **Email OTP Length: 6** (the form only accepts 6 digits) and **Email OTP Expiration: 600** seconds (the UI says "10 minutes").
   - **Confirm email:** either setting works. It only decides which template Supabase uses (step 3). Better Auth enforces verification on its own.

3. **Put the code in the templates.** Authentication → Emails → Templates. Supabase picks the template from the shadow user's state, not from our flow: **Confirm signup** for an address it has not seen or confirmed yet, **Magic Link** after that. Signup, resend and forgot-password can each hit either one, so **both** need `{{ .Token }}` and neutral wording:

   ```html
   <h2>Your Hostel Management code</h2>
   <p>Your code is <strong>{{ .Token }}</strong>.</p>
   <p>Use it to verify your email or reset your password. It expires in 10 minutes.
   If you did not ask for it, ignore this email.</p>
   ```

   Remove `{{ .ConfirmationURL }}`. The app never follows the link, and clicking it confirms only the Supabase shadow user, not the app account. The **Reset Password** template is not used (D-136).

4. **Configure custom SMTP.** Authentication → Emails → SMTP Settings. Use any transactional provider (Resend, Brevo, SendGrid, a Gmail app password, or the college's SMTP). This step is required: Supabase's built-in mailer only delivers to members of the project's team, so `@vjti.ac.in` addresses get nothing without it. After enabling it, raise the email rate limit under Authentication → Rate Limits (it starts very low).

5. **Check it.** Run `pnpm email:check` (env + settings), then `pnpm email:check you@vjti.ac.in` to send a real code and type it back. Restart `pnpm dev` after editing `.env`.

## How it works

| Step | Where | What happens |
| --- | --- | --- |
| Signup | `packages/auth/src/index.ts` (`sendVerificationOTP`) | Better Auth creates the account, then asks Supabase `/auth/v1/otp` to email a code. Supabase creates a shadow auth user for the address. |
| Verify | `POST /auth/v1/verify` type `email` | `auth.verifyEmailCode` checks the code, then sets `user.email_verified = true` in our database. The user signs in with their Better Auth password. |
| Resend | `/auth/v1/otp` | `auth.resendEmailCode`; silently returns success for unknown/already-verified addresses. |
| Forgot password | `/auth/v1/otp` | `auth.requestPasswordResetCode` checks the address is an active app account, then asks Supabase for a code. Not `/recover`: that silently skips addresses with no shadow user (seeded staff, imported residents, older accounts). |
| Reset | `/auth/v1/verify` type `email` | `auth.resetPasswordWithCode` verifies the code, re-hashes the password with Better Auth's `hashPassword`, updates the `account` row and deletes existing sessions. |
| Local dev without Supabase env | Better Auth `emailOTP` | Falls back to the original behaviour: the code is printed to the server console as `[email-otp] ...`. |

Supabase shadow users are never used to sign in to this app. They exist only so Supabase Auth will send and validate the code.

## Troubleshooting

Start with `pnpm email:check`; it names the first missing piece.

- **"Invalid API key" / no mail after switching Supabase projects:** `SUPABASE_URL` and `SUPABASE_ANON_KEY` must come from the **same** project. Copy both again from the new project (Settings → API Keys; the `sb_publishable_…` key works). Also redo steps 2–4 there, because the dashboard settings don't move with the project.
- **App still uses the old database or keys:** an `apps/web/.env.local` overrides the root `.env` for `pnpm dev`. Delete it and restart.

- **No mail, and the `pnpm dev` console shows `[email-otp] email-verification code for ...`:** `SUPABASE_URL` / `SUPABASE_ANON_KEY` aren't set, so the app is using the console transport. The code in that log line works on `/verify-email`.
- **Email has a link but no code:** the template Supabase used (usually **Confirm signup**) still has only `{{ .ConfirmationURL }}`. See step 3.
- **"Signups not allowed for otp":** turn "Allow new users to sign up" back on (step 2).
- **"For security purposes, you can only request this after N seconds":** Supabase allows one code per address every 60 s. Wait, then press Resend.

- **No mail, signup succeeds (Supabase configured):** check the server log for `[email-otp] could not send ...`. A `403` usually means the address is not allowed by the built-in mailer → configure custom SMTP.
- **"Email address not authorized":** custom SMTP is not enabled; the default mailer only reaches project team members.
- **"Token has expired or is invalid" seconds after the mail arrives:** check Sign In / Providers → Email. **Email OTP Expiration is in seconds** (`600`, not `10`). If **Email OTP Length** isn't 6, the app still accepts 6–10 digits (D-137), but the whole code must be typed. A newer Resend or a sign-in attempt replaces the old code, so always use the latest email. Codes are single-use and rate-limited by Supabase.
- **Signed up before Supabase was configured:** that code only went to the dev console. Press **Resend code** on `/verify-email`.
- **`Supabase mail is not configured`:** `SUPABASE_URL` / `SUPABASE_ANON_KEY` are missing from the environment the server is running with. The root `.env` covers both scripts and `next dev`.
- **Mail sends but login says unverified:** the verification endpoint updates `user.email_verified`. Check that the email in Supabase matches the normalized lowercase address in `user.email`.
