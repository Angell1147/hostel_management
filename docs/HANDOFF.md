# HANDOFF — Hostel Management System

> **Read this first if you are an AI model (or a new developer) picking up this project.**
> It records what is done, what is pending, how the owner wants work done, and the exact plan for the next steps.
> Last updated: **2026-12-09** (marketplace photo links; fee deadline tied to the bed offer, D-138).
>
> **▶ RESUME POINT (2026-12-09, roll number optional for FY, D-140):** The owner asked that new FY students can apply without a roll number. Schema: `roll_number` is now nullable. The migration `packages/db/drizzle/0011_lying_prima.sql` (`ALTER COLUMN roll_number DROP NOT NULL`) is generated but **not applied** to the live DB. **Apply it (`pnpm db:migrate`) before or together with deploying this code.** Otherwise an FY student who saves with a blank roll number gets a database error. API: `saveProfile` allows a blank roll only for FY, the new `students.addRollNumber` lets a locked (allotted) student add a missing one, and notifications use `studentLabel`. The ranklist tie-break handles null. Web: `/apply` shows an FY hint, checks the rule before Save, and shows a "Save roll number" button on a locked profile without one. About 20 staff/student displays use `rollLabel`/`nameWithRoll`. New en/mr/hi keys: `shared.noRoll`, `apply.rollOptionalFy`, `apply.rollAddLater`, `apply.saveRollNumber`, `apply.rollRequired`, `apply.rollFormat`; `apply.groupHint` extended. Verification: `pnpm typecheck` passes and an 8-case validation check passes. Not run in the browser, no smoke scripts were run, and the migration was not applied. **Uncommitted.**
>
> **▶ RESUME POINT (2026-12-09, profile form dropdowns, D-139):** On `/apply`, Branch is now a dropdown (9 branches), "Study year" became "Current academic year" (FY/SY/TY/LY = `study_year` 1-4) and hostel preferences only offer C, D, PG (boys) or A, E (girls). Shared lists: new `packages/db/src/constants.ts`, exported as `@hostel/db/constants`. The API enforces them in `students.saveProfile`, `hostelOptions` and `setPreferences` (new `preferenceHostelCodes` in `lib/helpers.ts`). Saving the profile now also refreshes the hostel options, so a gender change shows the right hostels at once. New/changed en/mr/hi keys: `apply.selectBranch`, `apply.yearFY/SY/TY/LY`, `apply.legacyValue`, `apply.chooseBranchYear`, `apply.studyYear`, `apply.preferencesHint`; `apply.branchPlaceholder` removed. Verification: `pnpm typecheck` passes and a 6-case validation check passes. Not run in the browser, and no smoke scripts were run. The live DB was not checked: profiles with an old branch spelling (seeds use "Computer Engineering", "IT", etc.) must re-pick a branch before their next save. The CSV import and seed scripts still accept free-text branch and year 1-6. **Uncommitted.**
>
> **▶ RESUME POINT (2026-12-09, marketplace photos + staff password check):**
> - **Staff password:** the owner asked why admin/allocator aren't `ChangeMe123!`. The root `.env` sets `SEED_STAFF_PASSWORD` (a 64-hex value). All 23 seeded staff accounts on the live DB use it (checked against the stored hashes, read-only). The owner chose to **keep it**. Students still use `ChangeMe123!`.
> - **Marketplace images not visible:** 2 of the 5 live listing photos were page links, not images: a Google Drive `/file/d/<id>/view` share link (Table fan) and `en.wikipedia.org/wiki/Bicycle` (Cycle). Fix (uncommitted): new `apps/web/src/lib/images.ts` (Drive and Dropbox share link → direct image URL, applied when shown, no data change) and `components/listing-photo.tsx` (an `<img>` with a "Photo can't be shown" placeholder and `referrerPolicy="no-referrer"`). It's used on browse, detail, my listings, moderation, the chat list and chat messages. `listing-image-editor.tsx` previews each link and warns when it isn't a photo. New strings in en/mr/hi: `market.photoUnavailable`, `imgEditor.hint`, `imgEditor.notImage`. Verification: typecheck passes, 12/12 URL cases pass, and headless Chrome shows the old Drive link broken and the converted one loading (894×894). Not opened in the running app. **Owner to do:** the "Cycle" seller must replace the Wikipedia link with a real photo link.
>
> **▶ RESUME POINT (2026-12-09, fee deadline = offer window, D-138):** The owner asked that the offer's acceptance window also be the fee-payment window, so the order reads "bed allotted first, then fee confirmation". The student must **submit** fee proof inside the window; the Accountant can verify later. Releasing unpaid beds and the next allotment round are **deferred by the owner** (do not build them yet). **Changes (committed by the owner as `af397a5`, 14 files incl. docs and the new smoke script):**
> - `packages/api/src/lib/helpers.ts`: `getStudentFeeWindow` (latest pending/accepted offer this year → window = offer created → `expiresAt`, open only after accept; else the yearly window), `requireOpenStudentFeeWindow` (replaces `requireOpenFeeWindow`), and `ensureFeeAssignment` (one student's assignment from the hostel + category structure).
> - `routers/fees.ts`: `mine.window` gains `source` and `awaitingAcceptance`, and `submitPayment` uses the per-student window. `routers/offers.ts`: `accept` calls `ensureFeeAssignment` inside the transaction, sends a "submit your fee proof" notification and returns `feeDueBy`; the offer notification says "accept and submit your fee proof within N hours". `routers/dashboard.ts`: the student fee data gains `byOffer` and `awaitingAcceptance`.
> - UI: `/offers` has an "Your allotment" card (1. Bed allotted → 2. Fee payment confirmation, with status, deadline and a button to `/fees`), and its copy now names the fee deadline. `/fees` shows "Fee deadline" with date and time for offer students. The dashboard fee widget says "Fee proof due by …" or "Accept your bed offer, then …". New/changed en/mr/hi keys are in the `allotment`, `fees` and `dashboard` modules.
> - Docs: D-138 in DESIGN (amends D-51), and a fee-flow note in MODULES.
>
> Verification: `pnpm typecheck` passes (6/6 + scripts). The new `scripts/offer-fee-smoke.ts` passed 24/24 on the live DB: no submit before accept, accept creates the assignment, no submit after the deadline, submit inside the deadline, and the Accountant verifies after the deadline. Its rows were cleaned up and checked. `m3-smoke` (yearly-window path) passes. **Not run:** `m7-reallot-smoke` (it briefly switches the live active year) and the full regression. **Owner to do:** push `af397a5` if not done yet. Optionally set `offer_expiry_hours` to 120 for a 5-day window. Today the default is 72 h, and only the API (`settings.updateOfferExpiry`) can change it, because there's no screen for it. The yearly fee-window form in `/fees/manage` is also not rendered (its state and mutation exist, but there's no JSX).
>
> **▶ RESUME POINT (2026-12-09, transaction fix + demo video + deck):**
> - **Transaction bug (fix uncommitted, 1 file).** With `max_pipeline: 0`, postgres.js 3.4.9 never hands a transaction a connection, so `sql.begin()` and every `db.transaction()` failed with `UNSAFE_TRANSACTION`. On the live site this breaks:
>   - Accept offer, Verify payment, vacate
>   - the mess scan and manual mark, the gate scan, nightly attendance save
>   - creating a notice, complaint or listing, plus mess menu and slot edits
>
>   Fix: `packages/db/src/client.ts` replaces `client.begin` with `beginOnReservedConnection`. It runs on a `sql.reserve()` connection, keeps savepoints for nested transactions, raises an error when COMMIT turns into ROLLBACK, and does not release a connection that died. Checks: typecheck clean and a 7/7 stress test. The demo recording also ran it end to end: accept, verify, both scans, notice, complaint and listing. The full smoke regression was **not** run. **Owner to do:** review, commit and push it before any live demo.
> - **Demo video.** `Hostel-Management-Demo.mp4` (7.4 min, 1080p) is in `/Users/angellgandhi/Desktop/mini_projects/hostel_management_presentation/`, outside the repo.
>   - It runs 8 accounts in separate windows through 9 chapters: sign-in, allotment, fees, mess, outpass and gate, notices and complaints, marketplace, feedback, admin.
>   - It was recorded against a local `next start` (with the fix) on the live Supabase DB; the address bar shows the live domain.
>   - The recording scripts are in `source/` in that folder.
> - **Deck.** `Hostel-Management-System.pptx` (18 slides, neobrutalist, video embedded on slide 16) and `Demo-Runsheet.md` (accounts, order of steps, pitfalls) are in the same folder.
> - **Live DB side effects of the recording:**
>   - The 2026-27 ranklist was regenerated and published on each run.
>   - Mess-2 breakfast was moved during the mess chapter and restored to 07:30.
>   - The demo student `demo.rohan_b26@it.vjti.ac.in` was deleted and recreated fresh afterwards (no application, password `ChangeMe123!`), along with the "Water supply off on Saturday" notice.
>   - Staff accounts used: allocator, accounts, messstaff2, warden.c, watchman.c, admin, and the student testresidentc_b23.
> - **Found, not fixed:**
>   - Report figure `45-mess-scan-phone` shows "Sign in required"; a fresh capture is in `source/deck/img/45-mess-scan-live.jpg`.
>   - The mess card has no copyable code, so the live counter needs a camera or Manual lookup.
>
> **▶ RESUME POINT (2026-12-08, live check + session lookup fix):** Checked https://hostel-management-fyp.vercel.app/ with the same Playwright scripts. It still runs `a6d42ce`: the UX pass is committed locally as `d34a408` but **not pushed**, so every old issue is still visible live, the Fee/Mess manager and Admin pages still take ~30 s (CSV prefetch), and 2 of 8 role sign-ins landed back on /login. Auth calls on the live site were otherwise fast (0/56 failures over 7 min of idle gaps, no stalls in 48 requests). **Root cause of the /login bounce and some "keeps loading" pages:** `packages/api/src/context.ts` turned *any* failed session lookup into "signed out". Reproduced with a TCP proxy between `next start` and the Supabase pooler that resets connections (one broken connection, database down, and Vercel-style freeze → sockets die → thaw). On reset connections postgres.js 3.4.9 sometimes rejects (ECONNRESET/EPIPE), sometimes **resolves an empty result**, and sometimes **never settles** (all three reproduced with the driver alone; 3.4.10 does not change this). The old code sent signed-in users to /login in every scenario. **Fix (uncommitted, 4 files):**
> - `packages/api/src/context.ts`: retry an errored lookup (3 tries), time out a stuck one after 5 s, re-check once when "no session" comes back but a session cookie was sent, treat only better-auth's 401 as signed out, then throw a clean `Session lookup failed (<code>)` error (shown as the error card with Try again).
> - `packages/auth/src/index.ts`: re-exports `getSessionCookie`, and sets a better-auth `logger` that drops drizzle's `params:` (better-auth logged session tokens on every failed query).
> - `apps/web/src/app/error.tsx`: Try again does a full reload (`router.refresh()` + `reset()` stuck on "Loading page…").
> - `apps/web/src/app/api/exports/route.ts`: a lookup failure returns a 500 problem instead of an unhandled error.
>
> Verification: typecheck passes for auth, api and web, `next build` passes, and `m7-auth-smoke` passes. With fault injection, 4 suites (11 checks, 6 freeze rounds each) all passed: dashboard OK, or the error card while the DB is down followed by recovery on Try again. Before the timeout was added, 1 of 4 runs hung. The final logs had 0 params/token lines. The 8-role production audit passed (32 pages, 0 console errors, 0 text issues), and the click-through passed 12/12. The full smoke regression was **not** run. **Owner to do:** commit these 4 files and push together with `d34a408`, then re-run the live checks. If it still happens in production, look in the Vercel logs for `[auth] session lookup failed (<code>)` and `[auth] no session found for a session cookie`.
>
> **▶ RESUME POINT (2026-12-08, UX consistency pass):** Fixed the issues from the UX review and checked them in a real browser (Playwright against `pnpm dev` on the live Supabase DB, all 8 roles, desktop and phone). Changes:
> - Ghost buttons were white on paper (invisible "Dashboard" link). The back link is now the standard "Back to dashboard" on Fees, Documents and Fee manager, and there is one grey disabled-button style.
> - 21 pages said "Sign in required" on *any* error. They now do so only for `UNAUTHORIZED`; other failures show `components/load-error.tsx` with a Try again button.
> - Removed the `M<n> - ` prefixes from 72 tags (en/mr/hi). The dashboard tag now reads "VJTI Hostel" instead of "Foundation status".
> - Added `enum.*` labels (new `i18n/modules/enums.ts`) and `lib/labels.ts` (`enumLabel`, `placeLabel`). Statuses, categories, scopes and meals are translated, and hostels use one name format.
> - `lib/format.ts` is pinned to Asia/Kolkata with 24-hour times, and adds `formatTime` and `formatMonth`. Money goes through `formatMoney`, so the ₹ signs were dropped from five mess strings.
> - Outpass: the QR placeholder shows only on pending passes, the raw code sits behind "Can't scan? Show code", and the gate log runs OUT → IN. The gate copy now matches the API's refusal rules.
> - Notices: the scope tag is hidden when it repeats the category. Read state is synced both ways with the bell (`notices.markRead`/`markAllRead` and `notifications.markRead`), and new notice notifications deep-link to `/notices#notice-<id>`.
> - Apply hides Application, Preferences and Group for a **current-year** room. A carried-over room still shows them.
> - A verified fee no longer shows "window open".
> - The vault no longer offers "fee proof" (it is submitted on /fees), and its routing copy is corrected.
> - The Fee manager queue is scoped by role, so the accountant no longer sees Rector-only documents.
> - Attachments are link plus optional name; the MIME type and size are filled automatically.
> - Dashboard stats use singular captions for a count of 1.
> - Home shows Sign in *or* Dashboard, based on the session cookie.
> - Body bottom padding keeps the bell from covering the last row.
> - CSV export links (`components/export-links.tsx`, admin cards) are now plain `<a download>`. In production, `next/link` prefetched them, so every view of Fee manager, Mess manager or Admin built the CSVs and kept the page busy for ~30 s.
>
> Verification: typecheck passes for db, api, auth, i18n and web, and `next build` passes (37 routes). On the **production build** (`next start`), 32 pages across all 8 roles loaded with 0 console errors, and every text check reads 0. A click-through script passed 12/12, and a seeded notice↔bell sync test passed 5/5; its seeded rows were deleted. The CSV download was verified. The full smoke regression was **not** run. **Owner to do:** review, commit and push this pass, then re-check on Vercel. (The `max_pipeline` hang fix below is already in `a6d42ce` and pushed.)

