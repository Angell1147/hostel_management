import "dotenv/config";
import { and, asc, eq, inArray, like } from "drizzle-orm";
import { createCaller } from "@hostel/api";
import type { Session } from "@hostel/auth";
import { client, db } from "@hostel/db";
import {
  academicYears,
  allocations,
  beds,
  complaints,
  hostels,
  messes,
  outpasses,
  roleAssignments,
  rooms,
  studentProfiles,
  user,
  zones,
} from "@hostel/db/schema";

// Role dashboards (M7.4, D-129 … D-133): each tab's procedure answers for its
// role only, scoped to the caller's hostel / mess / zone.

const STUDENT_ID = "m7d-student";
const STUDENT_EMAIL = "m7d.student@vjti.ac.in";
const NEWCOMER_ID = "m7d-newcomer";
const NEWCOMER_EMAIL = "m7d.newcomer@vjti.ac.in";
const MARKER = "M7 dashboard smoke";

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

async function main() {
  let testBedId = "";

  try {
    await db.delete(user).where(inArray(user.id, [STUDENT_ID, NEWCOMER_ID]));
    await db.delete(complaints).where(like(complaints.body, `${MARKER}%`));

    const emails = [
      "admin@vjti.ac.in",
      "warden.a@vjti.ac.in",
      "rector.a@vjti.ac.in",
      "allocator@vjti.ac.in",
      "accounts@vjti.ac.in",
      "mess1@vjti.ac.in",
      "messstaff1@vjti.ac.in",
      "watchman.c@vjti.ac.in",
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
    const allocator = staff("allocator@vjti.ac.in");
    const accountant = staff("accounts@vjti.ac.in");
    const messManager = staff("mess1@vjti.ac.in");
    const messStaff = staff("messstaff1@vjti.ac.in");
    const watchman = staff("watchman.c@vjti.ac.in");

    const [hostelA] = await db.select().from(hostels).where(eq(hostels.code, "A")).limit(1);
    const [hostelC] = await db.select().from(hostels).where(eq(hostels.code, "C")).limit(1);
    const [messM1] = await db.select().from(messes).where(eq(messes.code, "M1")).limit(1);
    const [messM2] = await db.select().from(messes).where(eq(messes.code, "M2")).limit(1);
    assert(hostelA && hostelC && messM1 && messM2, "seeded hostels and messes exist");

    const [year] = await db
      .select({ id: academicYears.id })
      .from(academicYears)
      .where(eq(academicYears.isActive, true))
      .limit(1);
    assert(year, "active year exists");

    // Temporary Block A resident on a genuinely free bed.
    const [freeSlot] = await db
      .select({ room: rooms, bed: beds })
      .from(beds)
      .innerJoin(rooms, eq(beds.roomId, rooms.id))
      .where(and(eq(rooms.hostelId, hostelA.id), eq(beds.isOccupied, false)))
      .orderBy(asc(rooms.number), asc(beds.label))
      .limit(1);
    assert(freeSlot, "a free Block A bed exists");

    await db.insert(user).values([
      { id: STUDENT_ID, name: "M7 Dashboard Student", email: STUDENT_EMAIL, emailVerified: true },
      { id: NEWCOMER_ID, name: "M7 Dashboard Newcomer", email: NEWCOMER_EMAIL, emailVerified: true },
    ]);
    await db.insert(roleAssignments).values([
      { userId: STUDENT_ID, role: "student" },
      { userId: NEWCOMER_ID, role: "student" },
    ]);
    const [profile] = await db
      .insert(studentProfiles)
      .values({
        userId: STUDENT_ID,
        rollNumber: "990000301",
        branch: "Information Technology",
        admissionYear: 2024,
        studyYear: 3,
        gender: "female",
        status: "resident",
        cgpa: "8.00",
        phone: "9000000301",
      })
      .returning();
    assert(profile, "profile created");
    await db.insert(allocations).values({
      studentId: profile.id,
      academicYearId: year.id,
      hostelId: hostelA.id,
      roomId: freeSlot.room.id,
      bedId: freeSlot.bed.id,
      startDate: "2026-07-01",
    });
    await db.update(beds).set({ isOccupied: true }).where(eq(beds.id, freeSlot.bed.id));
    testBedId = freeSlot.bed.id;

    const student = createCaller({
      db,
      session: sessionFor(STUDENT_ID, "M7 Dashboard Student", STUDENT_EMAIL),
      headers: new Headers(),
    });
    const newcomer = createCaller({
      db,
      session: sessionFor(NEWCOMER_ID, "M7 Dashboard Newcomer", NEWCOMER_EMAIL),
      headers: new Headers(),
    });

    // Baselines before adding test complaints.
    const wardenBefore = await warden.dashboard.warden();
    const rectorBefore = await rector.dashboard.rector();
    const messBefore = await messManager.dashboard.messManager();
    const adminBefore = await admin.dashboard.admin();

    // A maintenance request (identified) and an anonymous mess complaint from Block A,
    // inserted directly to skip the complaint rate limits.
    await db.insert(complaints).values([
      {
        category: "maintenance",
        body: `${MARKER}: fan not working`,
        hostelId: hostelA.id,
        roomId: freeSlot.room.id,
        authorId: STUDENT_ID,
      },
      { category: "mess", body: `${MARKER}: cold food`, hostelId: hostelA.id },
    ]);
    await db.insert(outpasses).values({
      studentId: profile.id,
      hostelId: hostelA.id,
      destination: `${MARKER} home`,
      placeOfStay: "Home",
      reason: "Weekend",
      guardianName: "Guardian",
      guardianPhone: "9000000302",
      leaveAt: new Date(Date.now() + 3600_000),
      expectedReturnAt: new Date(Date.now() + 7200_000),
      qrToken: `m7d-${Date.now()}`,
    });

    // Student tab
    const mine = await student.dashboard.student();
    assert(mine.hasProfile, "student has a profile");
    assert(mine.outpass.pending === 1, "student sees the pending outpass");
    assert(mine.complaints.openRequests === 1, "student sees their open maintenance request");
    assert(typeof mine.curfew.curfewTime === "string", "student sees today's in-time");
    assert(mine.fee.amount === null || typeof mine.fee.amount === "string", "fee widget shape");
    const fresh = await newcomer.dashboard.student();
    assert(!fresh.hasProfile, "a student without a profile gets the get-started view");

    // Warden: own hostel only; mess complaints are not routed to the Warden.
    const wardenView = await warden.dashboard.warden();
    assert(
      wardenView.attendance.length > 0 && wardenView.attendance.every((row) => row.hostelId === hostelA.id),
      "warden attendance covers Block A only",
    );
    assert(wardenView.complaints.open === wardenBefore.complaints.open + 1, "warden counts the maintenance request only");
    assert(wardenView.outpass.pending >= 1, "warden sees the outpass to approve");
    assert(
      wardenView.complaints.latest.every((row) => row.category !== "mess"),
      "no mess complaints on the warden tab",
    );

    // Rector: every category from their hostel.
    const rectorView = await rector.dashboard.rector();
    assert(rectorView.complaints.open === rectorBefore.complaints.open + 2, "rector counts both complaints");
    assert(rectorView.attendance.every((row) => row.hostelId === hostelA.id), "rector attendance is Block A");

    // Mess manager: own mess, mess complaints only, other messes refused.
    const messView = await messManager.dashboard.messManager();
    assert(messView.mess.id === messM1.id, "mess manager sees M1");
    assert(messView.complaints.open === messBefore.complaints.open + 1, "mess manager counts the mess complaint");
    await expectFailure(
      () => messManager.dashboard.messManager({ messId: messM2.id }),
      "FORBIDDEN",
      "mess manager cannot open another mess",
    );

    const staffView = await messStaff.dashboard.messStaff();
    assert(staffView.mess?.id === messM1.id, "mess staff sees M1");

    // Watchman: own zone only.
    const watchView = await watchman.dashboard.watchman();
    const [zoneC] = await db.select().from(zones).where(eq(zones.code, "C")).limit(1);
    assert(zoneC && watchView.zones.length === 1 && watchView.zones[0]!.id === zoneC.id, "watchman sees zone C only");

    const allocView = await allocator.dashboard.allocator();
    assert(allocView.occupancy.length >= 4, "allocator sees every hostel's occupancy");
    assert(allocView.offers.pending >= 0 && allocView.ranklist.generated >= 0, "allocator ranklist + offers");

    const accountView = await accountant.dashboard.accountant();
    assert(accountView.queue.submitted >= 0 && accountView.year.id === year.id, "accountant queue for active year");

    const adminView = await admin.dashboard.admin();
    assert(adminView.counts.openComplaints === adminBefore.counts.openComplaints + 2, "admin counts every complaint");
    assert(adminView.counts.pendingOutpasses >= 1, "admin sees pending outpasses");
    assert(adminView.audit.length > 0, "admin sees audit entries");
    const hostelCTotal = adminView.occupancy.hostels.find((row) => row.hostelId === hostelC.id);
    assert(hostelCTotal && hostelCTotal.beds > 0, "admin occupancy includes Block C");

    // Role gates
    await expectFailure(() => student.dashboard.warden(), "FORBIDDEN", "student cannot open the warden tab");
    await expectFailure(() => warden.dashboard.admin(), "FORBIDDEN", "warden cannot open the admin tab");
    await expectFailure(() => watchman.dashboard.accountant(), "FORBIDDEN", "watchman cannot open the accountant tab");
    await expectFailure(() => accountant.dashboard.allocator(), "FORBIDDEN", "accountant cannot open the allocator tab");
    await expectFailure(() => messStaff.dashboard.messManager(), "FORBIDDEN", "mess staff cannot open the manager tab");

    console.log("M7 dashboard smoke passed", {
      wardenOpenComplaints: wardenView.complaints.open,
      rectorOpenComplaints: rectorView.complaints.open,
      messComplaints: messView.complaints.open,
      watchmanZones: watchView.zones.map((zone) => zone.code),
      occupancy: `${adminView.occupancy.occupied}/${adminView.occupancy.beds}`,
    });
  } finally {
    if (testBedId) await db.update(beds).set({ isOccupied: false }).where(eq(beds.id, testBedId));
    await db.delete(complaints).where(like(complaints.body, `${MARKER}%`));
    await db.delete(user).where(inArray(user.id, [STUDENT_ID, NEWCOMER_ID]));
    await client.end({ timeout: 5 });
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
