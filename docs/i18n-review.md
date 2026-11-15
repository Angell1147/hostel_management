# i18n review — EN / MR / HI

> Deliverable for **M7.6** (D-98, D-111, D-122). Owner reviews the translations below; the AI wrote the Marathi and Hindi text.
> Last updated: **2026-11-14**.

## 1. What is translated

Every static UI string in `apps/web` now comes from `packages/i18n`. That covers all screens, forms, buttons, validation hints, empty states, dialogs and dashboard widgets, plus the chrome of printable fee receipts.

| Area | Routes / components |
| --- | --- |
| Auth & onboarding | `/login`, `/verify-email`, `/forgot-password`, first-login language card, `LanguagePicker` |
| Allotment | `/apply`, `/offers`, `/allocator` (queue, ranklist, offers, waitlist), `/allocator/import`, `/allocator/reallotment`, `/structure`, `/documents` |
| Mess | `/mess`, `/mess/manage`, `/mess/scan` |
| Fees | `/fees`, `/fees/manage`, `/fees/receipts/[id]` (chrome only) |
| Security | `/security`, `/outpass`, `/gate`, `/staff` |
| Community | `/notices`, `/notices/manage`, `/complaints`, `/feedback`, `attachment-editor` |
| Marketplace | `/marketplace`, `/marketplace/new`, `/marketplace/mine`, `/marketplace/admin`, `/marketplace/[id]`, `/marketplace/chats`, `/marketplace/chats/[id]`, `listing-image-editor` |
| Admin | `/admin`, `/admin/roles`, `/admin/audit`, `/admin/years` |
| Dashboards | `/dashboard` and every role panel in `panels.tsx`, `/notifications`, notification bell |
| Shared chrome | `/`, `admin-gate`, `export-links`, `sign-out-button`, `qr-image` (labels passed in) |

`pnpm typecheck` enforces parity: `mr.ts` and `hi.ts` are `Record<MessageKey, string>`, so a key missing from either catalog fails the build.

## 2. Catalog layout

```
packages/i18n/src/messages/
  en.ts, mr.ts, hi.ts          # base M0 keys + spreads of every module
  modules/
    shared.ts                  # shared.*, common chrome
    security.ts                # sec.*, pass.*, gate.*, staff.*
    community.ts               # notices.*, noticeManage.*, complaints.*, feedback.*, attach.*
    marketplace.ts             # market.*, sell.*, myListings.*, marketAdmin.*, listing.*, chats.*, chat.*, imgEditor.*
    fees.ts                    # fees.*
    mess.ts                    # mess.*
    allocator.ts               # allocator.*, ranklist.*
    allotment.ts               # apply.*, offers.*, structure.*, docs.*
    admin.ts                   # admin.*, adminRoles.*, adminAudit.*, adminYears.*, notifications.*
    dashboard.ts               # dash.*
```

Each module exports `{ en, mr, hi }`; the three top-level catalogs spread them in this order: shared, allocator, allotment, fees, mess, security, community, marketplace, admin, dashboard. Keys are flat strings with a namespace prefix (`"gate.logVisitorIn"`), and variables use `{name}` placeholders (`translate()` substitutes them).

Client components call `useLocale()` from `apps/web/src/lib/locale.ts`; server components call `getTranslator()` from `apps/web/src/lib/locale-server.ts`. Locale resolution: `user.locale` first, then the `hostel_locale` cookie, then `en`. Staff default to English; only students see the first-login language card.

## 3. Formatting rules

- **Dates/times:** `Intl.DateTimeFormat` via `apps/web/src/lib/format.ts` with `en-IN`, `mr-IN`, `hi-IN` and `timeZone: "Asia/Kolkata"`. Helpers: `formatDate`, `formatDateTime`, `intlLocale`.
- **Money:** `₹` symbol with `en-IN` digit grouping (`formatMoney`), in every locale. No localized numerals.
- **Text direction:** all three locales are LTR; no RTL work needed in v1.
- **Font:** Noto Sans Devanagari is loaded through `next/font` and appended to the Tailwind stack, so Marathi/Hindi render without a system-font dependency.

## 4. Glossary to review

Recurring terms, as used in the catalogs. Changing one means changing it consistently in that locale.