> **▶ RESUME POINT (2026-12-08, sign-in → dashboard hang):** On Vercel, students signed in but `/dashboard` stayed on "Loading page…". Root cause: when all 5 pool connections were busy, postgres-js **pipelined** extra queries onto them, and Supabase's transaction pooler (6543) sometimes left a pipelined query half-received (`active / ClientRead` in `pg_stat_activity`). The page then hung until the 120 s statement timeout. Reproduced locally (5/5 hangs on the student dashboard). Fixed in `packages/db/src/client.ts` with `max_pipeline: 0` (one query per connection; extras queue). Verified 8/8 runs OK (~5 s from a laptop), and db/api/auth/web typecheck passes. The full smoke regression has **not** been run. **Owner to do:** commit, push, confirm the Vercel login works, and consider setting the Vercel function region to Singapore (`sin1`) to match the database. The student dashboard makes about 67 queries, so cross-region latency adds up.
>
> **▶ RESUME POINT (2026-11-15, new Supabase project):** The owner moved to project `qduhwlrznzmjzeslwezu` (Singapore). Email stopped because the root `.env` had the new `SUPABASE_URL` with the **old** project's key (401 Invalid API key), and `apps/web/.env.local` still pointed `pnpm dev` at the old database. `.env.local` was moved to `apps/web/.env.local.old`; the root `.env` is now the only env file, and `pnpm email:check` detects both problems. **Owner to do:** paste the new project's publishable key, redo SMTP, templates and OTP 6/600 on the new project, restart `pnpm dev`, then run `pnpm email:check <address>`.
>
> **▶ RESUME POINT (2026-11-15, email verified):** Live email works end to end. Gmail SMTP is set in Supabase, and the owner confirmed a student verified and signed in. The rejection was caused by Supabase's Email OTP Length being 8 while the form only held 6 characters (fixed by D-137). The owner was advised to set the length to 6 and the expiry to 600 s to match the copy. The D-135–D-137 email work and the M7.6/M7.7 changes are still **uncommitted**. Next: the owner is starting real data entry with the bulk resident CSV import at `/allocator/import`; the guide is `docs/DATA-IMPORT.md`.
>
> **▶ RESUME POINT (2026-11-14, email fix):** The email code path was **not working**: `SUPABASE_URL`/`SUPABASE_ANON_KEY` are not in any env file, so every code went to the dev console and Supabase `auth.users` is empty (nothing was ever sent). The code is fixed (D-136): reset now uses `/otp` instead of `/recover`, reset codes go only to active app accounts, the auth smoke always uses the console transport, and `pnpm email:check` diagnoses the setup. **Owner still has to do:** add the two env vars, set the Confirm signup + Magic Link templates, and configure custom SMTP (`docs/EMAIL.md` steps 1–5), then run `pnpm email:check <address>`. The live end-to-end send was verified on 2026-11-15 (above); `pnpm typecheck` and `m7-auth-smoke` pass. One real signup (`aadesai_b23@it.vjti.ac.in`, 2026-11-14) is unverified and can use Resend once mail works. The D-135/D-136 work and the M7.6/M7.7 changes are still **uncommitted**.
>
> **STATUS (2026-11-14):** M7 is complete except live email delivery (above). M7.6 i18n is done (module catalogs, MR/HI filled, typed key parity; `docs/i18n-review.md` is the owner review list). M7.7 verification is green: `pnpm typecheck` 6/6, `pnpm build` passes, and all 12 smoke scripts pass in sequence after a fresh `pnpm db:seed`. Those smoke runs used the console transport and never exercised Supabase mail.

