# Software Requirements Specification — Hostel Management System

**Version:** 1.0
**Date:** 2026-10-21

---

## 1. Introduction

### 1.1 Purpose
Replace the current paper/WhatsApp/Google-Docs workflows of the college hostel with a single web + mobile system covering room allotment, mess management, fees, security registers, feedback/complaints, notices, and an in-app student marketplace.

### 1.2 Scope
Five hostel blocks, three messes, ~410–440 rooms, ~1,050–1,450 residents.

| Hostel | Type | Rooms | Occupancy | Mess |
|---|---|---|---|---|
| Block A | Girls | 50 | 3–4 | Mess-1 (serves A + E) |
| Block E | Girls | 77 (7 floors × 11) | 3 | Mess-1 |
| Block C | Boys | 50 | 3–4 | Mess-2 (serves C + D) |
| Block D | Boys | 50 | 3–4 | Mess-2 |
| PG | Boys | 180–210 (6 floors × 30–35) | 2–3 | Mess-3 (PG only) |

Out of scope for v1: online payment gateway (UPI/SBI Collect — future phase), WhatsApp broadcast, biometric systems, academics.

### 1.3 Glossary
| Term | Meaning |
|---|---|
| **Mess card** | Physical card (name, photo, basic info) carried to the mess. v1: card gains a printed **QR code**. Flow: pick from entry rack → scan at counter → collect plate → drop card at exit. |
| **Outpass** | Digital in/out register entry — permission to leave the hostel gate. |
| **Rector** | Per-hostel super admin. |
| **Mess day-attendance** | A calendar day counts as "present" for mess billing if the student scanned at least one meal that day. |

### 1.4 Current state (baseline being replaced)
- **Mess:** physical card rack system (pick up own card, hand to staff, drop at exit). Headcount = counting piles. No per-student data.
- **Updates:** WhatsApp groups.
- **Feedback:** Google Docs — not anonymous.
- **Fees:** handled together with college fees management.
- **Registers (handwritten):** nightly attendance register; in/out register (destination, expected return date/time, reason).

---

## 2. Actors and Roles

| Role | Scope | Key capabilities |
|---|---|---|
| **Rector (Super Admin)** | One hostel | Full control of their hostel; dashboards; moderation; cannot see anonymous complaint identity |
| **Warden** | One block | Allotment, rooms, complaints, notices, nightly roll-call, outpass approval |
| **Mess Manager** | One mess | Menu, subscriptions, leaves, scan oversight, monthly mess billing |
| **Accountant** | Per hostel (assignable) | Hostel fee recording (paid/unpaid), receipts, defaulter lists, document verification |
| **Watchman** | Gate desk (personal phone app) | Visitor log, gate IN/OUT scanning, outpass verification |
| **Student** | Self | Profile, allotment application, fees status, mess card, complaints, marketplace, notices |

- Auth v1: college email + password (OTP later). Session cookies on web, secure tokens on mobile.
- A person may hold multiple roles (e.g., warden + mess manager); role assignments are managed by the Rector.

---

## 3. Functional Requirements

### FR-1 — Authentication and Roles
- **FR-1.1** Email + password login; password reset via email.
- **FR-1.2** Server-side RBAC on every API route; data scoped by hostel / block / mess.
- **FR-1.3** Rector can assign and revoke roles; all changes audit-logged.

### FR-2 — Room and Allotment Management
- **FR-2.1** Hierarchy: Hostel → Floor → Room → Beds (one hostel-provided bed frame per bed).
- **FR-2.2** CRUD for hostels/floors/rooms/beds (Rector only); live vacancy view (color map) per floor/hostel.
- **FR-2.3** **Application flow:** student applies → ranked on waitlist → warden offers a bed → student accepts within a configured window → allotment record created; full room history retained.
- **FR-2.4** **Waitlist ranking:**
  - Freshers (admission year): ranked by **CET percentile** (entered at registration).
  - Other years: ranked by **average CGPA of the roommate group** (room treated as a group unit).
- **FR-2.5** Room swap request: both occupants request → warden approves; new ranking rules do not apply to swaps.
- **FR-2.6** Vacate process: warden marks vacated → bed becomes vacant → bed-frame condition checklist (damaged → maintenance flag).

### FR-3 — Resident Profiles
- **FR-3.1** Profile: roll number, department, year, phone, email, photo, permanent address, blood group, CET percentile (freshers).
- **FR-3.2** Guardian details: name, relation, two phone numbers, address.
- **FR-3.3** Documents: ID proof, admission letter, medical record — file upload with type/size validation.
- **FR-3.4** Status at any time: applicant / waitlisted / resident / vacated; complete room history.

