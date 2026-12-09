# Modules — routes, rules and smoke tests

Detailed reference for each implemented module: who can use which route, the business rules, and the smoke test that verifies it. Product decisions (D-xx) are in `docs/DESIGN.md`; status and plan are in `docs/HANDOFF.md`.

Run any smoke test after `pnpm db:seed`. Each one creates temporary data and removes it again.

## Design system (Neubrutalism)

All visual styling is centralised in `apps/web/src/app/globals.css` (tokens + component classes) and exposed to Tailwind via `apps/web/tailwind.config.ts`. Screens must use these classes rather than ad-hoc colours:

| Class                                                                                   | Use                                        |
| --------------------------------------------------------------------------------------- | ------------------------------------------ |
| `nb-card`, `nb-card--paper`, `nb-card--white`                                           | Bordered surfaces with hard offset shadows |
| `nb-btn` + `nb-btn--primary/secondary/yellow/red/green/blue/ghost/link`, `nb-btn--sm/lg/icon` | Buttons, links-as-buttons                  |
| `nb-input`, `nb-label`                                                                  | Form fields (monospace input)              |
| `nb-tag` + `nb-tag--yellow/green/orange/red`                                            | Status/category chips (uppercase)          |
| `nb-row`                                                                                | Bordered list rows                         |
| `nb-alert`, `nb-alert--success`                                                         | Inline error/success messages              |
| `nb-link`, `nb-highlight`                                                               | Underlined links, yellow text highlight    |

Rules: 3–4 px black borders, 4–8 px hard shadows (no blur), flat fills, zero radius, press-down hover/active, 4 px black focus rings. Text is black on every fill colour (including yellow/red/blue/green/orange); white text only on black. Respect `prefers-reduced-motion`. The `packages/ui` primitives (`Button`, `Card`, `Input`, `Label`) already apply these classes, so new screens inherit the style automatically.

## M1 resident import

| Route             | Who                     | What                                                            |
| ----------------- | ----------------------- | --------------------------------------------------------------- |
| `/allocator/import` | Allocator / Administrator | Paste/upload a CSV of current residents and allot beds directly |

CSV columns: `name,email,rollNumber,branch,admissionYear,studyYear,isDsy,gender,hostelCode,roomNumber,bedLabel,phone,password,startDate`. Required: name, email, roll number, branch, admission year, study year, gender and hostel code. Leave room/bed blank to auto-pick the first free bed in that block.

Import rules: existing accounts are matched by email; new accounts are created with the temporary password in the form (default `ChangeMe123!`) and get the Student role. Block gender must match the resident, occupied beds are rejected, each row reports allocated/skipped/error, and successful rows create an allocation, room history entry and audit log entry. Resident application status becomes `allotted` if an application exists for the active year.

Step-by-step guide for staff (room layout check, sheet format, reading results): `docs/DATA-IMPORT.md`.

For quick local testing, `pnpm db:seed-residents` removes and re-imports five residents across A, E, C, D and PG with password `ChangeMe123!`.

Run the resident-import smoke test after seeding:

```bash
pnpm exec tsx scripts/m1-import-smoke.ts
```

## M2 mess

| Route          | Who                                       | What                                                                                                                                         |
| -------------- | ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `/mess`        | Student                                   | Phone mess card QR, monthly subscription, next meal, today's scans, published menu, leave requests, bills                                    |
| `/mess/manage` | Mess Manager / Administrator              | Rates + 20/40/40 split, subscription toggle, meal windows, weekly menu editor + publish, leave approvals, monthly bill generation/issue/paid |
| `/mess/scan`   | Mess Staff / Mess Manager / Administrator | Camera QR scan, manual code entry, name/roll/phone lookup, duplicate warning + audit-logged override, offline queue with idempotent scan IDs |

Flow: manager opens the subscription window → student subscribes → student shows the signed phone QR at the counter → first scan of a meal counts, duplicates are rejected (override is logged but never counts a second meal), out-of-window scans are rejected → missed scans/approved leaves become skips → manager generates the monthly bill using the capped refund formula.