---

## 0. TL;DR

- Monorepo: Turborepo + pnpm · Next.js 15 (App Router) · tRPC v11 (embedded at `/api/trpc`) · Drizzle + Postgres (Supabase) · Better-Auth · Tailwind with a custom **Neubrutalism** design system.
- **Milestones M0–M6 and steps M7.1, M7.1b, M7.2, M7.3, M7.4, M7.5 and M7.6 are complete** (typecheck clean; smoke scripts pass against the live DB as of M7.5).
- **M7.7** (polish/release check) is done; there is no pending implementation step in v1.
- **Deferred to v2 (owner decision, 2026-11-07):** Expo/native mobile app. v1 stays responsive web only.
- **Source of truth order:** owner's answers in chat > `docs/DESIGN.md` (decision log D-01…D-138) > `docs/MODULES.md` > `SRS.md` (v1.0, frozen, never edit).

---

## 1. Documents you must read before coding

| File | Why |
| --- | --- |
| `docs/DESIGN.md` | **Authoritative.** SRS deviations (§1), roles (§2), decision log D-xx (§3), module designs (§4–§11), data model (§12), milestones (§13), v2 list (§14). When it conflicts with the SRS, DESIGN wins. |
| `docs/MODULES.md` | Design-system class table, plus one section per implemented module (routes, who, what, rules, smoke command). |
| `docs/DATA-IMPORT.md` | Owner/staff guide for bulk resident import (sheet format, room layout check, results). Keep it in sync if the import columns or rules change. |
| `docs/USERS.md` | **Local only, git-ignored.** Staff login list and passwords. A fresh clone won't have it; the emails are in `scripts/seed.ts`, and the password is `SEED_STAFF_PASSWORD` (default `ChangeMe123!`). Never put passwords back in the README. |
| `README.md` | **Short and public.** The owner's professor reads it: what the app is, roles, how to run it, demo logins. **Keep technical detail out of it.** |
| `SRS.md` | Original spec v1.0. Kept as the submitted artifact (D-105). **Do not edit** `SRS.md`, `SRS.tex` or `SRS.pdf`. |
| This file | Status + plan + working rules. |