| Key | English | Marathi | Hindi |
| --- | --- | --- | --- |
| `appName` | Hostel Management | वसतिगृह व्यवस्थापन | छात्रावास प्रबंधन |
| `tagline` | Allotment, mess, fees, security, notices and marketplace in one place. | वाटप, मेस, शुल्क, सुरक्षा, सूचना आणि बाजार एकाच ठिकाणी. | आवंटन, मेस, शुल्क, सुरक्षा, सूचनाएँ और बाज़ार एक ही जगह। |
| `dashboard` | Dashboard | डॅशबोर्ड | डैशबोर्ड |
| `adminRoles.roleStudent` | Student | विद्यार्थी | छात्र |
| `adminRoles.roleAllocator` | Allocator | वाटपकर्ता | आवंटक |
| `adminRoles.roleWarden` | Warden | वॉर्डन | वार्डन |
| `adminRoles.roleRector` | Rector | रेक्टर | रेक्टर |
| `adminRoles.roleMessManager` | Mess Manager | मेस व्यवस्थापक | मेस प्रबंधक |
| `adminRoles.roleMessStaff` | Mess Staff | मेस कर्मचारी | मेस स्टाफ |
| `adminRoles.roleAccountant` | Accountant | लेखापाल | लेखाकार |
| `adminRoles.roleWatchman` | Watchman | पहारेकरी | चौकीदार |
| `adminRoles.roleAdministrator` | Administrator | प्रशासक | व्यवस्थापक |

Terms worth a deliberate call before release:

- **Hostel / block** — Marathi वसतिगृह, Hindi छात्रावास. VJTI staff often say "hostel" in English; keep the translation for students.
- **Mess** — kept as "मेस" in both locales (common usage), not translated to भोजनालय.
- **Outpass** — translated descriptively in the UI ("बाहेर जाण्याची परवानगी" / "बाहर जाने की अनुमति"). Confirm this reads naturally.
- **Rector** — transliterated (रेक्टर) because it is a post title.
- **Allocator** — translated (वाटपकर्ता / आवंटक) rather than transliterated. Easy to change if staff prefer the English title.
- **Curfew/in-time** — rendered as "in-time" / "कर्फ्यू वेळ" style wording; check the exact lines in `dashboard.ts` and `security.ts`.

## 5. Intentionally not translated

- **Database enum values and statuses** already shown as-is (e.g. `payment.status`, `complaint.status`, `notice.category`, notification categories). The existing converted pages established this precedent; labels around them are translated.
- **Fee receipt body** (`/fees/receipts/[id]`) stays in English per FR-11.2. Only the page chrome (buttons, headings, navigation) is localized; amounts use `₹` + `en-IN` grouping and dates use `en-IN`.
- **`yyyy-mm-dd` values** from `toLocaleDateString("en-CA")` in `/mess`, `/fees`, `/security` are `<input type="date">` values, not display text.
- **API/tRPC error messages** are English. The UI shows the message from the server for unexpected failures; known validation cases are translated in the form. Localizing server errors is not part of v1.
- **User-entered data** (names, listing titles, complaint text, notices) is shown exactly as typed.
- **Audit-log action identifiers** (`setting.offer_expiry`, etc.) and technical metadata stay English.
- **"Administrator takedown"** as a marketplace chat close reason stays English (it is a hidden system reason, not user-facing copy).

## 6. How to change a string

1. Edit the key in the relevant `packages/i18n/src/messages/modules/<module>.ts` for **all three** locales. Keep placeholders (`{name}`) identical across locales; typecheck catches missing keys, not missing placeholders.
2. If the key is new, use the module's existing namespace prefix. Do not add keys to `en.ts`/`mr.ts`/`hi.ts` directly unless they belong to the small base M0 set.
3. Run `pnpm typecheck` from the repo root.
4. For another language later: add a catalog to `packages/i18n/src/messages/`, extend `locales` in `packages/i18n/src/index.ts`, add it to the language picker, and map it in `intlLocale()`.

## 7. Review checklist for the owner

- [ ] Read the glossary above; flag terms you want phrased differently.
- [ ] Spot-check one screen per role in Marathi and Hindi (dashboard, mess, fees, security, admin).
- [ ] Confirm "outpass", "allocator" and "mess" wording with actual VJTI staff.
- [ ] Confirm staff accounts default to English and students see the first-login language card.
- [ ] Confirm the fee receipt stays English (FR-11.2) while dates/amounts remain en-IN.