### FR-4 — Mess Management
Three messes (Mess-1: A+E, Mess-2: C+D, Mess-3: PG), each with its own manager, menu, subscription rate, and billing.

- **FR-4.1 Menu:** weekly/monthly menu per mess — day × meal (breakfast, lunch, snacks, dinner) with veg/non-veg tag; publish to residents; past menus browsable.
- **FR-4.2 Subscription:** monthly meal entitlement; per-mess fee config (per-day rate, billing deadline).
- **FR-4.3 Mess card — QR flow (v1, hybrid physical + digital):**

  The existing pick-up/drop physical card flow is preserved; the card gains a printed QR code.

  1. **Card issue:** each resident gets a printed card (photo, name, block/room, QR encoding a unique per-student card code; reissued per semester or on loss). Printable in bulk by Rector/Mess Manager.
  2. **Entry rack:** unchanged — cards live on the rack at the mess entrance.
  3. **Counter scan:** student picks own card, hands it over; mess staff scans the QR with the staff phone app. Scanner screen instantly shows **photo + name + meal slot status**:
     - first scan of the slot → green tick ("Lunch, 21 Oct ✓")
     - duplicate scan of the same slot → red warning with timestamp of earlier scan (anti double-meal)
     - scan outside the configured slot window → rejected
  4. **Plate** served; student **drops card at exit** as today (physical loop intact — prevents rack chaos, keeps a recovery path).
  5. **Missed scan recovery:** staff can look up a resident by name in the app and mark manually (with photo shown for confirmation); manual marks are audit-logged.
  6. **Lost card:** issue temporary mark via lookup; reprint scheduled.