---

## 2. How the owner wants work done (working rules)

These rules held through M0–M6. Keep following them.

1. **Ask before deciding.** If you hit an ambiguous product or behaviour choice that `DESIGN.md` doesn't answer, **stop and ask the owner**. Give a short question with 2–4 concrete options and mark your recommendation. Don't guess.
2. **Log every decision.** After the owner answers, add a row to the right table in `docs/DESIGN.md` §3 using the **next D-number** (the last one is **D-137**). If it supersedes an older decision, say so in the "Superseded decisions" line.
3. **Build in milestone order, one sub-step at a time.** Each sub-step ends with:
   - the server: tRPC router procedures guarded by `roleProcedure(...)` (RBAC is always server-side);
   - the UI: Next.js pages in `apps/web/src/app/...` that use the Neubrutalism classes and `@hostel/ui` primitives;
   - a **smoke script** `scripts/m7-<topic>-smoke.ts` that drives the routers via `createCaller` with fake sessions, asserts the rules, and **cleans up all temporary data it created** (copy the pattern in `scripts/m6-smoke.ts`);
   - a **section in `docs/MODULES.md`** in the same format as the M1–M6 sections (route table + rules + smoke command). Update the README only if a new user-facing module or role appears, in one plain-language line;
   - `pnpm typecheck` passing and the smoke script passing;
   - **a git commit** (see rule 8).