Billing: `payable = days × daily_rate − refund`, with `refund = min(breakfast_skips, 10) × 0.20D + min(lunch_skips + dinner_skips, 5) × 0.40D`. Mess-only students can subscribe at the same rate. QR tokens are HMAC-signed with `MESS_QR_SECRET` (falls back to `BETTER_AUTH_SECRET`).

Run the mess smoke test after seeding:

```bash
pnpm exec tsx scripts/m2-smoke.ts
```

## M3 fees & documents

| Route                 | Who                                   | What                                                                                                                       |
| --------------------- | ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `/fees`               | Student                               | Assigned fee, fee window, SB Collect proof submission, payment status/history, receipt link                                |
| `/fees/receipts/[id]` | Student / Accountant / Rector / Admin | Printable receipt with hostel-year sequence number                                                                         |
| `/fees/manage`        | Accountant / Rector / Admin           | Fee structures, assignment generation, payment verification + receipt issue, document verification queue, admin fee window |
| `/documents`          | Student                               | Upload fee proofs and personal documents, track verification                                                               |

Fee flow: Rector configures fee structures per hostel/year/reservation category (sample OPEN structures are seeded) → Accountant generates assignments for actively allocated students → student pays through SB Collect and submits payer name, amount, date and proof URL during the fee window → Accountant verifies → system issues a receipt numbered sequentially per hostel/year (e.g. `C-2026-0001`) → student can print/save the receipt.

Offer-allotted students (D-138): accepting a bed offer allots the bed and creates the fee assignment straight away, and the fee proof must be submitted before that **offer's expiry** (the same `offer_expiry_hours` window), not the yearly fee window. Submitting before accepting or after the deadline is refused; the Accountant can verify at any time. `/offers` shows "1. Bed allotted → 2. Fee payment confirmation" with the deadline and fee status; `/fees` and the dashboard show "Fee deadline" with the date and time. Carried-over and imported residents still use the yearly fee window. Smoke: `pnpm exec tsx scripts/offer-fee-smoke.ts`.

Rules: the submitted amount must match the assignment exactly; only one payment can await verification at a time; rejected payments can be resubmitted; fee proofs route to the Accountant, other personal documents to the Rector, and the Administrator can verify either. Fee documents/URLs are still external links in v1 (no file storage service). Defaulter lists are deferred to v2 per D-55.

Run the fees smoke test after seeding:

```bash
pnpm exec tsx scripts/m3-smoke.ts
```

## M4 security registers

| Route       | Who                                   | What                                                                                                               |
| ----------- | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `/outpass`  | Student                               | Request an outpass, guardian/place details, live curfew status, approved signed QR, gate in/out timeline           |
| `/security` | Warden / Rector / Administrator       | Nightly attendance board + monthly report, outpass approvals, overdue returns, visitor logs, staff leave, delegation |
| `/gate`     | Watchman / Warden / Rector / Admin    | Camera/manual outpass QR scan, visitor entry/checkout, gate register (Wardens/Rectors are view/visitor only)        |
| `/staff`    | Staff                                 | Staff leave request; Rector approves level 1 and Administrator approves level 2                                    |

Security flow: Warden marks nightly attendance (approved outpasses pre-fill `on_out`; 3+ consecutive absences flag) → student requests an outpass → Warden/Rector approves or rejects, or an active delegation can approve → Watchman scans the signed QR once for OUT and again for RETURN → overdue `out` passes are marked `overdue` and surfaced to the Warden. Visitors require name, phone and ID proof; Watchman creates/checks out and Warden/Rector/Admin can review zone-scoped logs.

Rules: attendance is Warden-only (Rector/Admin view); outpasses are always approvable with no duration cap (D-62); delegation can go to any staff member for a limited window (D-64/D-69); visitor ID proof is mandatory (D-66); zones are A+E shared, C, D and PG (D-67); today's `in` time is the latest gate RETURN scan (D-102). QR tokens are HMAC-signed with `SECURITY_QR_SECRET` (falls back to `BETTER_AUTH_SECRET`).

Run the security smoke test after seeding:

```bash
pnpm exec tsx scripts/m4-smoke.ts
```

## M5 notices, complaints & feedback

