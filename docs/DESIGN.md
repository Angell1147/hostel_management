# Hostel Management System — Detailed Design & Decision Log

**Status:** Approved design (functionality frozen; UI/CSS specs to follow)
**Source spec:** `SRS.md` v1.0 (kept as the submitted artifact)
**Authority:** This document is authoritative for implementation wherever it diverges from the SRS.
**Scope:** College hostel — 5 blocks (A, E, C, D, PG), 3 messes, ~410–440 rooms, ~1,050–1,450 residents.

---

## 1. SRS Deviations (approved)

| #   | SRS v1.0 said                                                                 | Design now says                                                                                                                                                                          |
| --- | ----------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Mess billing is **day-based**: `chargeable_days = days − min(leaves, 5)` (D7) | **Meal-based skip caps**: breakfast ≤ 10 skips/month, lunch+dinner combined ≤ 5 skips/month; single daily rate split 20/40/40 (editable). Missed scan = 1 skip. Refund only within caps. |
| 2   | Mess card = **printed physical card + QR**, reissue on loss                   | **Phone-only QR**; no printing, no reissue/lost-card flow. New QR codes.                                                                                                                 |
| 3   | 4 meals (breakfast, lunch, snacks, dinner)                                    | **3 meals** — snacks removed.                                                                                                                                                            |
| 4   | Marketplace own-hostel only; Rector moderates                                 | **Same-gender, all hostels** (block name shown); **student-only**, no Rector/Warden module; **Administrator-only takedown**.                                                             |
| 5   | Defaulter lists (FR-5.3)                                                      | **Deferred to v2**.                                                                                                                                                                      |
| 6   | Fees: paid/unpaid/**partial**; accountant records                             | **No partial payments**; student pays via **SB Collect** (external) and uploads receipt; **Accountant verifies**. No gateway in-app.                                                     |
| 7   | Allotment: warden offers a bed, CET/CGPA ranking                              | **Group-based** (1–4), ranked **hostel preferences**, ranklist published, offers expire in **3 days**, **retention** above CGPA threshold, **no mid-year swaps**.                        |
| 8   | Two security registers                                                        | Adds **security zones**: PG, C, D, and **Girls (A+E) share one watchman + one in/out register + one visitor register**.                                                                  |
| 9   | DSY students                                                                  | Ranked as **freshers by diploma percentage** (CET only for regular freshers).                                                                                                            |
| 10  | Complaints: replies visible via code **and public board**                     | **Private replies only** (via tracking code); **one staff list** of all complaints; routing only decides notifications.                                                                  |
| 11  | Notices immutable-ish                                                         | **Editable with audit trail**, **soft-delete/archive**; edits to pushed notices re-notify; curfew changes prompt a notice.                                                               |
| 12  | Rector is top role                                                            | **Rector and Administrator are separate entities** (may merge later); new roles: **Allocator**, **Mess Staff**, **Watchman**.                                                            |
| 13  | Auth: email+password                                                          | Same now; **OTP tables designed now** (email OTP first, SMS later).                                                                                                                      |
| 14  | Attendance: Warden/CR                                                         | **Warden only** (no student reps/CRs); 3+ consecutive absences flag.                                                                                                                     |
| 15  | Marketplace categories                                                        | furniture / electronics-appliances / books / **Other**.                                                                                                                                  |

---

## 2. Roles

| Role              | Scope                       | Notes                                                                              |
| ----------------- | --------------------------- | ---------------------------------------------------------------------------------- |
| **Student**       | Self                        | Applicants restricted until residency (mess-only students exist)                   |
| **Allocator**     | Per hostel / global         | Separate role; verifies CGPA/marksheets, runs ranklist & offers                    |
| **Warden**        | One block                   | Attendance, outpass approval, complaints, notices, staff leave (level 1)           |
| **Rector**        | One hostel (one per hostel) | Super admin for hostel; fee structures; staff leave (level 2)                      |
| **Mess Manager**  | One mess                    | Menu, rates/split, subscriptions, billing, mess complaints                         |
| **Mess Staff**    | One mess                    | Scanner/counter operations                                                         |
| **Accountant**    | Per hostel (assignable)     | Fee verification, receipts, fee documents                                          |
| **Watchman**      | One zone                    | Gate scans, visitor log                                                            |
| **Administrator** | Global                      | Settings, roles, academic year, audit, marketplace takedown, staff leave (level 3) |

A person may hold multiple roles. Role assignment changes are audit-logged.

---

## 3. Decision Log (D-01 … D-138)

### Identity, accounts, roles

| #     | Decision                                                                                                                               |
| ----- | -------------------------------------------------------------------------------------------------------------------------------------- |
| D-01  | Self-registration + Rector/Allocator verification + optional CSV bulk import                                                           |
| D-02  | College email login; UI language chosen at first login                                                                                 |
| D-03  | Applicants are restricted until residency (only public/registration flows)                                                             |
| D-04  | Auto-disable after graduation; ~60-day read-only download window                                                                       |
| D-05  | Mess-only students exist; mess entitlement is independent of residency                                                                 |
| D-06  | OTP tables designed now (email now, SMS later)                                                                                         |
| D-07  | College email pattern `{initials}{surname}_{b                                                                                          | m   | p   | d}{YY}@{branch}.vjti.ac.in` |
| D-08  | **Allocator** is a separate role                                                                                                       |
| D-09  | Girls fixed to Mess-1; boys choose Mess-2 or Mess-3                                                                                    |
| D-11  | Graduation year self-entered; CSV import open                                                                                          |
| D-12  | Email OTP                                                                                                                              |
| D-18  | One Rector per hostel                                                                                                                  |
| D-19  | CGPA self-entry + marksheet upload; Allocator verifies                                                                                 |
| D-20  | CET percentile self-entered; reservation quotas ignored                                                                                |
| D-21  | Gender self-selected, derived from roll, cross-checked                                                                                 |
| D-22  | Roll validated with gender; DSY derived from roll                                                                                      |
| D-23  | Roommates see name/branch/year only                                                                                                    |
| D-24  | Admission letter required; photo optional                                                                                              |
| D-25  | CSV import handles structure **and** accounts (invite emails)                                                                          |
| D-46  | Rector and Administrator are separate entities for now                                                                                 |
| D-53  | Reservation categories: Open, OBC, SC/ST, EWS, TFWS, JK, Gulf, NRI, OCI, PwD, Orphan                                                   |
| D-100 | Staff mobile deferred: Warden/Mess Staff use responsive **web** in v1                                                                  |
| D-101 | **No staff attendance tracking**. Staff apply for leave with **hierarchical approval**: Watchman/Mess Manager → Rector → Administrator |
| D-104 | tRPC **embedded in Next.js** at `/api/trpc` (serves web + future Expo)                                                                 |

### Hostel structure & allotment

| #    | Decision                                                                                                |
| ---- | ------------------------------------------------------------------------------------------------------- |
| D-13 | Hostel = block (no separate Block level)                                                                |
| D-14 | Capacities editable                                                                                     |
| D-15 | Room numbering = floor × 100 + index                                                                    |
| D-16 | Structure via manual UI **and** CSV import                                                              |
| D-17 | No bed-condition tracking; maintenance requests route to Rector                                         |
| D-26 | Allotment can be group-based or individual; groups may retain old roommates, otherwise form a new group |
| D-27 | Room retention allowed if group avg CGPA is above the configured threshold                              |
| D-28 | Ranked hostel preferences; ranklist released; allot by preference, then rooms                           |
| D-29 | Quotas deferred                                                                                         |
| D-30 | DSY ranked as freshers by **diploma percentage**; regular freshers by **CET percentile**                |
| D-31 | Offer expiry **3 days** (configurable)                                                                  |
| D-32 | Full transparency on rank/waitlist                                                                      |
| D-33 | No mid-year room swaps; year-end swaps via the same ranklist process                                    |

### Mess

| #    | Decision                                                                                                           |
| ---- | ------------------------------------------------------------------------------------------------------------------ |
| D-34 | Phone-only QR; no printing/replacement/lost-card process                                                           |
| D-36 | **Mess Staff** role created                                                                                        |
| D-37 | Duplicate scan shows a warning; staff may override (audit-logged); override does **not** count a second meal       |
| D-38 | Meal slot windows configurable per mess                                                                            |
| D-39 | Offline scan queue + sync; idempotent scan IDs                                                                     |
| D-40 | Manual leave auto-approved until caps; beyond cap = alert "no cost return" + record                                |
| D-42 | Billing per calendar month; mess-only students pay the same flat rate                                              |
| D-43 | Different menus per mess                                                                                           |
| D-44 | Monthly subscription window; rates set by Mess Manager                                                             |
| D-45 | Mess card shows name, photo, phone, QR — no room number                                                            |
| D-57 | Meal-based billing introduced (supersedes D-07/D-41)                                                               |
| D-65 | Outpass days count as meal skips                                                                                   |
| D-68 | Lunch = dinner = one identical meal unit; caps breakfast ≤ 10, lunch+dinner ≤ 5 per month; split 20/40/40 editable |

### Fees & documents

| #    | Decision                                                                                      |
| ---- | --------------------------------------------------------------------------------------------- |
| D-47 | Fees per student, per hostel; PG > C/D; amount depends on hostel + reservation category       |
| D-48 | Students pay via **SB Collect** (external); submit name, amount, receipt; Accountant verifies |
| D-49 | Generic system receipt; no gateway, no special template                                       |
| D-51 | Global yearly registration + fee window; special cases handled manually by Accounts (offer-allotted students: see D-138) |
| D-52 | Documents vault: store & verify; fee docs → Accountant, others → Rector; no partial payments  |
| D-54 | Global window per year; no new admissions outside it                                          |
| D-55 | **Defaulters deferred to v2** (supersedes D-50)                                               |
| D-56 | Receipt numbering sequential per hostel per year                                              |

### Security

| #     | Decision                                                                                                                                   |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| D-58  | Nightly attendance by **Warden only**                                                                                                      |
| D-59  | Curfew configurable (default weekdays 22:00, weekends 23:00; festival overrides); changes pre-notified                                     |
| D-60  | **3+ consecutive absences** auto-flag to Warden                                                                                            |
| D-61  | Approved outpass auto-marks **on-out** in attendance and is retained                                                                       |
| D-62  | Outpass: no duration cap; always approved. Fields: leave date+time, expected return date+time, destination/place, reason, guardian details |
| D-63  | Overdue return notifies **Warden only**                                                                                                    |
| D-64  | Warden can delegate outpass approval                                                                                                       |
| D-66  | Visitor ID proof mandatory; overnight stays out of scope; logs visible to Watchman, Warden, Rector                                         |
| D-67  | Zones: PG (1 watchman), C (1), D (1), **Girls A+E (shared watchman + shared in/out and visitor registers)**                                |
| D-69  | Delegation: delegator picks **any staff member** (temporary delegation window)                                                             |
| D-102 | "Today's in-time" = last gate-return time from outpass scans + curfew status                                                               |

### Notices

| #    | Decision                                                                          |
| ---- | --------------------------------------------------------------------------------- |
| D-70 | Authors: Administrator (college), Rector/Warden (block), Mess Manager (mess)      |
| D-71 | Plain text + attachments; scheduling and auto-expiry both supported               |
| D-72 | Scope-level audience only (no fine targeting)                                     |
| D-73 | Passive read receipts                                                             |
| D-74 | Editable with audit trail; soft-delete/archive; edits to pushed notices re-notify |
| D-75 | Curfew change → confirmation prompt to also send a notice                         |
| D-76 | Attachments: 3 files × 5 MB                                                       |

### Feedback & anonymous complaints

| #     | Decision                                                                                                                                                                                                                                               |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| D-77  | Routing: mess → Mess Manager + Rector; everything else → Warden + Rector                                                                                                                                                                               |
| D-78  | Replies private, visible only via tracking code; anonymity preserved                                                                                                                                                                                   |
| D-79  | Tracking codes stored device-locally; app polls status/replies                                                                                                                                                                                         |
| D-80  | Maintenance requests are **identified** (room auto-attached); UI warns "not anonymous"                                                                                                                                                                 |
| D-81  | Feedback: rating + comment on mess food (per meal/day) and hostel services; one rating per meal per student per day                                                                                                                                    |
| D-82  | Complaint attachments allowed (3 × 5 MB)                                                                                                                                                                                                               |
| D-83  | Per-device rate limiting; captcha deferred                                                                                                                                                                                                             |
| D-84  | Staff see **one list of all complaints**; routing only controls notifications; identity never stored                                                                                                                                                   |
| D-107 | Abuse-prevention package: login required, per-account limits (3/day, 10/week, 60 s cooldown), per-device backup limit, duplicate nudge, min-length bar, silent submit-block for spam accounts, "spam" triage status, no IP storage, Turnstile deferred |

### Marketplace

| #     | Decision                                                                                                                              |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------- |
| D-85  | Listing: product name + category (furniture / electronics-appliances / books / Other) + description + photos + price. No item catalog |
| D-86  | Same-gender visibility (listings + chats)                                                                                             |
| D-87  | Visible across all hostels of the same gender; seller's block name shown                                                              |
| D-88  | Student-only; no Rector/Warden module (supersedes D-10)                                                                               |
| D-89  | Free-form price; ₹0 allowed; no "negotiable" tag                                                                                      |
| D-90  | Auto-expire 30 days → prompt "still available? renew / remove"                                                                        |
| D-91  | Search/filter: category + price + hostel; push for chat                                                                               |
| D-103 | **Administrator-only** listing takedown                                                                                               |

### Dashboards, settings, platform

| #     | Decision                                                                                                                                                                                                                                                         |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D-92  | Dashboard widgets per role (see §10)                                                                                                                                                                                                                             |
| D-93  | Single Next.js app with role-based routes                                                                                                                                                                                                                        |
| D-94  | Settings ownership matrix (see §11)                                                                                                                                                                                                                              |
| D-95  | Audit-log all staff actions; hierarchy Watchman/Mess Manager → Rector → Administrator                                                                                                                                                                            |
| D-96  | Manual archive + new-year creation; no auto-rollover; re-allotted students carry forward data (no re-submission)                                                                                                                                                 |
| D-97  | CSV exports: Rector/Administrator (general), Mess Manager (mess), Accountant (fees)                                                                                                                                                                              |
| D-98  | i18n EN/MR/HI everywhere; staff default EN                                                                                                                                                                                                                       |
| D-99  | UI/CSS specs delivered after functionality; build with default shadcn styling                                                                                                                                                                                    |
| D-105 | SRS stays v1.0; deviations live in this document                                                                                                                                                                                                                 |
| D-106 | Marketplace "Other" category included                                                                                                                                                                                                                            |
| D-108 | Neubrutalism design system applied app-wide from M0: tokens + component classes centralised in `apps/web/src/app/globals.css`, mapped into `tailwind.config.ts` and the `packages/ui` primitives; WCAG AA text/fill pairs, visible focus, reduced-motion support |
| D-109 | **Expo / native mobile apps deferred to v2**; v1 is responsive web only (supersedes the "student mobile build" part of M7)                                                                                                                                       |
| D-110 | M7 scope: admin tools (role assignment, audit-log viewer, academic-year management), email OTP verification + password reset + first-login language choice, **in-app notification bell** (no native push), role dashboards, CSV exports, i18n, polish        |
| D-111 | Marathi/Hindi catalogs are AI-translated and reviewed by the owner                                                                                                                                                                                               |
| D-112 | Process: ambiguous product decisions are asked to the owner first, then logged here; git commit after each verified milestone/sub-step. Handoff/status lives in `docs/HANDOFF.md`                                                                               |
| D-113 | Admin assigns/revokes **staff roles on existing accounts only**; no staff account creation in the UI. Scopes follow the code: Warden/Rector → hostel, Mess Manager/Staff → mess, Watchman → zone, Allocator/Accountant/Administrator → global. Student role is signup-managed (not revocable). One Rector per hostel enforced (D-18). Can't revoke own Administrator role or remove the last active Administrator |
| D-114 | Admin can **disable / re-enable accounts**: blocks sign-in, ends all sessions, and rejects every API call. Admin password reset is not in the UI (OTP reset arrives in M7.2) |
| D-115 | Graduation auto-disable + read-only window (D-04) **deferred to v2** |
| D-116 | Year switch: data **carries forward**; active allocations persist across the switch and the old year becomes a read-only archive. Every year a **new CGPA-based ranklist** is made; residents **apply for carry-forward (same room) or a new room**, approved by ranklist + group average CGPA; the Allocator can re-allot the same room (data retained), move a resident to another block, or remove them. Activation is blocked while the old year still has live pending offers. Re-allotment flow = step M7.1b |
| D-117 | Carry-forward (keep current room) is requested by the **whole current room group together**; retention is judged on the group's average CGPA (D-26/D-27) |
| D-118 | Carry-forward approval is **automatic when group avg CGPA ≥ a configurable threshold**: the group keeps its room without going through the ranklist. Below the threshold, the group joins the normal ranklist for a new room. The Allocator can override |
| D-119 | Residents not re-allotted for the new year (didn't apply, rejected, graduated) are **vacated in bulk on a vacate date the Allocator sets** |
| D-120 | A current resident moving to another room/block gets a **normal 3-day offer → accept**; on accept the old bed is released and room history records the move |
| D-121 | Retention CGPA threshold defaults to **7.00** (setting `allotment.retentionCgpaThreshold`, editable by Allocator/Administrator). Default confirmed by the owner (2026-11-07). Bulk vacate runs lazily when the re-allotment console is opened on/after the vacate date, or manually; there is no background scheduler |
| D-122 | UI language (EN/MR/HI) is saved **on the user account** and mirrored in a cookie so pages render in the right language immediately |
| D-123 | **Email verification by 6-digit OTP is required for new signups**; unverified accounts can't sign in. Seeded and CSV-imported accounts count as verified. Dev transport prints codes to the server console |
| D-124 | Forgot password = **6-digit code by email** entered with the new password on the same page; code expires in 10 minutes, max 5 attempts |
| D-125 | In-app notifications (bell, no native push) for **students**: application verified/rejected, ranklist published, bed offer issued, carry-forward kept/denied; outpass approved/rejected; mess leave approved/rejected; mess bill issued; fee payment verified/rejected; document verified/rejected; new notice in scope (re-notify on edit, D-74); staff reply on their maintenance request; new marketplace chat message |
| D-126 | Notifications for **staff**: new outpass to approve and overdue returns (Warden, D-63); new complaints routed per D-77 (mess → Mess Manager + Rector, others → Warden + Rector) with no author information ever; approvals queue (staff leave awaiting my level, mess leave → Mess Manager, fee payment → Accountant, document → its verifier); 3+ consecutive absences → Warden (D-60) |
| D-127 | No per-category muting in v1; users can mark one or all as read |
| D-128 | Notifications are kept **90 days**; older ones are purged lazily when the bell loads (no background job) |
| D-129 | The role dashboard keeps a **tools list per tab** for pages that have no widget of their own (e.g. structure manager, resident import, marketplace takedown) |
| D-130 | **One tab per role the user holds**; a multi-role user gets several tabs, and the last active tab is remembered in the `hostel_dashboard_tab` cookie |
| D-131 | The **Admin tab shows a college-wide summary** (applications to verify, pending offers, fee queue, open complaints, outpasses, pending staff leave, disabled accounts, occupancy, recent audit entries) |
| D-132 | The **scanner button appears first** on the Mess Manager, Mess Staff and Watchman tabs (mess scanner / gate scanner) |
| D-133 | Only the **active tab's data is loaded** on `/dashboard`, and every dashboard procedure is **role-scoped server-side** (a user can only read the summaries for roles they hold) |
| D-140 | **Roll number optional for FY (2026-12-09):** new first-year students may not have a roll number when they apply, so `student_profile.roll_number` is nullable (migration 0011; it stays unique, and Postgres allows many NULLs). `students.saveProfile` accepts a blank roll number only when `studyYear` is 1 (FY); SY/TY/LY still need 9 digits. A student whose profile is locked at allocation can add a missing roll number once through `students.addRollNumber` (audited as `profile.roll_number`); changing a saved one still goes to the Rector. Screens show "No roll no. yet" (`rollLabel` in `apps/web/src/lib/labels.ts`), staff notifications use the name instead (`studentLabel` in `lib/helpers.ts`), and ranklist ties put students without a roll number last. Such a student can't be added to someone else's room group (groups add by roll number) but can lead a group. The CSV resident import still requires a roll number |
| D-139 | **Profile form option lists (2026-12-09):** Branch is a dropdown of Computer Science, Information Technology, EXTC, Electrical, Electronics, Production, Mechanical, Civil, Textile. "Study year" is now **Current academic year** with FY/SY/TY/LY, still stored as `study_year` 1-4 (so year 1 keeps using CET). Hostel preferences are limited to **C, D, PG for boys and A, E for girls**. The lists live in `packages/db/src/constants.ts` (`@hostel/db/constants`) and `students.saveProfile`, `hostelOptions` and `setPreferences` enforce them. Older profiles with another branch or year 5-6 still display, but must pick from the list before saving again. The CSV resident import is unchanged |
| D-138 | **Fee deadline = offer window (2026-12-09), amends D-51:** a student allotted through a bed offer must submit fee proof **inside that offer's window** (offer issued → `expiresAt`, set by `offer_expiry_hours`) and only **after accepting** it. Accepting allots the bed and creates the student's fee assignment at once (no wait for "Generate assignments"). The deadline applies to the **student's submission**; the Accountant can verify later. Residents with no offer this year (carried over or imported) keep the yearly fee window. Not paying does **not** yet release the bed; that, and the next allotment round, are deferred by the owner. `/offers` shows the order as "1. Bed allotted → 2. Fee payment confirmation" |
| D-137 | **Code length (2026-11-15):** the verify and reset forms accept 6–10 digit codes (Supabase's OTP length range) instead of exactly 6, and the copy says "code" rather than "6-digit code". A longer Supabase code pasted into a 6-character field was silently cut short and rejected. The Better Auth console fallback still issues 6 digits |
| D-136 | **Email delivery fix (2026-11-14), amends D-135:** password-reset codes are sent through Supabase `/auth/v1/otp` (`create_user`) and checked with `/auth/v1/verify` type `email`, same as verification. `/recover` silently sent nothing to addresses without a Supabase shadow user (all seeded staff, imported residents and pre-D-135 accounts). Reset codes are sent only to existing, non-disabled app accounts so Supabase can't be used to mail arbitrary addresses. The Confirm signup and Magic Link templates both carry `{{ .Token }}` with neutral wording; Reset Password is unused. `pnpm email:check` verifies the setup. See `docs/EMAIL.md` |
| D-135 | **Email delivery (2026-11-14):** Better Auth remains the identity provider; **Supabase Auth is the mail transport only**. Signup verification, resend and password reset use Supabase `/auth/v1/otp`, `/recover` and `/auth/v1/verify` with a **6-digit code** (`{{ .Token }}` templates), then Better Auth's own `user.email_verified` / `account.password` are updated. Hosted Supabase requires **custom SMTP** for outside recipients; without Supabase env vars the old console transport remains as a local-dev fallback. Supabase shadow auth users never sign in. See `docs/EMAIL.md` |
| D-134 | **CSV columns (M7.5):** General (Rector/Administrator, scoped to own blocks) — occupancy (hostel, room, bed, status, roll, student, branch, admission year), attendance (date, hostel, room, roll, student, status, note), in/out history (scan time, direction, hostel, roll, student, destination, expected return, outpass status). Mess (Mess Manager/Administrator, per month) — scans, subscriptions, bills. Fees (Accountant/Administrator) — payments and receipts. All exports are UTF-8 with BOM and neutralise spreadsheet formulas |

**Superseded decisions:** SRS D7 (day-based mess billing) → D-57/D-68 · D-10 (Rector moderates marketplace) → D-88/D-103 · D-35 (four meals) → D-68 (three meals) · D-41 (day-presence billing) → D-57/D-68 · D-50 (defaulter list) → D-55 (v2) · D-99 (styling only after functionality) → D-108.

---

## 4. Identity & Auth

- Better-Auth, email + password; sessions (cookies web, bearer tokens mobile).
- College email validation against `{initials}{surname}_{b|m|p|d}{YY}@{branch}.vjti.ac.in` pattern (`b` BTech, `m` MTech, `p` PhD, `d` Diploma; branch codes such as `it`, `cs`, `exec`, `tx`, `mech`); roll validation encodes branch, gender, DSY.
- Valid self-signup is automatically assigned the **Student** role.
- Email verification + password reset via OTP (email transport = console in dev, Resend later). OTP table exists from day one; SMS later.
- First login: choose language (EN/MR/HI).
- Post-graduation: account auto-disabled with a read-only download window (~60 days).
- RBAC enforced server-side on every route; scope checks by hostel/zone/mess.

## 5. Hostel Structure & Allotment

- Hierarchy: Hostel → Floor → Room → Bed. Room number = `floor × 100 + index`. Capacities editable (A 3–4, E 3, C/D 3–4, PG 2–3).
- Structure managed via UI and CSV import; accounts via CSV import with invite emails.
- **Registration (global, yearly):** profile + guardian + documents (admission letter required, photo optional) + CGPA/marksheet (or diploma % for DSY, CET for regular freshers).
- **Verification:** Allocator verifies CGPA/marksheet.
- **Groups:** 1–4 members (≤ room capacity); retain old roommates or form a new group. Priority = group avg CGPA (seniors) / CET percentile (freshers) / diploma % (DSY).
- **Preferences:** ranked hostel preferences. Ranklist published (transparency).
- **Offers:** warden/allotter issues bed offer; expiry 72 h (configurable); expired → next in rank.
- **Retention:** group above CGPA threshold keeps its room.
- **No mid-year swaps**; year-end swaps reuse the ranklist process.
- Roommate visibility: name, branch, year only.
- Vacate: mark vacated → bed free → history retained.

## 6. Mess

- Messes: Mess-1 (A+E), Mess-2 (C+D), Mess-3 (PG). Girls fixed Mess-1; boys choose Mess-2/3.
- **3 meals**, separate scan per meal; slot windows configurable per mess.
- **Phone QR**: staff scans student's phone QR; first scan of slot = green tick; duplicate = warning (override allowed, audit-logged, not counted); outside window = rejected.
- **Offline**: local queue, sync on reconnect, idempotent `scanId`.
- **Subscriptions**: monthly window; mess-only students billed the same flat rate.
- **Leaves/skips**: missed scan = 1 skip; manual leave auto-approved within caps (alert beyond, "no cost return"); outpass days count as skips.
- **Monthly bill:**
  ```
  daily_rate D, split: breakfast 20%, lunch 40%, dinner 40% (editable)
  refund  = min(breakfast_skips, 10) × 0.20D
          + min(lunch_skips + dinner_skips, 5) × 0.40D
  payable = days_in_month × D − refund     (floor 0; no refund beyond caps)
  ```
- Menus weekly/monthly per mess, veg/non-veg tags, past menus browsable; Mess Manager edits.
- Bills per calendar month; student-visible; receipt downloadable.

## 7. Fees & Documents

- **Global yearly window** for hostel registration + fee payment; no admissions outside (special cases by Accounts).
- Fee structure per academic year, per hostel, per reservation category; editable by Rector/Administrator.
- Student pays via **SB Collect**, then submits **name, amount, receipt upload**; Accountant verifies → paid.
- Generic receipt generated on verification; sequential numbering per hostel/year.
- **No partial payments; no defaulter module in v1.**
- Documents vault: store + verify. Fee documents → Accountant; others → Rector.

## 8. Security Registers

- **Zones:** PG · Block C · Block D · Girls (A+E). One watchman per zone; Girls share one in/out and one visitor register. Attendance stays per block/floor.
- **Nightly attendance:** Warden marks `present / absent / on-out`; approved outpass auto-marks on-out; 3+ consecutive absences → flag.
- **Curfew:** configurable (weekday 22:00, weekend 23:00 default); change prompts a notice.
- **Outpass:** fields leave datetime, expected return datetime, destination/place, reason, guardian details. No cap; Warden approves (may delegate to any staff). Approved → signed QR pass. Watchman scans OUT and RETURN; overdue (no RETURN past expected) → Warden. Outpass days = meal skips.
- **Visitor log:** name, phone, photo, ID-proof number (mandatory), host resident, purpose, IN/OUT. Overnight out of scope. Visible to Watchman (zone), Warden, Rector.
- **Staff leave:** no attendance tracking; staff apply leave, approved hierarchically (Watchman/Mess Manager → Rector → Administrator).

## 9. Notices, Feedback & Complaints, Marketplace

### Notices

- Scopes: college / hostel(block) / mess. Plain text + up to 3 attachments (5 MB each). Pin, publish-at, expiry. Passive read receipts. Editable (audit + "edited" marker + re-notify); soft-delete/archive. Curfew changes offer a notice.

### Feedback (identified)

- Rating (1–5) + comment on mess food (one rating per meal per student per day) and hostel services.

### Complaints (anonymous)

- Categories: mess, hygiene, discipline, maintenance, other. Routing: mess → Mess Manager + Rector; others → Warden + Rector. One staff list (filter category/status/date). Replies private via tracking code. 10-char code shown once; app stores codes locally and polls.
- **No author identity stored anywhere**, including Rector. Maintenance requests are identified (room auto-attached) with an explicit "not anonymous" warning.
- Abuse prevention per D-107 (rate limits computed from session _before_ insert; complaint row remains authorless).

### Marketplace

- Student-only. Same-gender visibility, all hostels, block name shown. Fields: product name, category (furniture / electronics-appliances / books / Other), description, up to 6 photos, price (₹0 allowed). Status available/reserved/sold. 30-day expiry with renew prompt. Category/price/hostel filters. 1:1 listing-linked chat (text + images) with push. No in-app payments. Administrator-only takedown.

## 10. Dashboards (per role)

| Role          | Widgets                                                                                                                                                           |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Student       | Mess card (opens on click, no QR on home), next meal, notices, outpass status, today's in-time, complaints, marketplace updates, mess leaves pending, fee pending |
| Warden        | Today's in-time, flagged absences (secondary), notices, complaints, attendance                                                                                    |
| Rector        | Notices, complaints, attendance, staff-on-leave                                                                                                                   |
| Mess Manager  | Menu + edit, absentee count, QR scanner (top), mess complaints                                                                                                    |
| Watchman      | Scan screen, in/out register, visitor log (zone-scoped)                                                                                                           |
| Allocator     | Ranklist, offers/expiry, occupancy                                                                                                                                |
| Accountant    | Fee verification queue, receipts, window status                                                                                                                   |
| Administrator | Everything + settings + audit log                                                                                                                                 |

## 11. Settings ownership

| Setting                            | Owner                  |
| ---------------------------------- | ---------------------- |
| Hostel structure / rooms           | Rector / Administrator |
| Curfew times, meal windows         | Rector                 |
| Mess rates + split                 | Mess Manager           |
| Fee structures, categories         | Administrator          |
| Academic year, registration window | Administrator          |
| Roles & assignments                | Administrator          |
| Audit log                          | Administrator (view)   |

## 12. Data Model Map (Drizzle)

- **Identity:** user, session, account, verification, role_assignment, otp_code, audit_log
- **System:** setting, academic_year, registration_window
- **Hostel:** hostel, floor, room, bed, zone, zone_hostel, watchman_assignment
- **Students:** student_profile, guardian, document, application, allotment_group, group_member, block_preference, ranklist_entry, allotment_offer, allocation, room_history
- **Mess:** mess, mess_menu, menu_item, meal_slot, subscription, meal_scan, leave_request, meal_skip, mess_bill
- **Fees:** reservation_category, fee_structure, fee_assignment, fee_payment, receipt
- **Security:** attendance_night, attendance_record, outpass, outpass_delegation, gate_log, visitor_log, staff_leave_request
- **Notices:** notice, notice_attachment, notice_read
- **Complaints:** complaint, complaint_reply, complaint_tracking_code, feedback
- **Marketplace:** listing, listing_image, chat_thread, chat_message

## 13. Milestones

| Milestone | Scope                                                                                                                                               |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| **M0**    | Monorepo, pnpm, git, DB schema v1, Better-Auth, tRPC+RBAC, shadcn base, seed, verification                                                          |
| **M1**    | Registration/verification, profiles, structure CRUD, applications, groups, preferences, ranklist, offers, waitlist, allocation + history, retention |
| **M2**    | Mess: menus, subscriptions, phone QR, staff scanner (Expo begins), offline queue, scans, leaves/skips, meal billing                                 |
| **M3**    | Fees: structures/categories, receipt upload/verify, receipts, documents vault, window                                                               |
| **M4**    | Security: attendance, absence flags, outpass + delegation + QR pass, gate scans, overdue, visitor log, zones, staff leave                           |
| **M5**    | Notices + read receipts + curfew prompt, feedback, anonymous complaints + tracking codes + staff list                                               |
| **M6**    | Marketplace + chat                                                                                                                                  |
| **M7**    | Admin tools, OTP/password reset, notification bell, dashboards, CSV exports, i18n, polish (mobile build → v2, D-109)                              |

## 14. Deferred / v2

- Expo / native mobile apps and native push (D-109)
- Graduation auto-disable + read-only download window (D-04 → D-115)
- Defaulter lists and reminders (v2)
- Partial payments and payment gateway
- Marketplace reports beyond Administrator takedown
- Guardian notifications on overdue outpass
- Overnight visitor stays
- Captcha/Turnstile (enable on spam evidence)
- SMS OTP
- Rotating/anti-screenshot QR
- Staff attendance tracking (replaced by staff leave flow)
- Student representatives (CR) role
- Automatic academic-year rollover
- Signup confirmation email (account-created notification; deferred for now)

## 15. Assumptions

1. One active academic year at a time.
2. Free-tier hosting (Supabase/Vercel) with daily backups; availability target 99.5%.
3. Uploads compressed server-side; type/size validated; budget ~10 GB.
4. Dev email transport = console; Resend later.
5. UI CSS specifications arrive after functionality is complete.