4. **Schema changes:** edit `packages/db/src/schema/*.ts`, then `pnpm db:generate` (creates `packages/db/drizzle/000N_*.sql`) and `pnpm db:migrate`. Never hand-edit generated migrations. Afterwards `cd packages/db && npx drizzle-kit check` must say "Everything's fine".
5. **Audit-log every staff action** with the `audit()` helper in `packages/api/src/lib/helpers.ts` (D-95).
6. **Design system is mandatory** (D-108). Use only the `nb-*` classes in `apps/web/src/app/globals.css` and the `@hostel/ui` primitives (`Button`, `Card`, `Input`, `Label`). No ad-hoc colours, rounded corners or blurred shadows. Text is black on every fill; white text only on black. Keep visible focus rings and `prefers-reduced-motion` support.
7. **Match the surrounding code:** same naming, same comment density, same patterns (e.g. `formatMoney` / `formatDate` helpers, `trpc.auth.me.useQuery` for role gating in pages, `"use client"` pages calling tRPC hooks).
8. **Git:** commit after each verified sub-step/milestone with a clear message (`M7.1: admin roles, audit log, academic year`). Work on `main` unless the owner says otherwise. Never commit `.env` / `.env.local` (already gitignored). Don't push; the owner pushes. **Don't add AI attribution**: no `Co-Authored-By` trailers or "Generated with" lines in commits or PRs. The owner is the only author.
9. **No file storage service.** Attachments, photos and documents are **pasted external URLs** everywhere so far (notices, complaints, marketplace, fee proofs). Keep it that way unless the owner changes it (see open question Q4).
10. **Report honestly.** If a test fails or a step was skipped, say so with the output.

---

## 3. What is DONE (verified 2026-11-09)

Verification run on 2026-11-14: `pnpm typecheck` pass (after M7.6). Last full smoke run 2026-11-09: all 12 scripts pass in sequence (M1–M7.5), `drizzle-kit check` fine. M7.7 reruns the suite after a fresh seed.

| Milestone | Status | What exists | Smoke |
| --- | --- | --- | --- |
| **M0 Foundation** | ✅ | Monorepo, Drizzle schema v1 (all tables in DESIGN §12, incl. `otp_code`, `audit_log`), Better-Auth email+password with college-email validation (`packages/auth/src/college-email.ts`), auto Student role on signup, tRPC + `roleProcedure` RBAC, `packages/ui`, Neubrutalism design system, seed (`scripts/seed.ts`: hostels A/E/C/D/PG, rooms, beds, 3 messes, zones, reservation categories, sample fee structures, 15 staff accounts) | — |
| **M1 Allotment** | ✅ | `/apply` (profile, guardian, documents, CGPA/CET/diploma %, groups 1–4, ranked hostel preferences), `/allocator` (verification queue, ranklist, offers w/ 72 h expiry, waitlist), `/offers` (student accept/decline), `/structure` (hostel/floor/room/bed CRUD), allocation + room history. Room retention and year-end re-allotment were added later in M7.1b (see below) | — |
| **M1+ Resident import** (added after M6) | ✅ | `/allocator/import` CSV import of current residents straight into beds; `pnpm db:seed-residents` imports 5 temp residents across all blocks | `scripts/m1-import-smoke.ts` |
| **M2 Mess** | ✅ | `/mess` (phone QR card, subscription, menu, leaves, bills), `/mess/manage` (rates + 20/40/40 split, windows, weekly menu, leave approvals, billing), `/mess/scan` (camera + manual, duplicate override audit-logged, offline queue w/ idempotent scan IDs). Meal-based skip-cap billing (D-57/D-68) | `scripts/m2-smoke.ts` |
| **M3 Fees & documents** | ✅ | `/fees`, `/fees/manage`, `/fees/receipts/[id]` (sequential per hostel/year), `/documents`. SB Collect proof → Accountant verifies; no partial payments; defaulters deferred (D-55) | `scripts/m3-smoke.ts` |
| **M4 Security** | ✅ | `/security` (Warden nightly attendance, 3+ absence flags, outpass approval + delegation, overdue list, staff leave approvals), `/outpass` (student, signed QR pass), `/gate` (watchman zone-scoped OUT/RETURN scans + visitor log), `/staff` (staff leave). Zones A+E / C / D / PG (D-67) | `scripts/m4-smoke.ts` |
| **M5 Notices / complaints / feedback** | ✅ | `/notices`, `/notices/manage` (scoped, scheduled, pinned, editable w/ audit, archive, read receipts, curfew-change notice), `/complaints` (anonymous w/ tracking codes stored in browser; maintenance requests identified with room; D-107 rate limits), `/feedback` | `scripts/m5-smoke.ts` |
| **M6 Marketplace + chat** | ✅ | `/marketplace`, `/new`, `/mine`, `/[id]`, `/chats`, `/chats/[id]`, `/admin`. Same-gender visibility across blocks, 30-day expiry + renew, 1:1 listing chat with polling + unread counts, admin-only takedown | `scripts/m6-smoke.ts` |
| **M7.1 Admin tools** | ✅ | `admin` router + `/admin`, `/admin/roles` (assign/revoke scoped staff roles, disable/enable accounts), `/admin/audit` (filterable, paginated), `/admin/years` (create + activate; residents keep beds). New column `user.disabled_at` (migration 0004), enforced in `protectedProcedure` and a Better-Auth `session.create` hook. D-113–D-116. Details in `docs/MODULES.md` | `scripts/m7-admin-smoke.ts` |
| **M7.1b Re-allotment** | ✅ | `reallotment` router + `lib/reallotment.ts`; carry-forward groups (`allotment_group.retain_room_id`, migration 0005), automatic retention at ranklist generation by avg CGPA ≥ threshold with Allocator override, carried-over residents can take offers to move (old bed released, history `moved`), bulk vacate on the Allocator's vacate date. UI: carry-forward choice on `/apply`, console at `/allocator/reallotment`. D-116–D-121 | `scripts/m7-reallot-smoke.ts` |
| **M7.2 Auth & language** | ✅ | Better-Auth `emailOTP` plugin: required 6-digit email verification for new signups, OTP password reset (10 min, 5 attempts, hashed); `/verify-email`, `/forgot-password`; `user.locale` (migration 0006) + `auth.setLocale` + `hostel_locale` cookie; first-login language card and dashboard switcher; migration 0007 marks pre-existing accounts verified. D-122–D-124 | `scripts/m7-auth-smoke.ts` |
| **M7.3 Notifications** | ✅ | `notification` table (migration 0008) + `notice.notified_at` (0008, backfilled by 0009); `lib/notify.ts` (`notify`, `usersWithRoles`, `notifyNotice`, `deliverDueNotices`); `notifications` router; hooks in the students, ranklist, offers, reallotment, security, mess, fees, notices, complaints and marketplace routers; floating bell + `/notifications`. D-125–D-128 | `scripts/m7-notifications-smoke.ts` |
| **M7.4 Role dashboards** | ✅ | `dashboard` router (`student`, `warden`, `rector`, `messManager`, `messStaff`, `watchman`, `allocator`, `accountant`, `admin`); `/dashboard` renders one tab per held role (last tab in `hostel_dashboard_tab` cookie), scanner button first for mess/gate roles, tools list for pages without widgets. Widgets follow DESIGN §10. D-129–D-133 | `scripts/m7-dashboard-smoke.ts` |
| **M7.7 Polish & release** | ✅ | Root `app/error.tsx` + `app/loading.tsx` boundaries (server routes such as `/dashboard`), state audit across every page, 390px pass on `/mess/scan`, `/gate`, `/outpass`, keyboard/contrast check (existing `:focus-visible` + reduced-motion rules). `pnpm typecheck` 6/6, `pnpm build` pass, all 12 smoke scripts pass after fresh seed | all 12 |
| **M7.6 i18n EN/MR/HI** | ✅ | All static strings extracted into `packages/i18n/src/messages/modules/*` (`{en,mr,hi}` per module, typed key parity), every page and all dashboard panels converted to `useLocale()`/`getTranslator()`, locale-aware `Intl` dates + `₹` en-IN money via `apps/web/src/lib/format.ts`, Noto Sans Devanagari via `next/font`. Owner review list in `docs/i18n-review.md`. D-98/D-111/D-122 | — |
| **M7.5 CSV exports** | ✅ | `exports` router (`general`: occupancy/attendance/movements; `mess`: scans/subscriptions/bills; `fees`: payments/receipts), `/api/exports` authenticated CSV download route, `lib/csv.ts` (BOM, CRLF, quoting, formula guard) and `ExportLinks` buttons on `/security`, `/mess/manage`, `/fees/manage`, `/admin`. D-97/D-134 | `scripts/m7-exports-smoke.ts` |