| Route             | Who                                               | What                                                                                                               |
| ----------------- | ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `/notices`        | All signed-in users                               | Scoped notice board with pinned/urgent tags, attachments, publish/expiry display, passive read receipts             |
| `/notices/manage` | Admin / Rector / Warden / Mess Manager            | Create, schedule, edit, archive/restore notices; attachment URLs; Admin curfew settings with optional notice        |
| `/complaints`     | Student / Warden / Rector / Mess Manager / Admin  | Anonymous complaints or identified maintenance requests with room, tracking code, staff list, replies, status updates |
| `/feedback`       | Student / Mess Manager / Rector / Admin           | One mess-food rating per meal/day, one hostel-service rating per day, own history, manager feedback dashboard        |

Notices: Administrator authors college notices; Rector/Warden author their hostel block; Mess Manager authors their mess (D-70). Audience is scope-level only, with hostel allocation and active mess subscription deciding visibility (D-72). Edit is audited, archive is soft-delete, and read receipts are passive (D-73/D-74). Changing curfew can publish a college notice (D-75). Attachments are up to three external URLs (D-71); no file storage service is used.

Complaints: mess/hygiene/discipline/other complaints are anonymous and store no author identity (D-78); maintenance requests are identified and attach the active room so staff can act (D-80). Tracking codes are shown once and stored in the student's browser. Login is required, with per-account/device rate limits, duplicate nudges, a 20-character minimum and up to three attachments (D-83). One staff complaint list is shared; routing decides notifications only (D-84).

Feedback: mess feedback requires an assigned mess and is unique per student/meal/day; hostel-service feedback is unique per student/day (D-81). Mess Managers see their own mess feedback, while Rectors and Administrators see all.

Run the M5 smoke test after seeding:

```bash
pnpm exec tsx scripts/m5-smoke.ts
```

## M6 student marketplace

| Route                      | Who                 | What                                                                                          |
| -------------------------- | ------------------- | --------------------------------------------------------------------------------------------- |
| `/marketplace`             | Student             | Browse same-gender listings with search, category, block and price filters                    |
| `/marketplace/new`         | Student             | Post a listing with title, category, description, price and up to six photo URLs              |
| `/marketplace/mine`        | Student             | Edit, renew, mark available/reserved/sold, or remove your own listings                        |
| `/marketplace/[id]`        | Student             | Listing detail with photo gallery, seller block and 1:1 chat entry                            |
| `/marketplace/chats`       | Student             | Thread list with unread counts and last-message previews                                      |
| `/marketplace/chats/[id]`  | Student             | Private chat with text, photo URLs, read receipts and polling refresh                        |
| `/marketplace/admin`       | Administrator       | Review all listings and take down inappropriate ones                                          |

Marketplace rules: listings are student-only and visible only to the same hostel gender across all blocks (A/E girls, C/D/PG boys); the seller's block is shown, and posting requires an active allocation (D-85/D-86). A listing has title, category (furniture/electronics/books/other), description, up to six pasted photo URLs, a price (₹0 allowed) and status available/reserved/sold; it expires after 30 days and can be renewed. Buyers contact sellers through a listing-linked 1:1 chat with text and image URLs; there are no in-app payments. Only the Administrator can take listings down, and taken-down listings disappear for students. No upload storage service is used.

Marketplace photos are external links. `apps/web/src/lib/images.ts` rewrites Google Drive share links (`/file/d/<id>/view`, `open?id=`, `uc?id=`) to `drive.google.com/thumbnail?id=<id>&sz=w1600` and Dropbox `?dl=0` links to `?raw=1` when they are shown; stored links are not changed. `components/listing-photo.tsx` shows "Photo can't be shown" instead of a broken image for links that aren't images (e.g. a web page or a private Drive file). The listing form previews each link and warns when it doesn't open a photo.

Run the marketplace smoke test after seeding:

```bash
pnpm exec tsx scripts/m6-smoke.ts
```

## M7.1 admin tools

| Route           | Who           | What                                                                                                   |
| --------------- | ------------- | ------------------------------------------------------------------------------------------------------ |
| `/admin`        | Administrator | Hub linking every admin tool and the existing window/curfew settings screens                           |
| `/admin/roles`  | Administrator | Search people, assign/revoke staff roles with their block/mess/zone scope, disable or re-enable accounts |
| `/admin/audit`  | Administrator | Paginated audit log (newest first) filterable by person, record type, action and date; JSON details     |
| `/admin/years`  | Administrator | Create the next academic year and switch the active year                                                |

