# Hostel Management System

Web + mobile system for the college hostel: allotment, mess, fees, security registers, notices, complaints, and a student marketplace.

- **Spec:** `SRS.md` / `SRS.pdf` (v1.0)
- **Detailed design & decision log:** `docs/DESIGN.md` (authoritative)
- **Stack:** Turborepo · pnpm · Next.js 15 · tRPC v11 · Drizzle/Postgres · Better-Auth · Tailwind + Neubrutalism design system

## Repository layout

```
apps/web            Next.js app (all roles, responsive; mess scanner is phone-web per D-100)
packages/db         Drizzle schema, migrations, client
packages/auth       Better-Auth configuration
packages/api        tRPC routers, Zod schemas, RBAC procedures
packages/ui         UI primitives styled with the Neubrutalism system
packages/i18n       EN / MR / HI message catalogs
packages/config     Shared TypeScript config
scripts/seed.ts     Seeds structure, settings, messes, and demo staff accounts
scripts/seed-test-residents.ts Imports temporary test residents into free beds
scripts/m1-import-smoke.ts Resident-import smoke test (validation, duplicate, occupied bed)
scripts/m2-smoke.ts Mess smoke test (creates and removes a temporary student)
scripts/m3-smoke.ts Fees/documents smoke test (creates and removes a temporary student)
scripts/m4-smoke.ts Security smoke test (attendance, outpass scans, visitors, staff leave, delegation)
scripts/m5-smoke.ts Notices/complaints/feedback smoke test (scopes, reads, tracking, feedback, curfew notice)
docs/DESIGN.md      Decision log (D-01 … D-112) and module designs
docs/HANDOFF.md     Status, pending work, working rules and M7 plan (read first)
```

## Setup

```bash
corepack enable pnpm        # if pnpm is not already active
pnpm install

cp .env.example .env
cp .env.example apps/web/.env.local
# fill DATABASE_URL (transaction pooler, 6543), DIRECT_URL (session pooler, 5432)
# and BETTER_AUTH_SECRET

pnpm db:generate            # generate SQL migrations from the schema
pnpm db:migrate             # apply migrations to the database
pnpm db:seed                # seed hostels, rooms, messes, zones, staff accounts
pnpm db:seed-residents      # optional: import temporary test residents

pnpm dev                    # http://localhost:3000
pnpm typecheck
pnpm build
```

Seeded staff accounts (password `ChangeMe123!`):

| Email                     | Role                  |
| ------------------------- | --------------------- |
| admin@vjti.ac.in          | Administrator         |
| rector.a@vjti.ac.in       | Rector (Block A)      |
| warden.a@vjti.ac.in       | Warden (Block A)      |
| allocator@vjti.ac.in      | Allocator             |
| mess1@vjti.ac.in          | Mess Manager (Mess-1) |
| mess2@vjti.ac.in          | Mess Manager (Mess-2) |
| mess3@vjti.ac.in          | Mess Manager (Mess-3) |
| messstaff1@vjti.ac.in     | Mess Staff (Mess-1)   |
| messstaff2@vjti.ac.in     | Mess Staff (Mess-2)   |
| messstaff3@vjti.ac.in     | Mess Staff (Mess-3)   |
| accounts@vjti.ac.in       | Accountant            |
| watchman.girls@vjti.ac.in | Watchman (Girls zone) |
| watchman.pg@vjti.ac.in    | Watchman (PG zone)    |
| watchman.c@vjti.ac.in     | Watchman (Block C)    |
| watchman.d@vjti.ac.in     | Watchman (Block D)    |

## Milestones

M0 foundation ✅ → M1 allotment ✅ → M2 mess ✅ → M3 fees ✅ → M4 security ✅ → M5 notices/complaints/feedback ✅ → M6 marketplace ✅ → M7 admin/auth/notifications/dashboards/exports/i18n/polish (next — see `docs/HANDOFF.md`).

No student profiles are seeded by default. Run `pnpm db:seed-residents` when you need temporary residents in every block. Otherwise students sign up with a college email in the format `name_<b|m|p|d><YY>@<branch>.vjti.ac.in` (e.g. `ajgandhi_b23@it.vjti.ac.in`; `b` BTech, `m` MTech, `p` PhD, `d` Diploma; branch codes such as `it`, `cs`, `exec`, `tx`, `mech`). Signup auto-assigns the Student role; then they complete their profile, apply, and get allotted through the M1 flow. Seeded staff logins are exempt from this pattern.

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

## M1 resident import (implemented)

| Route             | Who                     | What                                                            |
| ----------------- | ----------------------- | --------------------------------------------------------------- |
| `/allocator/import` | Allocator / Administrator | Paste/upload a CSV of current residents and allot beds directly |

CSV columns: `name,email,rollNumber,branch,admissionYear,studyYear,isDsy,gender,hostelCode,roomNumber,bedLabel,phone,password,startDate`. Required: name, email, roll number, branch, admission year, study year, gender and hostel code. Leave room/bed blank to auto-pick the first free bed in that block.

Import rules: existing accounts are matched by email; new accounts are created with the temporary password in the form (default `ChangeMe123!`) and get the Student role. Block gender must match the resident, occupied beds are rejected, each row reports allocated/skipped/error, and successful rows create an allocation, room history entry and audit log entry. Resident application status becomes `allotted` if an application exists for the active year.

For quick local testing, `pnpm db:seed-residents` removes and re-imports five residents across A, E, C, D and PG with password `ChangeMe123!`.

Run the resident-import smoke test after seeding:

```bash
pnpm exec tsx scripts/m1-import-smoke.ts
```

## M2 mess (implemented)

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

## M3 fees & documents (implemented)

| Route                 | Who                                   | What                                                                                                                       |
| --------------------- | ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `/fees`               | Student                               | Assigned fee, fee window, SB Collect proof submission, payment status/history, receipt link                                |
| `/fees/receipts/[id]` | Student / Accountant / Rector / Admin | Printable receipt with hostel-year sequence number                                                                         |
| `/fees/manage`        | Accountant / Rector / Admin           | Fee structures, assignment generation, payment verification + receipt issue, document verification queue, admin fee window |
| `/documents`          | Student                               | Upload fee proofs and personal documents, track verification                                                               |

Fee flow: Rector configures fee structures per hostel/year/reservation category (sample OPEN structures are seeded) → Accountant generates assignments for actively allocated students → student pays through SB Collect and submits payer name, amount, date and proof URL during the fee window → Accountant verifies → system issues a receipt numbered sequentially per hostel/year (e.g. `C-2026-0001`) → student can print/save the receipt.

Rules: the submitted amount must match the assignment exactly; only one payment can await verification at a time; rejected payments can be resubmitted; fee proofs route to the Accountant, other personal documents to the Rector, and the Administrator can verify either. Fee documents/URLs are still external links in v1 (no file storage service). Defaulter lists are deferred to v2 per D-55.

Run the fees smoke test after seeding:

```bash
pnpm exec tsx scripts/m3-smoke.ts
```

## M4 security registers (implemented)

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

## M5 notices, complaints & feedback (implemented)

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

## M6 student marketplace (implemented)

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

Run the marketplace smoke test after seeding:

```bash
pnpm exec tsx scripts/m6-smoke.ts
```
