import "dotenv/config";
import { eq, inArray } from "drizzle-orm";
import { createCaller } from "@hostel/api";
import type { Session } from "@hostel/auth";
import { client, db } from "@hostel/db";
import {
  hostels,
  mealScans,
  messBills,
  messes,
  roleAssignments,
  studentProfiles,
  subscriptions,
  user,
} from "@hostel/db/schema";

// CSV exports (M7.5, D-97): every dataset is role-gated and scoped to the
// caller's hostel / mess. This smoke test checks the RBAC gates, the row
// scoping and the CSV shape (BOM, headers, filename).

const STUDENT_ID = "m7x-student";
const STUDENT_EMAIL = "m7x.student@vjti.ac.in";
const ROLL_NUMBER = "990000351";
const TEST_MONTH = "2099-05";

function sessionFor(id: string, name: string, email: string) {
  return {
    session: {
      id: `sess-${id}`,
      token: `tok-${id}`,
      userId: id,
      expiresAt: new Date(Date.now() + 3600_000),
      createdAt: new Date(),
      updatedAt: new Date(),
      ipAddress: null,
      userAgent: null,
    },
    user: {
      id,
      name,
      email,
      emailVerified: true,
      image: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
  } as unknown as Session;
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`ASSERT: ${message}`);
}

async function expectFailure(fn: () => Promise<unknown>, code: string, label: string) {
  try {
    await fn();
  } catch (error) {
    const actual = (error as { code?: string }).code;
    assert(actual === code, `${label}: expected ${code}, got ${actual}`);
    return;
  }
  throw new Error(`ASSERT: ${label}: expected ${code}, call succeeded`);
}

function lines(csv: string) {
  assert(csv.charCodeAt(0) === 0xfeff, "CSV starts with a BOM");
  return csv
    .replace(/^\uFEFF/, "")
    .split("\r\n")
    .filter((line) => line !== "");
}

function headers(csv: string) {
  return lines(csv)[0]!.split(",");
}

function dataRows(csv: string) {
  return lines(csv).slice(1);
}