Notes about the current code:
- `complaint.author_id` exists, but it is set **only for identified maintenance requests** (D-80). Anonymous complaints store `null`. This is intentional; don't "fix" it.
- `/dashboard` is now the per-role dashboard (M7.4). It loads only the active tab's data; the tab list and tools live in `apps/web/src/app/dashboard/tabs.ts`, widgets in `panels.tsx`.
- **Dashboard procedures batch their queries** (student and admin in groups of ≤5, admin also awaits `markOverdue` before the batches). The shared postgres-js pool defaults to 5 connections; a single `Promise.all` of 9+ nested queries used to stall the pool and hit the 120 s statement timeout. The real cause (found 2026-12-08) was postgres-js pipelining queries onto busy connections, which Supabase's transaction pooler mishandles. `packages/db/src/client.ts` now sets `max_pipeline: 0`, so don't remove it. Keep future dashboard aggregates small and batched anyway, for speed.
- **i18n (M7.6):** UI copy lives in `packages/i18n/src/messages/modules/*` and is spread into `en.ts`/`mr.ts`/`hi.ts`; `MessageKey` is inferred from English and the other catalogs are `Record<MessageKey, string>`, so a missing translation fails typecheck. Client pages use `useLocale()`, server pages `getTranslator()`. Dates use `Intl` with the active locale; money is always `₹` + en-IN. Fee receipts keep an English body (FR-11.2) with only their chrome translated. See `docs/i18n-review.md`.
- **Email codes (D-135):** when `SUPABASE_URL` + `SUPABASE_ANON_KEY` are set, signup/resend and password-reset codes are sent and checked by Supabase Auth (`packages/auth/src/supabase-mail.ts`); Better Auth's `user.email_verified` / `account.password` are updated after a successful check. Without those env vars the old console transport remains for local dev. Password reset also goes through `/otp`, not `/recover` (D-136). Hosted Supabase needs **custom SMTP** for addresses outside the project team. Setup/troubleshooting: `docs/EMAIL.md`; diagnose with `pnpm email:check [address]`. The `otp_code` table is still unused and reserved for SMS OTP (v2).
- `packages/i18n` catalogs are typed: `mr.ts` / `hi.ts` are `Record<MessageKey, string>`, so a key missing from either fails typecheck. Client pages use `useLocale()` from `apps/web/src/lib/locale.ts`; server pages read `me.user.locale`, then the `hostel_locale` cookie (see `/dashboard`).
- `settings` router: registration/fee window, curfew, offer expiry (Admin). Role, account, audit and year management live in the `admin` router (M7.1).
- **Active allocation = `allocation.end_date IS NULL`**, regardless of `academic_year_id`. That's why residents keep their beds when the active year changes. Most routers rely on this; keep it.
- **Staff-account gap:** per D-113 the Admin only assigns roles to existing accounts, and signup only accepts student-pattern emails. So a brand-new staff member (e.g. `warden.b@vjti.ac.in`) currently can't get an account except by adding them to `scripts/seed.ts`. Raise this with the owner if it becomes a problem (see Q6).
- `packages/auth` now depends on `drizzle-orm` (for the disabled-account hook). If a running `pnpm dev` shows "Cannot find module './vendor-chunks/...'" after a dependency change, restart it.
- **Offer-expiry setting key** is `offer_expiry_hours` (read by `getOfferExpiryHours`, written by `settings.updateOfferExpiry`); `scripts/seed.ts` now seeds the same key, so the old mismatch is gone.
- **Smoke tests must only use genuinely free beds** (`beds.is_occupied = false`, and for whole rooms no active allocation), and their cleanup must only free beds of allocations they created. `m2`/`m3` used to grab C-101-A unconditionally, which is where `pnpm db:seed-residents` puts a resident. That made them fail and wrongly mark the real resident's bed free. This was fixed on 2026-11-07.
- **Smoke tests that switch the active year** (`m7-admin`, `m7-reallot`) restore it in `finally`. Don't run two of them at the same time.
- No test framework, lint config or CI. The smoke scripts are the test suite and run against the real DB in `.env`.

