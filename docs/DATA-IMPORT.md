# Adding students in bulk

How to load current residents into the app and put them in beds. Use this for the first setup, or whenever a batch of existing residents has to be entered at once. New admissions take a different route (see the end of this page).

The tool is the **resident CSV import** at `/allocator/import`. It creates the student accounts and allots each student a bed in one step. Details of the rules: `docs/MODULES.md` → "M1 resident import".

## 1. Check the room layout first

`pnpm db:seed` creates sample blocks. Rooms are numbered by floor (101–110, 201–210, …) and beds are lettered A, B, C, D:

| Block | Who | Floors × rooms per floor | Beds per room |
| --- | --- | --- | --- |
| A | girls | 5 × 10 | 4 |
| E | girls | 7 × 11 | 3 |
| C | boys | 5 × 10 | 4 |
| D | boys | 5 × 10 | 4 |
| PG | boys | 6 × 32 | 3 |

If the real hostels differ, fix the floors, rooms and beds at `/structure` **before** importing. Otherwise the room numbers in the sheet won't match and those rows fail.

## 2. Sign in

Use the **Allocator** (`allocator@vjti.ac.in`) or the **Administrator** (`admin@vjti.ac.in`). Their passwords are listed in `docs/USERS.md`, which is kept locally and not committed.

## 3. Prepare the sheet

Build it in Excel or Google Sheets with these column headers, then save it as **CSV UTF-8**:

| Column | Required | Format |
| --- | --- | --- |
| `name` | yes | Full name |
| `email` | yes | College email, e.g. `aaravshah_b23@it.vjti.ac.in` |
| `rollNumber` | yes | Exactly 9 digits |
| `branch` | yes | e.g. `IT`, `CE` |
| `admissionYear` | yes | e.g. `2023` |
| `studyYear` | yes | `1`–`6` |
| `gender` | yes | `male` / `female` (`m` / `f` also work) |
| `hostelCode` | yes | `A`, `E`, `C`, `D` or `PG`; must match the gender (A and E are girls' blocks) |
| `roomNumber` | no | e.g. `101`. Leave room **and** bed blank to take the first free bed in the block. |
| `bedLabel` | no | e.g. `A`. Needs `roomNumber`. |
| `isDsy` | no | `true` / `false` (direct second-year admission) |
| `phone` | no | Mobile number |
| `password` | no | This student's starting password, at least 8 characters. Blank uses the one typed in the import form. |
| `startDate` | no | `YYYY-MM-DD`; blank means today |

Example:

```csv
name,email,rollNumber,branch,admissionYear,studyYear,isDsy,gender,hostelCode,roomNumber,bedLabel,phone,password,startDate
Aarav Shah,aaravshah_b23@it.vjti.ac.in,231080001,IT,2023,2,false,male,C,101,A,9876543210,,
Diya Patil,dpatil_b24@ce.vjti.ac.in,241070002,CE,2024,1,false,female,A,,,,,
```

The import page shows the same template.

## 4. Import

1. Open `/allocator/import`, then upload the file or paste its contents.
2. Set the temporary password for new accounts. The form's default, `ChangeMe123!`, is public, so type your own for a real batch.
3. Submit. One import takes **at most 500 rows**, so split bigger lists. Try about 5 rows first.

## 5. Read the results

Each row is reported as **allocated**, **skipped** or **error**, with the reason. Common errors:

- the bed is already taken;
- the block doesn't match the student's gender;
- the roll number isn't 9 digits;
- the room or bed doesn't exist (see step 1).

Fix the rows that failed and import only those again. Accounts are matched by email, so students who already have a bed aren't given a second one.

## What students get

- Imported accounts are **already verified**; no email code is needed.
- Everyone starts with the temporary password. Ask students to sign in and use **Forgot password?** to set their own. The code arrives by email (setup: `docs/EMAIL.md`).
- If the student applied for the active year, their application is marked allotted.

## Other ways data gets in

- **New admissions:** don't use the CSV. Students sign up themselves and fill in `/apply`. The Allocator then verifies applications, generates the ranklist and sends offers at `/allocator`, and students accept at `/offers`.
- **Staff accounts** (wardens, rectors, accountants, mess staff, watchmen) can't be created in bulk or from the website. Add them to `scripts/seed.ts`; roles for existing accounts are managed at `/admin/roles`. This is open question Q6 in `docs/HANDOFF.md`.
- **Local testing:** `pnpm db:seed-residents` removes and re-imports five test residents, one per block.