async function main() {
  try {
    await db.delete(user).where(eq(user.id, STUDENT_ID));

    const emails = [
      "admin@vjti.ac.in",
      "warden.a@vjti.ac.in",
      "rector.a@vjti.ac.in",
      "accounts@vjti.ac.in",
      "mess1@vjti.ac.in",
      "mess2@vjti.ac.in",
    ];
    const staffRows = await db.select().from(user).where(inArray(user.email, emails));
    const staff = (email: string) => {
      const row = staffRows.find((item) => item.email === email);
      assert(row, `seeded ${email} exists`);
      return createCaller({ db, session: sessionFor(row.id, row.name, row.email), headers: new Headers() });
    };
    const admin = staff("admin@vjti.ac.in");
    const warden = staff("warden.a@vjti.ac.in");
    const rector = staff("rector.a@vjti.ac.in");
    const accountant = staff("accounts@vjti.ac.in");
    const messManager = staff("mess1@vjti.ac.in");
    assert(staffRows.some((row) => row.email === "mess2@vjti.ac.in"), "seeded mess 2 manager exists");

    const [hostelA] = await db.select().from(hostels).where(eq(hostels.code, "A")).limit(1);
    const [hostelC] = await db.select().from(hostels).where(eq(hostels.code, "C")).limit(1);
    const [messM1] = await db.select().from(messes).where(eq(messes.code, "M1")).limit(1);
    const [messM2] = await db.select().from(messes).where(eq(messes.code, "M2")).limit(1);
    assert(hostelA && hostelC && messM1 && messM2, "seeded hostels and messes exist");

    // One temporary student with a subscription, scan and bill in both messes,
    // so row-level scoping is visible in the CSVs.
    await db.insert(user).values({
      id: STUDENT_ID,
      name: "M7 Exports Student",
      email: STUDENT_EMAIL,
      emailVerified: true,
    });
    await db.insert(roleAssignments).values({ userId: STUDENT_ID, role: "student" });
    await db.insert(studentProfiles).values({
      userId: STUDENT_ID,
      rollNumber: ROLL_NUMBER,
      branch: "Information Technology",
      admissionYear: 2024,
      studyYear: 3,
      gender: "female",
      status: "resident",
      cgpa: "8.00",
    });
    await db.insert(subscriptions).values([
      { userId: STUDENT_ID, messId: messM1.id, month: TEST_MONTH },
      { userId: STUDENT_ID, messId: messM2.id, month: TEST_MONTH },
    ]);
    await db.insert(mealScans).values([
      {
        scanId: `m7x-scan-m1-${Date.now()}`,
        userId: STUDENT_ID,
        messId: messM1.id,
        meal: "lunch",
        status: "ok",
        counted: true,
        scannedAt: new Date(`${TEST_MONTH}-15T12:30:00+05:30`),
      },
      {
        scanId: `m7x-scan-m2-${Date.now()}`,
        userId: STUDENT_ID,
        messId: messM2.id,
        meal: "dinner",
        status: "ok",
        counted: true,
        scannedAt: new Date(`${TEST_MONTH}-15T20:00:00+05:30`),
      },
    ]);
    await db.insert(messBills).values([
      {
        userId: STUDENT_ID,
        messId: messM1.id,
        month: TEST_MONTH,
        daysInMonth: 31,
        dailyRate: "120.00",
        refund: "0.00",
        payable: "3720.00",
        status: "issued",
      },
      {
        userId: STUDENT_ID,
        messId: messM2.id,
        month: TEST_MONTH,
        daysInMonth: 31,
        dailyRate: "110.00",
        refund: "0.00",
        payable: "3410.00",
        status: "issued",
      },
    ]);

    const student = createCaller({
      db,
      session: sessionFor(STUDENT_ID, "M7 Exports Student", STUDENT_EMAIL),
      headers: new Headers(),
    });

    // RBAC gates.
    await expectFailure(() => student.exports.general({ dataset: "occupancy" }), "FORBIDDEN", "student cannot export general");
    await expectFailure(() => warden.exports.general({ dataset: "occupancy" }), "FORBIDDEN", "warden cannot export general");
    await expectFailure(() => rector.exports.mess({ dataset: "subscriptions" }), "FORBIDDEN", "rector cannot export mess");
    await expectFailure(() => accountant.exports.general({ dataset: "occupancy" }), "FORBIDDEN", "accountant cannot export general");
    await expectFailure(() => messManager.exports.fees({ dataset: "payments" }), "FORBIDDEN", "mess manager cannot export fees");
    await expectFailure(
      () => rector.exports.general({ dataset: "occupancy", hostelId: hostelC.id }),
      "FORBIDDEN",
      "rector cannot export another block",
    );
    await expectFailure(
      () => messManager.exports.mess({ dataset: "subscriptions", messId: messM2.id }),
      "FORBIDDEN",
      "mess manager cannot export another mess",
    );

    // General: Rector is scoped to Block A, the Administrator sees every block.
    const rectorOccupancy = await rector.exports.general({ dataset: "occupancy" });
    assert(rectorOccupancy.filename.startsWith("general-occupancy-"), "occupancy filename");
    assert(
      headers(rectorOccupancy.csv).join(",") ===
        "Hostel,Room,Bed,Status,Roll number,Student,Branch,Admission year",
      "occupancy headers",
    );
    const rectorRows = dataRows(rectorOccupancy.csv);
    assert(rectorRows.length > 0, "rector occupancy has beds");
    assert(
      rectorRows.every((row) => row.split(",")[0] === "A"),
      "rector occupancy is Block A only",
    );

    const adminOccupancy = await admin.exports.general({ dataset: "occupancy" });
    const adminHostels = new Set(dataRows(adminOccupancy.csv).map((row) => row.split(",")[0]));
    assert(adminHostels.size >= 4, "admin occupancy spans every block");

    const adminBlockC = await admin.exports.general({ dataset: "occupancy", hostelId: hostelC.id });
    assert(
      dataRows(adminBlockC.csv).every((row) => row.split(",")[0] === "C"),
      "hostel filter narrows the occupancy export",
    );

    const attendance = await rector.exports.general({ dataset: "attendance" });
    assert(
      headers(attendance.csv).join(",") === "Date,Hostel,Room,Roll number,Student,Status,Note",
      "attendance headers",
    );
    const movements = await rector.exports.general({ dataset: "movements" });
    assert(
      headers(movements.csv).join(",") ===
        "Scanned at,Direction,Hostel,Roll number,Student,Destination,Expected return,Outpass status",
      "movements headers",
    );

    // Mess: the manager's own mess only; the Administrator can pick a mess.
    const m1Subscriptions = await messManager.exports.mess({ dataset: "subscriptions", month: TEST_MONTH });
    assert(m1Subscriptions.filename === `mess-subscriptions-${TEST_MONTH}.csv`, "subscription filename");
    assert(
      headers(m1Subscriptions.csv).join(",") === "Month,Mess,Roll number,Student,Email,Subscribed at",
      "subscription headers",
    );
    const m1Rows = dataRows(m1Subscriptions.csv);
    assert(m1Rows.length === 1, "manager sees one subscription for their mess");
    assert(m1Rows[0]!.includes(ROLL_NUMBER), "subscription row is the temporary student");
    assert(m1Rows[0]!.includes(",M1,"), "subscription row is Mess 1");
    assert(!m1Subscriptions.csv.includes(",M2,"), "manager cannot see Mess 2");

    const m1Scans = await messManager.exports.mess({ dataset: "scans", month: TEST_MONTH });
    assert(
      headers(m1Scans.csv).join(",") === "Scanned at,Mess,Roll number,Student,Meal,Status,Counted,Device",
      "scan headers",
    );
    assert(dataRows(m1Scans.csv).length === 1, "manager sees one scan");
    assert(!m1Scans.csv.includes(",M2,"), "manager scans exclude Mess 2");

    const m1Bills = await messManager.exports.mess({ dataset: "bills", month: TEST_MONTH });
    assert(
      headers(m1Bills.csv).join(",") ===
        "Month,Mess,Roll number,Student,Days,Daily rate,Refund,Payable,Status,Generated at",
      "bill headers",
    );
    assert(dataRows(m1Bills.csv).length === 1, "manager sees one bill");
    assert(!m1Bills.csv.includes(",M2,"), "manager bills exclude Mess 2");

    const m2Subscriptions = await admin.exports.mess({ dataset: "subscriptions", month: TEST_MONTH, messId: messM2.id });
    const m2Rows = dataRows(m2Subscriptions.csv);
    assert(m2Rows.length === 1 && m2Rows[0]!.includes(",M2,"), "admin can export a chosen mess");
    assert(!m2Subscriptions.csv.includes(",M1,"), "chosen mess excludes the other");

    const allMess = await admin.exports.mess({ dataset: "subscriptions", month: TEST_MONTH });
    assert(dataRows(allMess.csv).length === 2, "admin sees every mess");

    // Fees: headers are stable; the Accountant and Administrator can export.
    const payments = await accountant.exports.fees({ dataset: "payments" });
    assert(
      headers(payments.csv).join(",") ===
        "Paid at,Roll number,Student,Hostel,Academic year,Amount,Status,Mode,Payer,Transaction ref,Verified at,Verified by",
      "payment headers",
    );
    const receiptsFile = await accountant.exports.fees({ dataset: "receipts" });
    assert(
      headers(receiptsFile.csv).join(",") ===
        "Receipt number,Issued at,Year,Hostel,Roll number,Student,Amount",
      "receipt headers",
    );
    const adminPayments = await admin.exports.fees({ dataset: "payments" });
    assert(dataRows(adminPayments.csv).length === dataRows(payments.csv).length, "admin and accountant see the same fee data");

    // Formula injection is neutralised in user-entered values.
    const adminCsv = dataRows(adminOccupancy.csv).join("\n");
    assert(!/(^|,)[=+@]/.test(adminCsv), "no unescaped formula cells");

    console.log("M7 exports smoke passed", {
      rectorBeds: rectorRows.length,
      adminHostels: adminHostels.size,
      managerSubscriptions: m1Rows.length,
      payments: dataRows(payments.csv).length,
    });
  } finally {
    await db.delete(user).where(eq(user.id, STUDENT_ID));
    await client.end({ timeout: 5 });
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