---

## 4. What is PENDING

### In v1 (M7, confirmed by the owner on 2026-11-07)
1. ~~Admin tools~~ ✅ done in M7.1.
1b. ~~Yearly re-allotment~~ ✅ done in M7.1b. Original scope: students apply each year for carry-forward (same room) or a new room; new CGPA-based ranklist; approval by ranklist + group average CGPA; Allocator re-allots same room (data retained), moves to another block, or removes.
2. ~~Auth completion~~ ✅ done in M7.2.
3. ~~In-app notification bell~~ ✅ done in M7.3.
4. ~~Role dashboards~~ ✅ done in M7.4.
5. ~~CSV exports~~ ✅ done in M7.5 (D-97/D-134).
6. ~~i18n EN/MR/HI everywhere~~ ✅ done in M7.6 (D-98/D-111/D-122). All strings in catalogs, AI-written MR/HI with owner review in `docs/i18n-review.md`, staff default to EN, Noto Sans Devanagari (NFR-9).
7. ~~Polish~~ ✅ done in M7.7. Root error/loading boundaries, state audit, 390px pass on scanner/gate/outpass, keyboard/contrast check, `pnpm build` and `pnpm typecheck` pass.

### Deferred to v2 (don't build)
Expo/native mobile apps (student + scanner) · native push · defaulter lists · partial payments / gateway · marketplace reports · guardian notifications · overnight visitors · captcha/Turnstile · SMS OTP · rotating QR · staff attendance · CR role · automatic year rollover · signup confirmation email. (DESIGN §14 + D-109.)

### Open questions: ask the owner when you reach the relevant step
- ~~Q1~~ answered: account + cookie mirror (D-122).
- ~~Q2~~ answered → D-125…D-128.
- ~~Q3~~ answered: graduation auto-disable deferred to v2 (D-115).
- ~~Q7~~ answered → D-117…D-120. Original questions:
  - (a) Does a carry-forward request need the whole current room group to apply together, or can individuals request to stay?
  - (b) What's the CGPA threshold for retention (a setting, default?), and does an approved carry-forward skip the ranklist entirely?
  - (c) When does a resident who wasn't re-allotted lose their bed: at year activation, at a date the Allocator picks, or when the Allocator clicks "remove"?
  - (d) Do final-year students who graduate get vacated by the Allocator manually?
  - (e) Does "move to another block" go through the normal offer/accept flow?
- **Q4 (any):** D-76/D-82 say "3 files × 5 MB" attachments, but every module was built with **pasted URLs** (no storage). Keep URLs for v1, or add Supabase Storage uploads?
- ~~Q5~~ answered → D-134 (column sets).
- **Q6 (any):** Should the Admin be able to create staff accounts after all (see the staff-account gap in §3)?

---

## 5. Plan of action (M7)

Do these in order. Each step has its own acceptance criteria, and you commit after each one.

### M7.1 Admin: roles, audit log, academic year ✅ (2026-11-07)
Done. See §3 and `docs/MODULES.md` → "M7.1 admin tools".

### M7.1b Yearly re-allotment (carry-forward vs new room) ✅ (2026-11-07)
Done. See `docs/MODULES.md` → "M7.1b year-end re-allotment". The plan below is kept for reference.

- **Ask Q7 first**, then log the answers as D-117+.
- Likely shape (confirm with the owner):
  - the application gets a type: `carry_forward` or `new_room`;
  - existing residents may apply while allocated, and offers/ranklist stop treating an active allocation as a blocker for this flow;
  - the ranklist for the active year uses group average CGPA;
  - the Allocator gets actions to **retain** (keep the same allocation and re-stamp it to the new year, history kept), **move** (end the old allocation, create a new one in another block via offer or direct allot), or **remove** (vacate);
  - the `retention_cgpa_threshold` setting is editable by the Admin/Allocator.
- Touches `packages/api/src/routers/{students,groups,ranklist,offers,allocations}.ts`, `/apply`, `/allocator`.
- **Smoke:** `scripts/m7-reallot-smoke.ts`. Keep `scripts/m1-import-smoke.ts` and `scripts/m6-smoke.ts` passing.

### M7.2 Auth: OTP verification, password reset, language choice ✅ (2026-11-07)
Done. See `docs/MODULES.md` → "M7.2 email verification, password reset & language". The plan below is kept for reference.