Roles (D-113): roles are added to existing accounts only. Scope per role: Warden/Rector → block, Mess Manager/Mess Staff → mess, Watchman → security zone (stored in `watchman_assignment`; revoking the last zone removes the role), Allocator/Accountant/Administrator → global. The Student role comes from signup and can't be revoked here. One Rector per block. An Administrator can't revoke their own Administrator role, and the last active Administrator can't be removed or disabled.

Accounts (D-114): disabling sets `user.disabled_at`, deletes the user's sessions, blocks sign-in (Better-Auth `session.create` hook) and rejects every tRPC call (`protectedProcedure` checks the flag). Re-enabling clears it. You can't disable yourself.

Academic years (D-96/D-116): labels look like `2027-28`, dates can't overlap an existing year, and new years start inactive. Activating a year archives the current one. Active allocations have no end date, so residents keep their beds across the switch. Applications, ranklist, fee assignments and the registration window start fresh, so set the new window in `/fees/manage`. Activation is refused while the current year still has live pending bed offers. The yearly re-allotment flow (carry-forward vs new room) is step M7.1b.

Every assignment, revocation, disable/enable, year creation and activation is audit-logged.

Run the admin smoke test after seeding (it briefly switches the active year and restores it):

```bash
pnpm exec tsx scripts/m7-admin-smoke.ts
```

## M7.1b year-end re-allotment

| Route                    | Who                            | What                                                                                                        |
| ------------------------ | ------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| `/apply` (group card)    | Student carried over from last year | "Keep my current room" (carry-forward group with all current roommates) or "Apply for a new room" (normal group) |
| `/allocator/reallotment` | Allocator / Administrator (Rector view-only) | Counts, retention CGPA threshold, vacate date, evaluate requests, override keep/deny, bulk vacate |

How it works (D-116 … D-121):
- A resident is **carried over** while their active allocation (`end_date IS NULL`) belongs to an earlier academic year. Switching the year (M7.1) leaves every resident carried over.
- **Carry-forward:** a carried-over resident creates a group with `carryForward: true` (`allotment_group.retain_room_id` = their room). Only current occupants of that room can join, and the leader can only request (`reallotment.requestRetention`) once **every** occupant is in the group and each has submitted this year's application.
- **Decision:** `ranklist.generate` (or "Evaluate") decides each requested group whose members are all verified. If the average CGPA is at or above the threshold (setting `allotment.retentionCgpaThreshold`, default 7.00), the group's allocations are **re-stamped to the new year** (same row, same room, history continues) and their applications become `allotted`. Below the threshold, the group becomes `retention_denied` and joins the ranklist. Members of still-undecided requests are left out of the ranklist. The Allocator can override: keep the room (from requested or denied) or deny (from requested).
- **Moving:** carried-over residents can now receive normal offers. On accept, the old allocation is ended, its bed is freed and its room history is closed, and the new room history row has reason `moved`.
- **Vacate date:** per-year setting `allotment.vacateOn.<yearId>`. On or after it, every resident still carried over is vacated in bulk (allocation ended, bed freed, profile `vacated`). It runs the first time the re-allotment console is opened after the date, or via "Vacate non-re-allotted residents now". There is no background scheduler.

Run the re-allotment smoke test after seeding. It uses a temporary year (2041-42) and empty rooms, only vacates its own students, and restores everything:

```bash
pnpm exec tsx scripts/m7-reallot-smoke.ts
```

## M7.2 email verification, password reset & language

| Route              | Who                 | What                                                                                       |
| ------------------ | ------------------- | ------------------------------------------------------------------------------------------ |
| `/login`           | Everyone            | Unverified sign-ins are sent to `/verify-email` (a new code is sent); "Forgot password?" link |
| `/verify-email`    | New student signups | Enter the 6-digit code; resend; on success the student is signed in                          |
| `/forgot-password` | Everyone            | Request a 6-digit code, then enter it with the new password on the same page                |
| `/dashboard`       | Signed-in users     | First-login language card for students; EN / मराठी / हिन्दी switcher for everyone          |

