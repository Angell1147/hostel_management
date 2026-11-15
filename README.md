# Hostel Management System

A web app for the VJTI college hostels (Blocks A, E, C, D and PG, and three messes). It replaces paper registers, WhatsApp groups and Google Docs with one system for room allotment, mess, fees, security, notices, complaints and a student marketplace.

**Stack:** Turborepo · pnpm · Next.js 15 · tRPC · Drizzle + PostgreSQL (Supabase) · Better-Auth · Tailwind

## What's in the app

| Module | What it does |
| --- | --- |
| **Room allotment** | Students register, form roommate groups (1–4), and rank their hostel preferences. The Allocator verifies applications, publishes a ranklist and sends bed offers. Existing residents can be imported from CSV. Each year, residents can apply to keep their room (decided on the group's average CGPA) or move to a new one. |
| **Mess** | Monthly subscriptions, weekly menus, a QR mess card on the student's phone, a staff scanner (works offline), mess leaves and monthly bills. |
| **Fees & documents** | Fee structures per hostel and category. Students pay through SB Collect and submit proof, the Accountant verifies, and the system issues a numbered receipt. There is also a document vault. |
| **Security** | Nightly attendance, outpasses with QR gate passes (OUT/RETURN scans), overdue returns, a visitor log, and staff leave requests. |
| **Notices** | College, hostel and mess notice boards with scheduling, pinning, attachments and read receipts. |
| **Complaints & feedback** | Anonymous complaint box with private tracking codes, identified maintenance requests, and mess/hostel feedback ratings. |
| **Marketplace** | Students buy and sell items within the same-gender hostels, and chat one-to-one about a listing. |
| **Notifications** | A bell on every page shows updates such as offers, outpass decisions, bills, receipts, new notices, replies and approvals waiting for staff. |
| **Admin tools** | The Administrator assigns staff roles, disables accounts, browses the audit log of staff actions, and manages academic years. |



## Roles

| Role | Can do |
| --- | --- |
| Student | Apply for a room, mess card, fees, outpass, notices, complaints, feedback, marketplace |
| Allocator | Verify applications, ranklist, offers, resident import |
| Warden | Nightly attendance, outpass approval, notices and complaints for their block |
| Rector | Manages one hostel: structure, fee structures, notices, complaints, staff leave |
| Mess Manager | Menu, rates, subscriptions, leaves and billing for their mess |
| Mess Staff | Scan mess QR cards at the counter |
| Accountant | Verify fee payments and issue receipts |
| Watchman | Gate scans and visitor log for their zone |
| Administrator | Everything, plus roles, accounts, academic years, audit log, global settings and marketplace moderation |

## Running it locally

Requires Node 22+ and a PostgreSQL database (Supabase free tier works).

```bash
corepack enable pnpm
pnpm install

cp .env.example .env
cp .env.example apps/web/.env.local
# fill in DATABASE_URL, DIRECT_URL, BETTER_AUTH_SECRET and the SUPABASE_URL / SUPABASE_ANON_KEY pair
# (see docs/EMAIL.md for email-code delivery)

pnpm db:migrate             # create the database tables
pnpm db:seed                # hostels, rooms, messes and staff accounts
pnpm db:seed-residents      # optional: a few test students

pnpm dev                    # http://localhost:3000
```

### Demo logins

Every seeded staff account uses the password `ChangeMe123!`.

| Email | Role |
| --- | --- |
| admin@vjti.ac.in | Administrator |
| rector.a@vjti.ac.in | Rector (Block A) |
| warden.a@vjti.ac.in | Warden (Block A) |
| allocator@vjti.ac.in | Allocator |
| mess1@vjti.ac.in / mess2 / mess3 | Mess Manager (Mess-1/2/3) |
| messstaff1@vjti.ac.in / messstaff2 / messstaff3 | Mess Staff (Mess-1/2/3) |
| accounts@vjti.ac.in | Accountant |
| watchman.girls@vjti.ac.in / watchman.pg / watchman.c / watchman.d | Watchman (Girls / PG / C / D) |

New students verify their email with a 6-digit code after signing up (in local development the code is printed in the terminal running `pnpm dev`). "Forgot password?" on the sign-in page resets a password the same way.

Students sign up with a college email such as `ajgandhi_b23@it.vjti.ac.in`, in the form `name_<b|m|p|d><YY>@<branch>.vjti.ac.in`. Test students added by `pnpm db:seed-residents` also use `ChangeMe123!`.

## Project structure

```
apps/web          Next.js app (all roles)
packages/api      Server logic (tRPC routers, role checks)
packages/db       Database schema and migrations
packages/auth     Login and accounts
packages/ui       Shared UI components
packages/i18n     English / Marathi / Hindi text
scripts/          Seed data and test scripts
docs/             Design and project documentation
```

## Documentation

- `SRS.pdf`: software requirements specification
- `docs/DESIGN.md`: detailed design and decision log
- `docs/MODULES.md`: routes, rules and test scripts for each module
- `docs/DATA-IMPORT.md`: adding current students in bulk and assigning them to hostels
- `docs/HANDOFF.md`: current status and next steps