- **FR-4.4 Leaves and day-attendance:**
  - A day counts as **present** if the resident has ≥1 successful meal scan that day (matches today's "card came to mess" semantics).
  - Zero-scan days automatically become **system leaves**.
  - Students may also apply **manual leaves** (dates + reason) in-app → Mess Manager approves.
- **FR-4.5 Monthly bill (business rule):**
  ```
  chargeable_days = days_in_month − min(total_leaves, 5)
  amount          = chargeable_days × per_day_rate
  ```
  Maximum deduction is 5 days regardless of additional leaves. Bills generated per mess per month; student-visible; marked paid by Mess Manager/Accountant; downloadable receipt.
- **FR-4.6 Offline tolerance:** scans queue locally on the staff phone and sync when connectivity returns (see NFR-3).

### FR-5 — Hostel Fees and Digital Documents
- **FR-5.1** Fee structures per academic year and category (general/DT/JK etc.) — Rector-defined.
- **FR-5.2** v1 payment handling: Accountant records payment (amount, date, mode, transaction reference) → status paid / unpaid / partial → system-generated receipt (PDF, student-downloadable).
- **FR-5.3** Defaulter list per block; can attach a reminder notice.
- **FR-5.4 Documents vault:** student uploads fee payment proofs and personal documents; Accountant verifies proofs → verified receipt stored against the payment record.
- **FR-5.5** *(Future)* Razorpay / SBI Collect integration — schema reserves fields for gateway references.

### FR-6 — Security Registers (replacing handwritten books)
Two distinct registers, both digital:

- **FR-6.1 Nightly attendance register:** every night, Warden (or CR on their behalf) marks floor-wise presence: `present / absent / on-out`. Absentees (not on approved out) auto-listed for follow-up. Monthly per-resident attendance report exportable.
- **FR-6.2 In/Out register (outpass):**
  - Student files an outpass: **destination ("where you want to go"), place of stay, reason, expected return date + time** (typical for Sat/Sun/holidays).
  - Warden approves/rejects with remark → push notification.
  - Approved outpass renders as a **QR pass** (signed, validity window = out-to-expected-return).
  - Watchman (personal phone app) **scans OUT** when the student leaves and **scans RETURN** on re-entry; actual times recorded.
  - **Overdue list:** past expected-return time without RETURN scan → flagged to Warden (auto-list + notification).
  - History: every resident's complete in/out timeline, exportable.
- **FR-6.3 Visitor management (watchman kiosk-style mobile UI):**
  - Visitor entry: name, phone, photo, ID proof number, host resident (searchable), purpose, IN timestamp.
  - OUT marked on exit (manual tap or scan of printed visitor slip — v1: manual tap is sufficient).
  - Nightly list of visitors still inside the campus.

### FR-7 — Notices and Communication (replacing WhatsApp groups)
- **FR-7.1** Notice board scoped hostel-wide / block-wide / mess-wide: title, body, optional attachment (PDF/image), pin flag, expiry date.
- **FR-7.2** In-app push notifications (mobile app) + in-app bell feed. Email digests deferred.
- **FR-7.3** Read receipts visible to the issuer (who has seen the notice). No WhatsApp broadcast in v1.

### FR-8 — Feedback and Anonymous Complaint Box (replacing non-anonymous Google Docs)
- **FR-8.1 Feedback (non-anonymous, light):** rating + comment on mess menu / hostel services; visible to Warden/Mess Manager with identity.
- **FR-8.2 Complaint box (anonymous, primary):**
  - Categories: mess, hygiene, discipline, maintenance, other.
  - **No user link is stored** — the server never persists author identity, and no API response leaks authorship metadata. IP logs are purged after abuse-window processing.
  - System returns a random **tracking code** (shown once) so the complainant can check status and replies without revealing identity.
- **FR-8.3** Rector/Warden reply on a complaint thread; replies visible via tracking code and on the anonymous board (at Warden's discretion).
- **FR-8.4** Rector can close a complaint with a reason; moderation dashboard; **no role — including Rector — can see submitter identity.**

### FR-9 — Student Marketplace ("Hostel OLX")
- **FR-9.1** List an item: title, description, up to 6 photos, price, condition, category (mattress, cooler, fan, cycle, books, other), visibility scope (own hostel / all hostels).
- **FR-9.2** Browse, search, filter; item states: available / reserved / sold.
- **FR-9.3** In-app 1:1 chat linked to the listing; no in-app payments (offline handoff).
- **FR-9.4** Report listing → Rector can take down.
- **FR-9.5** Only current residents may post.

### FR-10 — Dashboards and Reporting (Rector / Admin)
- **FR-10.1** Occupancy: total/occupied/vacant beds, waitlist depth, per block and hostel; trend over time.
- **FR-10.2** Fees: collected vs due, defaulter count, mess billing status per mess.
- **FR-10.3** Operations: open complaints (with average age), pending outpasses, overdue returns, visitors currently inside, mess headcount trends.
- **FR-10.4** CSV export: occupancy, fees, attendance, in/out history.

### FR-11 — Localization
- **FR-11.1** UI language toggle: English / मराठी / हिन्दी (all static strings via shared catalogs; user-entered data stays as typed).
- **FR-11.2** Generated receipts print in English (v1); notice bodies may be written in Marathi/Hindi by the issuer.

---

## 4. Non-Functional Requirements

| # | Requirement |
|---|---|
| NFR-1 | Responsive web (laptop/tablet/phone) + native mobile apps (Android + iOS) for student and watchman flows; admin works well on web |
| NFR-2 | Scale: ≥1,500 registered users, ≤200 concurrent; p95 page load < 2 s |
| NFR-3 | Gate scans and mess scans must work with poor connectivity: local queue on device, sync on reconnect, conflict-safe (idempotent scan IDs) |
| NFR-4 | RBAC enforced server-side; per-request scoping; audit log for all admin actions (fee edits, allotments, role changes, manual mess marks) |
| NFR-5 | Anonymity guarantee for FR-8.2: no authorship metadata stored or returned, ever |
| NFR-6 | File storage budget ~10 GB; server-side image compression; virus/type scanning on uploads |
| NFR-7 | Daily database backups, 30-day retention |
| NFR-8 | Availability target 99.5% (free-tier hosting caveat acknowledged) |
| NFR-9 | Accessibility basics: keyboard reachable, ≥4.5:1 contrast, Devanagari font support (Noto Sans Devanagari) |

---

## 5. Technical Architecture

### 5.1 Stack (budget ₹0 → free tiers)

| Layer | Choice |
|---|---|
| Monorepo | Turborepo + pnpm + TypeScript throughout |
| Web app | Next.js 15 (App Router) — rector/warden/accountant/mess + responsive student web |
| Mobile app | Expo (React Native) — student app + watchman/staff scanner app; EAS free builds |
| Shared API | tRPC + Zod (end-to-end type safety shared between Next.js and Expo) |
| Database | PostgreSQL (Neon or Supabase free tier) + Drizzle ORM |
| Auth | Better-Auth (email/password; cookies on web, tokens on mobile) |
| File storage | Supabase Storage or Cloudinary free tier |
| Push | Expo Push (free) |
| i18n | next-intl + i18next with shared message catalogs |
| Hosting | Vercel (web), Render free tier (API), EAS (mobile builds) |
| CI | GitHub Actions — lint, typecheck, tests |

### 5.2 Data model (summary)
`User, RoleAssignment, Hostel, Block, Floor, Room, Bed, StudentProfile, Guardian, Document, Application, Allotment, RoomSwap, FeeStructure, FeePayment, Receipt, Mess, MessMenu, Subscription, MessCard, MessScan, LeaveRequest, MessBill, Notice, Feedback, Complaint, ComplaintReply, Visitor, GatePass, AttendanceNight, MarketplaceListing, ListingImage, ChatThread, ChatMessage, AuditLog`

### 5.3 Key flows

**Mess scan (FR-4.3):**
```
student picks card
  → staff scans QR (staff app)
  → POST /mess/scan { cardCode, mealSlot, deviceId, scanId(idempotent) }
  → server validates: subscription active? slot window open? already scanned this slot?
  → response: { status: ok | duplicate | out_of_window | no_subscription,
                resident: { name, photo, room } }
  → if offline: encrypted local queue → sync on reconnect (scanId prevents dupes)
```
Day-presence derived from scans → feeds leave calculation → feeds FR-4.5 billing.

**Anonymous complaint (FR-8.2):**
```
POST /complaints { category, text }   // no author field exists in the request contract
→ row stored WITHOUT user_id
→ tracking code (random, unguessable) returned once, shown to student
GET /complaints/:code  → the only lookup path for status/replies
```

**Outpass (FR-6.2):**
```
student creates outpass → warden approves (push) → QR pass signed { passId, window }
→ watchman scans OUT (records actual leave)
→ watchman scans RETURN (records actual return)
→ past expected-return with no RETURN scan → overdue list for warden
```

---

## 6. Milestones

| Milestone | Scope |
|---|---|
| **M1** | Monorepo scaffold, auth, roles, hostel/floor/room/bed CRUD, resident profiles, allotment + waitlist ranking (CET percentile / roommate-avg-CGPA) |
| **M2** | Mess: menu, subscriptions, printed QR card generation, staff scanner app (+offline queue), leaves, monthly billing |
| **M3** | Hostel fees (paid/unpaid + receipts), documents vault, defaulter lists |
| **M4** | Security registers: nightly attendance, outpass IN/OUT with overdue tracking, visitor log |
| **M5** | Notices + push, feedback, anonymous complaint box with tracking codes |
| **M6** | Marketplace + chat |
| **M7** | Dashboards, CSV exports, i18n (EN/MR/HI), polish, store-ready EAS builds |

---

## 7. Assumptions

1. Mess card v1 = **printed physical card with QR** in the existing pick-up/drop flow, plus a manual-lookup fallback in the staff app. Rotating in-app QR (anti-screenshot) is a v2 option once app adoption is universal.
2. A mess **day is "present" if ≥1 meal is scanned** that day (one breakfast suffices for the day's entitlement; matches current physical-card semantics).
3. **Rector is the top role** — one per hostel; no college-level cross-hostel super-admin in v1 (schema allows adding one later).
4. **Accountant scope is per hostel** (assignment is configurable — can be a single person across hostels).
5. Nightly attendance is marked by **Warden/CR in-app** — no biometrics.
6. Marketplace v1: **own-hostel listings only**; chat only; no online payments; offline handoff.
7. Anonymous complaints are **fully anonymous, even from the Rector**; the tracking code is the only follow-up path.
8. Documents vault covers fee proofs + personal documents (ID, admission letter) — not academic records.
9. **No online payments in v1**; fee records are entered manually by the Accountant; gateway integration is a future phase.
10. Watchmen use **personal phones** (no shared kiosk hardware); staff scanner app is lightweight.
11. English UI with Marathi/Hindi toggle; translation strings supplied during M7.

---

## 8. Decisions Log

| # | Decision | Date |
|---|---|---|
| D1 | Freshers ranked on waitlist by **CET percentile**; other years by **average CGPA of roommate group** | 2026-10-21 |
| D2 | Mess card goes **QR** while keeping the physical pick-up/drop flow; anti-cheat = photo shown at scan + duplicate-slot block + slot-window validation; rotating QR deferred to v2 | 2026-10-21 |
| D3 | Two separate security registers stay distinct: **nightly attendance** and **in/out (outpass)** with expected-return-time overdue tracking | 2026-10-21 |
| D4 | Watchmen and mess staff operate from **personal phones** | 2026-10-21 |
| D5 | Notices go out **in-app only** (no WhatsApp broadcast) | 2026-10-21 |
| D6 | Anonymous complaint box stores **no identity at all**; tracking code for follow-up | 2026-10-21 |
| D7 | Mess billing rule: `chargeable_days = days_in_month − min(leaves, 5)` | 2026-10-21 |
| D8 | Fees v1 = manual paid/unpaid recording; UPI/SBI Collect deferred | 2026-10-21 |
| D9 | Hostel-owned assets: **bed frames only**; everything else is student-owned → marketplace (not asset registry) is the feature | 2026-10-21 |
| D10 | Stack locked: Turborepo + Next.js 15 + Expo + tRPC + Drizzle/Postgres, free-tier hosting | 2026-10-21 |
| D11 | Development starts within one month of SRS sign-off; milestones M1–M7 sequence the build | 2026-10-21 |