Verification (D-123): Better-Auth `emailOTP` plugin with `requireEmailVerification`. Codes are 6 digits, expire in 10 minutes, allow 5 attempts, and are stored hashed in Better-Auth's `verification` table (the `otp_code` table stays reserved for SMS OTP in v2). Signup sends a code and creates no session. Signing in while unverified sends a fresh code and returns `EMAIL_NOT_VERIFIED`. Dev transport prints `[email-otp] <type> code for <email>: <code>` to the server console (Resend later). Seeded staff (`SEED_STAFF_SIGNUP=1`) and CSV-imported residents are created verified, and migration `0007_verify_existing_users` marked every pre-existing account verified.

Password reset (D-124): `emailOtp.requestPasswordReset` then `emailOtp.resetPassword` with the same limits.

Email codes (D-135/D-136): Better Auth still handles passwords, sessions and roles. Signup verification, resend and password reset all call Supabase Auth `/auth/v1/otp` and `/auth/v1/verify` (type `email`) from `packages/auth/src/supabase-mail.ts`; after the code checks out the app sets `user.email_verified` or re-hashes the Better Auth password and drops existing sessions. The UI still collects a 6-digit code. Hosted Supabase needs custom SMTP to reach non-team addresses; without Supabase env vars the console fallback stays. Full setup and templates: `docs/EMAIL.md`. Check the setup with `pnpm email:check [address]`; `m7-auth-smoke` always uses the console transport.

Language (D-02/D-122/D-98): `user.locale` (null until chosen) is returned by `auth.me` and saved by `auth.setLocale`. The cookie `hostel_locale` mirrors it (`apps/web/src/lib/locale.ts`, `useLocale()`), so pages that render before the account loads (login, verify, reset) use it. Staff default to English and only students see the first-login card. Full string extraction across all screens landed in M7.6 (see below).

Run the auth smoke test (it captures codes from the console transport):

```bash
pnpm exec tsx scripts/m7-auth-smoke.ts
```

## M7.3 in-app notifications

| Route / UI             | Who             | What                                                                                      |
| ---------------------- | --------------- | ----------------------------------------------------------------------------------------- |
| Floating bell (bottom-right) | Signed-in users | Unread count, polled every 30 s; hidden on public pages                                 |
| `/notifications`       | Signed-in users | Paginated feed, unread filter, click to open the linked page (marks read), mark all read |

Storage: table `notification` (user, category, title, body, link, read_at). Helper `notify(db, userIds, payload)` in `packages/api/src/lib/notify.ts` dedupes recipients, skips disabled accounts (via `usersWithRoles`) and never fails the triggering action (errors are logged).