- Email OTP using the existing `otp_code` table. The dev transport logs to the console (Resend comes later, Assumption 4). Use Better-Auth's email-OTP plugin if it fits the schema; otherwise use custom procedures. Hash the codes, set expiry and attempt limits.
- Pages: `/verify-email`, `/forgot-password`, `/reset-password`, and the first-login language picker (ask **Q1**).
- Seeded staff accounts stay exempt from the college-email pattern.
- **Smoke:** `scripts/m7-auth-smoke.ts`.

### M7.3 In-app notifications (bell) ✅ (2026-11-08)
Done. See `docs/MODULES.md` → "M7.3 in-app notifications". The plan below is kept for reference.

- New `notification` table (user_id, type, title, body, link, read_at, created_at) plus a helper `notify(db, userIds, payload)` in `packages/api/src/lib/`.
- Hook it into the existing routers at the agreed events (ask **Q2**). Respect complaint anonymity: never notify in a way that reveals who filed an anonymous complaint.
- A bell with an unread count in the layout/header (polling like the marketplace chat), and a `/notifications` page.
- **Smoke:** `scripts/m7-notifications-smoke.ts`.

### M7.4 Role dashboards ✅ (2026-11-08)
Done. See `docs/MODULES.md` → "M7.4 role dashboards". The plan below is kept for reference.
- Replace the `/dashboard` link list with the per-role widgets from DESIGN §10. A user with several roles sees several sections.
  - Student: mess card button (no QR on home), next meal, notices, outpass status, today's in-time, complaints, marketplace updates, pending mess leaves, pending fee.
  - Warden / Rector / Mess Manager / Watchman / Allocator / Accountant / Admin: as listed in DESIGN §10.
- Add aggregate procedures (e.g. `dashboard.student`, `dashboard.staff`), all scoped server-side.
- **Smoke:** `scripts/m7-dashboard-smoke.ts`.

### M7.5 CSV exports ✅ (2026-11-09)
Done. See `docs/MODULES.md` → "M7.5 CSV exports". The plan below is kept for reference.
- Export procedures/route handlers per D-97 with role scoping (D-134 lists the columns). Download buttons on the relevant manage pages.
- **Smoke:** `scripts/m7-exports-smoke.ts` (checks RBAC, headers and row scoping).

### M7.6 i18n everywhere ✅ (2026-11-14)
Done. See `docs/MODULES.md` → "M7.6 i18n" and `docs/i18n-review.md`. The plan below is kept for reference.
- Move every static UI string in `apps/web` into `packages/i18n/src/messages/en.ts`. Keep `MessageKey` typed, and type `mr.ts` / `hi.ts` against it so a missing key fails typecheck.
- Fill in the Marathi and Hindi translations (AI-translated). Then **give the owner a review list** of the new keys with EN/MR/HI side by side, e.g. `docs/i18n-review.md`.
- Locale provider/hook that reads the persisted locale (from M7.2) and a language switcher. Staff default to EN. User-entered data stays as typed. Receipts print in English (FR-11.2).
- Add Noto Sans Devanagari via `next/font`.

### M7.7 Polish and release check ✅ (2026-11-14)
Done. `pnpm typecheck` and `pnpm build` pass; all 12 smoke scripts pass after a fresh `pnpm db:seed`. Root error/loading boundaries were added; no page lacked loading/empty/error handling. See `docs/MODULES.md` → "M7.7".
- Loading/empty/error states on every page, a phone-width pass (especially `/mess/scan`, `/gate`, `/outpass`), a keyboard/contrast pass.
- `pnpm build` passes. All smoke scripts (M1–M7) pass in sequence after a fresh `pnpm db:seed`.
- Remove the "In progress" line from `README.md`, and update `docs/MODULES.md` and this file.

---

## 6. Quick reference

```bash
pnpm install
pnpm dev                     # http://localhost:3000
pnpm typecheck               # must pass before every commit
pnpm build
pnpm db:generate && pnpm db:migrate
pnpm db:seed                 # structure, messes, zones, staff (password ChangeMe123!)
pnpm db:seed-residents       # 5 temp residents
pnpm exec tsx scripts/m<N>-smoke.ts
pnpm exec tsx scripts/m7-exports-smoke.ts
```

- Env: only the root `.env`, copied from `.env.example`; `apps/web/next.config.ts` loads it for the web app. Don't use `apps/web/.env.local`: it overrides the root file and once left `pnpm dev` on the old Supabase project (2026-11-15). `DATABASE_URL` = Supabase transaction pooler (6543), `DIRECT_URL` = session pooler (5432).
- Key code locations:
  - RBAC: `packages/api/src/trpc.ts` (`protectedProcedure`, `roleProcedure(...roles)`)
  - Shared helpers: `packages/api/src/lib/helpers.ts` (`audit`, `getActiveYear`, `getSetting`, windows, `todayISO`)
  - Router registry: `packages/api/src/root.ts`
  - Schema: `packages/db/src/schema/*.ts` (enums in `enums.ts`)
  - Web tRPC client: `apps/web/src/lib/trpc.ts`; role helpers: `apps/web/src/lib/roles.ts`
  - Design tokens/classes: `apps/web/src/app/globals.css` (class table in `docs/MODULES.md`), `apps/web/tailwind.config.ts`
  - i18n: `packages/i18n/src/index.ts` (`translate(locale, key, vars)`)
  - Email: `packages/auth/src/supabase-mail.ts`, `docs/EMAIL.md`
- Roles enum: `student, allocator, warden, rector, mess_manager, mess_staff, accountant, watchman, administrator`.
- Seeded logins: see the table in `README.md`.