Events (D-125/D-126):
- **Students:** application verified/rejected, ranklist published, bed offer issued, carry-forward approved/denied, outpass approved/rejected, mess leave approved/rejected, mess bill issued, fee payment verified (links to the receipt) or rejected, document verified/unverified, new or edited notice in scope, reply on their maintenance request, new marketplace chat message (at most one unread per thread).
- **Staff:** outpass awaiting approval and overdue returns (Warden of the block, D-63); new complaints routed per D-77 (mess → the student's Mess Manager + Rector; others → Warden + Rector of the block) with **no author details**; staff leave awaiting approval (level 1 → Rectors, level 2 → Administrators) and the decision back to the requester; mess leave beyond the cap → Mess Manager; fee payment → Accountant; uploaded document → its verifier (fee proof → Accountant, marksheet/admission letter → Allocator, others → Rector); 3 consecutive recorded absences → Warden, once per streak (D-60).

Notices: live notices notify their audience (college = everyone; block = residents + Warden/Rector; mess = this month's subscribers + mess staff) on creation, and again on edit (D-74). Scheduled notices are announced the first time anyone's bell loads after `publish_at` (`notice.notified_at` claims them, so they're announced once). Migration 0009 marked pre-existing notices as notified.

No muting (D-127). Notifications older than 90 days are purged when the user's feed loads (D-128).

Run the notifications smoke test (it waits ~1 minute for the complaint cooldown):

```bash
pnpm exec tsx scripts/m7-notifications-smoke.ts
```

## M7.4 role dashboards

| Route / UI          | Who                      | What                                                                                              |
| ------------------- | ------------------------ | ------------------------------------------------------------------------------------------------- |
| `/dashboard`        | Signed-in users          | One tab per role on the account (D-130); students without a role still get the Student tab       |
| `/dashboard`        | Multi-role users         | All held roles appear as tabs; the last active tab is remembered in the `hostel_dashboard_tab` cookie |
| `/dashboard`        | Mess manager / staff / watchman | A large scanner button comes first on the tab (mess scanner or gate scanner, D-132)        |
| `/dashboard`        | Every tab                | A tools list links to role pages that have no widget of their own (D-129)                         |

Widgets by tab (all inside the Neubrutalism `nb-card`/`nb-stat` classes):

- **Student:** mess subscription, next meal and pending mess leaves; notices (unread + latest) and curfew time; outpass status (active, pending, last return); open maintenance requests; marketplace unread messages and active listings; fee window/amount/status. No QR code on the dashboard — the mess card lives on `/mess`.
- **Warden:** today's attendance, 3-night absence flags, outpasses pending/out/overdue, routed (non-mess) complaints, staff on leave, notices. **Rector:** the same plus all routed complaints and pending level-1 staff leave.
- **Mess Manager:** subscribers, scans today, pending leaves, people on leave today, today's menu, mess complaints. **Mess Staff:** current meal, today's scans, slots.
- **Watchman:** gate OUT/IN today, recent gate activity, students out/overdue, visitors currently inside and today's count, zone list.
- **Allocator:** ranklist status, applications to verify, pending offers (expiring soon flag), occupancy.
- **Accountant:** verification queue + oldest submission, fee proofs to verify, receipts this year + latest, fee window.
- **Admin:** college-wide counts (applications, offers, fee queue, open complaints, outpasses, staff leave, disabled accounts), occupancy, latest audit entries (D-131).

Server: `packages/api/src/routers/dashboard.ts` exposes `dashboard.student`, `warden`, `rector`, `messManager`, `messStaff`, `watchman`, `allocator`, `accountant`, `admin`. Each is guarded by `protectedProcedure` or `roleProcedure(...)` and scopes data to the caller's hostel/mess/zone/global scope (D-133). Only the active tab's procedure is called. The student and admin procedures batch their queries in groups of at most five to stay within the shared Postgres pool.

Run the dashboard smoke test (it creates and cleans up temporary complaints and checks role scoping):

```bash
pnpm exec tsx scripts/m7-dashboard-smoke.ts
```

## M7.6 i18n (EN / MR / HI)

All static UI copy now lives in `packages/i18n` (D-98/D-111). `MessageKey` is inferred from the English catalog and `mr.ts` / `hi.ts` are `Record<MessageKey, string>`, so missing translations fail typecheck.

- **Catalogs:** `packages/i18n/src/messages/modules/{shared,allocator,allotment,fees,mess,security,community,marketplace,admin,dashboard}.ts`, each exporting `{ en, mr, hi }` and spread into `messages/{en,mr,hi}.ts`. Keys are flat and namespaced (`"gate.logVisitorIn"`, `"dash.occupancyBeds"`); `{var}` placeholders are substituted by `translate()`.
- **Usage:** client components call `useLocale()` (`apps/web/src/lib/locale.ts`); server components call `getTranslator()` (`apps/web/src/lib/locale-server.ts`). Locale = `user.locale` → `hostel_locale` cookie → `en`. Staff default to English; students get the first-login language card.
- **Coverage:** every route and component, including all eight dashboard role panels (`panels.tsx` takes `t` + `locale` props), marketplace, admin tools, notifications and the shared chrome (`admin-gate`, `export-links`, `sign-out-button`).
- **Formatting:** `apps/web/src/lib/format.ts` provides `formatMoney` (`₹`, en-IN grouping in every locale) and `formatDate` / `formatDateTime` / `intlLocale` (`en-IN` / `mr-IN` / `hi-IN`, `Asia/Kolkata`). Date `<input>` values (`en-CA`) are data, not display text, and stay unchanged.
- **Not translated by design:** enum/status values shown raw (existing precedent), fee-receipt body (FR-11.2 — chrome only), API error strings, user-entered content, audit action identifiers, and the internal `"Administrator takedown"` chat close reason.
- **Font:** Noto Sans Devanagari is loaded with `next/font` and appended to the Tailwind font stack.
- **Review:** `docs/i18n-review.md` lists coverage, the catalog layout, formatting rules, the EN/MR/HI glossary and an owner checklist. Owner reviews the AI-written Marathi/Hindi.

## M7.7 polish and release check ✅ (2026-11-14)

Release verification is green: `pnpm typecheck` (6/6) and `pnpm build` pass, and all 12 smoke scripts pass in sequence after a fresh `pnpm db:seed`.

- **Route states:** the root `app/error.tsx` and `app/loading.tsx` boundaries cover server-rendered routes (notably `/dashboard`, which awaits its panel). Every client page already guards its queries with loading/unauthorized/error and empty states; the audit found no unguarded page.
- **Phone width:** `/mess/scan`, `/gate` and `/outpass` reviewed at 390px — cards stack via `md:`/`sm:` breakpoints, QR readers use `max-w-sm`, and long lists scroll inside `overflow-auto`.
- **Keyboard/contrast:** `.nb-btn`, `.nb-input`, `.nb-tab` and `.nb-link` have 4px black `:focus-visible` outlines on offset; the black/white/yellow palette meets AA for body text. `@media (prefers-reduced-motion: reduce)` disables button transitions and transforms.
- **Docs:** `README.md` has no stale "in progress" line; this file and `docs/HANDOFF.md` are updated.

### Original M7.7 checklist

- Loading/empty/error states on every page, a phone-width pass (especially `/mess/scan`, `/gate`, `/outpass`), a keyboard/contrast pass.
- `pnpm build` passes. All smoke scripts (M1–M7) pass in sequence after a fresh `pnpm db:seed`.
- Remove the "In progress" line from `README.md`, and update `docs/MODULES.md` and this file.
- Deferred to v2: Expo/native mobile apps, native push, defaulter lists, partial payments / gateway, marketplace reports, guardian notifications, overnight visitors, captcha/Turnstile, SMS OTP, rotating QR, staff attendance, CR role, automatic year rollover, signup confirmation email.

## M7.5 CSV exports

| Route / UI                          | Who                                  | What                                                                     |
| ----------------------------------- | ------------------------------------ | ------------------------------------------------------------------------ |
| `/api/exports?type=general&dataset=occupancy\|attendance\|movements` | Rector / Administrator | General reports scoped to the caller's blocks (Admin sees every block)    |
| `/api/exports?type=mess&dataset=scans\|subscriptions\|bills&month=YYYY-MM&messId=…` | Mess Manager / Administrator | Mess reports for the caller's mess (Admin can pick a mess), one month    |
| `/api/exports?type=fees&dataset=payments\|receipts` | Accountant / Administrator | Fee verification queue and issued receipts                                |
| `/security`                         | Rector / Administrator               | Download buttons for the general reports                                 |
| `/mess/manage`                      | Mess Manager / Administrator         | Download buttons for the selected month and mess                         |
| `/fees/manage`                      | Accountant / Rector / Administrator  | Download buttons for payments and receipts                               |
| `/admin`                            | Administrator                        | Download cards for the three general reports                             |

Rules (D-97/D-134): every export is a tRPC query in the `exports` router, so RBAC and scope are enforced server-side. Rector/Administrator general exports cover **occupancy** (every bed with its current resident), **attendance** (nightly records) and **in/out history** (gate scans with outpass destination/status); `from`/`to` dates optionally narrow attendance and movements. Mess exports are month-scoped and cover **scans**, **subscriptions** and **bills**. Fee exports cover **payments** (queue and history) and **receipts**. CSVs are served by `/api/exports` as `text/csv` attachments with a UTF-8 BOM, CRLF line endings, quoted cells and a formula-injection guard (leading `= + - @` are prefixed with `'`). A caller can request only their own hostel/mess; another scope returns `FORBIDDEN`.

Run the exports smoke test after seeding (it creates and cleans up one temporary student with data in two messes):

```bash
pnpm exec tsx scripts/m7-exports-smoke.ts
```
