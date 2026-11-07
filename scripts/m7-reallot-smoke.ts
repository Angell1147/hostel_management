import "dotenv/config";
import { and, asc, desc, eq, gte, inArray, isNull, sql } from "drizzle-orm";
import { createCaller, runScheduledVacate } from "@hostel/api";
import type { Session } from "@hostel/auth";
import { client, db } from "@hostel/db";
import {
  academicYears,
  allocations,
  allotmentGroups,
  applications,
  auditLogs,
  beds,
  blockPreferences,
  hostels,
  registrationWindows,
  roomHistory,
  rooms,
  settings,
  studentProfiles,
  user,
} from "@hostel/db/schema";

// Year-end re-allotment (D-116 … D-120) on an isolated test year and empty rooms.
// Bulk vacate is only ever run for this script's own students.

const TEST_YEAR = "2041-42";
const THRESHOLD_KEY = "allotment.retentionCgpaThreshold";
const STUDENTS = [
  { id: "m7r-1", roll: "990000001", cgpa: "8.50" },
  { id: "m7r-2", roll: "990000002", cgpa: "8.00" },
  { id: "m7r-3", roll: "990000003", cgpa: "6.00" },
  { id: "m7r-4", roll: "990000004", cgpa: "6.50" },
  { id: "m7r-5", roll: "990000005", cgpa: "7.00" },
] as const;
const USER_IDS = STUDENTS.map((student) => student.id);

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

function todayISO() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

async function testBedIds() {
  const rows = await db
    .select({ bedId: allocations.bedId })
    .from(allocations)
    .innerJoin(studentProfiles, eq(allocations.studentId, studentProfiles.id))
    .where(and(inArray(studentProfiles.userId, USER_IDS), isNull(allocations.endDate)));
  return [...new Set(rows.map((row) => row.bedId))];
}

async function cleanup(originalYearId: string | null, previousThreshold: unknown) {
  const bedIds = await testBedIds();
  if (bedIds.length > 0) {
    await db.update(beds).set({ isOccupied: false }).where(inArray(beds.id, bedIds));
  }
  await db.delete(user).where(inArray(user.id, USER_IDS));

  if (originalYearId) {
    await db.update(academicYears).set({ isActive: false }).where(eq(academicYears.isActive, true));
    await db.update(academicYears).set({ isActive: true }).where(eq(academicYears.id, originalYearId));
  }

  const [testYear] = await db
    .select({ id: academicYears.id })
    .from(academicYears)
    .where(eq(academicYears.label, TEST_YEAR))
    .limit(1);
  if (testYear) {
    await db.delete(settings).where(eq(settings.key, `allotment.vacateOn.${testYear.id}`));
    await db.delete(academicYears).where(eq(academicYears.id, testYear.id));
  }

  if (previousThreshold === undefined) {
    await db.delete(settings).where(eq(settings.key, THRESHOLD_KEY));
  } else {
    await db
      .update(settings)
      .set({ value: previousThreshold })
      .where(eq(settings.key, THRESHOLD_KEY));
  }
}

async function main() {
  const started = new Date();
  let originalYearId: string | null = null;
  const [thresholdRow] = await db
    .select({ value: settings.value })
    .from(settings)
    .where(eq(settings.key, THRESHOLD_KEY))
    .limit(1);
  const previousThreshold = thresholdRow?.value;

  try {
    await cleanup(null, previousThreshold);

    const [activeYear] = await db
      .select()
      .from(academicYears)
      .where(eq(academicYears.isActive, true))
      .limit(1);
    assert(activeYear, "active academic year exists");
    originalYearId = activeYear.id;

    const [allocatorUser] = await db
      .select()
      .from(user)
      .where(eq(user.email, "allocator@vjti.ac.in"))
      .limit(1);
    const [wardenA] = await db
      .select()
      .from(user)
      .where(eq(user.email, "warden.a@vjti.ac.in"))
      .limit(1);
    assert(allocatorUser && wardenA, "seeded allocator/warden exist");

    // Three completely empty boys' rooms with at least two beds.
    const emptyRooms = await db
      .select({ id: rooms.id, hostelId: rooms.hostelId, number: rooms.number })
      .from(rooms)
      .innerJoin(hostels, eq(rooms.hostelId, hostels.id))
      .innerJoin(beds, eq(beds.roomId, rooms.id))
      .where(eq(hostels.type, "boys"))
      .groupBy(rooms.id, rooms.hostelId, rooms.number)
      .having(
        sql`count(*) >= 2 and bool_and(not ${beds.isOccupied}) and not exists (select 1 from allocation a where a.room_id = ${rooms.id} and a.end_date is null)`,
      )
      .orderBy(asc(rooms.number))
      .limit(3);
    assert(emptyRooms.length === 3, "three empty boys' rooms exist");
    const [roomX, roomZ, roomW] = emptyRooms as [
      (typeof emptyRooms)[number],
      (typeof emptyRooms)[number],
      (typeof emptyRooms)[number],
    ];

    const bedsFor = async (roomId: string) =>
      db.select().from(beds).where(eq(beds.roomId, roomId)).orderBy(asc(beds.label));
    const [bedsX, bedsZ, bedsW] = await Promise.all([
      bedsFor(roomX.id),
      bedsFor(roomZ.id),
      bedsFor(roomW.id),
    ]);

    // Students living in last year's rooms: R1+R2 in X, R3+R4 in Z, R5 in W.
    await db.insert(user).values(
      STUDENTS.map((student, index) => ({
        id: student.id,
        name: `M7 Reallot ${index + 1}`,
        email: `m7r${index + 1}@vjti.ac.in`,
        emailVerified: true,
      })),
    );
    const profiles = await db
      .insert(studentProfiles)
      .values(
        STUDENTS.map((student, index) => ({
          userId: student.id,
          rollNumber: student.roll,
          branch: "Computer Engineering",
          admissionYear: 2024,
          studyYear: 3,
          gender: "male" as const,
          status: "resident" as const,
          cgpa: student.cgpa,
          phone: `900000010${index}`,
        })),
      )
      .returning();
    const profileOf = (userId: string) => profiles.find((profile) => profile.userId === userId)!;

    const placements = [
      { student: STUDENTS[0], room: roomX, bed: bedsX[0]! },
      { student: STUDENTS[1], room: roomX, bed: bedsX[1]! },
      { student: STUDENTS[2], room: roomZ, bed: bedsZ[0]! },
      { student: STUDENTS[3], room: roomZ, bed: bedsZ[1]! },
      { student: STUDENTS[4], room: roomW, bed: bedsW[0]! },
    ];
    for (const placement of placements) {
      const profile = profileOf(placement.student.id);
      await db.insert(allocations).values({
        studentId: profile.id,
        academicYearId: activeYear.id,
        hostelId: placement.room.hostelId,
        roomId: placement.room.id,
        bedId: placement.bed.id,
        startDate: "2026-07-01",
      });
      await db.update(beds).set({ isOccupied: true }).where(eq(beds.id, placement.bed.id));
      await db.insert(roomHistory).values({
        studentId: profile.id,
        hostelId: placement.room.hostelId,
        roomId: placement.room.id,
        fromDate: "2026-07-01",
        reason: "allocation",
      });
    }
    const allocationBefore = await db
      .select()
      .from(allocations)
      .where(eq(allocations.studentId, profileOf(STUDENTS[0].id).id))
      .limit(1);

    // The new academic year, made active, with an open registration window.
    const [newYear] = await db
      .insert(academicYears)
      .values({ label: TEST_YEAR, startsOn: "2041-07-01", endsOn: "2042-06-30", isActive: false })
      .returning();
    assert(newYear, "test year created");
    await db.insert(registrationWindows).values({
      academicYearId: newYear.id,
      registrationOpensAt: new Date(Date.now() - 86_400_000),
      registrationClosesAt: new Date(Date.now() + 86_400_000),
      feeOpensAt: new Date(Date.now() - 86_400_000),
      feeClosesAt: new Date(Date.now() + 86_400_000),
    });
    await db.update(academicYears).set({ isActive: false }).where(eq(academicYears.isActive, true));
    await db.update(academicYears).set({ isActive: true }).where(eq(academicYears.id, newYear.id));

    // R1–R4 apply this year (verified); R5 does not apply.
    const newApplications = await db
      .insert(applications)
      .values(
        STUDENTS.slice(0, 4).map((student) => ({
          studentId: profileOf(student.id).id,
          academicYearId: newYear.id,
          status: "verified" as const,
        })),
      )
      .returning();
    const r3Application = newApplications.find(
      (row) => row.studentId === profileOf(STUDENTS[2].id).id,
    )!;
    const boysHostels = await db
      .select({ id: hostels.id })
      .from(hostels)
      .where(eq(hostels.type, "boys"))
      .orderBy(asc(hostels.code));
    await db.insert(blockPreferences).values(
      boysHostels.map((hostel, index) => ({
        applicationId: r3Application.id,
        hostelId: hostel.id,
        rank: index + 1,
      })),
    );

    const caller = (index: number) =>
      createCaller({
        db,
        session: sessionFor(STUDENTS[index]!.id, `M7 Reallot ${index + 1}`, `m7r${index + 1}@vjti.ac.in`),
        headers: new Headers(),
      });
    const [r1, r2, r3, r4, r5] = [0, 1, 2, 3, 4].map(caller) as [
      ReturnType<typeof caller>,
      ReturnType<typeof caller>,
      ReturnType<typeof caller>,
      ReturnType<typeof caller>,
      ReturnType<typeof caller>,
    ];
    const allocator = createCaller({
      db,
      session: sessionFor(allocatorUser.id, allocatorUser.name, allocatorUser.email),
      headers: new Headers(),
    });
    const warden = createCaller({
      db,
      session: sessionFor(wardenA.id, wardenA.name, wardenA.email),
      headers: new Headers(),
    });

    const r5View = await r5.reallotment.mine();
    assert(r5View.carriedOver && r5View.room?.number === roomW.number, "R5 is carried over");

    // Carry-forward group for room X.
    await r1.groups.create({ carryForward: true });
    await expectFailure(
      () => r1.groups.addMember({ rollNumber: STUDENTS[2].roll }),
      "BAD_REQUEST",
      "non-roommate cannot join a carry-forward group",
    );
    await expectFailure(
      () => r1.reallotment.requestRetention(),
      "BAD_REQUEST",
      "all occupants must be in the group",
    );
    await r1.groups.addMember({ rollNumber: STUDENTS[1].roll });
    await expectFailure(
      () => r2.reallotment.requestRetention(),
      "FORBIDDEN",
      "only the leader requests",
    );
    await r1.reallotment.requestRetention();
    await expectFailure(
      () => r1.reallotment.requestRetention(),
      "BAD_REQUEST",
      "request is not repeatable",
    );

    // Carry-forward group for room Z (below the threshold).
    await r3.groups.create({ carryForward: true });
    await r3.groups.addMember({ rollNumber: STUDENTS[3].roll });
    await r3.reallotment.requestRetention();

    await expectFailure(
      () => warden.reallotment.updateSettings({ threshold: 7.5, vacateOn: null }),
      "FORBIDDEN",
      "warden cannot change re-allotment settings",
    );
    await allocator.reallotment.updateSettings({ threshold: 7.5, vacateOn: "2099-01-01" });

    const overview = await allocator.reallotment.overview();
    assert(overview.vacatedNow === 0, "future vacate date vacates nobody");
    const ourGroups = overview.groups.filter((group) =>
      group.members.some((member) => USER_IDS.some((id) => profileOf(id).id === member.studentId)),
    );
    assert(
      ourGroups.length === 2 && ourGroups.every((group) => group.status === "retention_requested"),
      "both requests are waiting",
    );

    // Ranklist generation decides carry-forward first.
    const generated = await allocator.ranklist.generate();
    assert(
      generated.retention.retained === 1 && generated.retention.denied === 1,
      `one retained and one denied (got ${JSON.stringify(generated.retention)})`,
    );
    assert(generated.count === 2, "only the denied group is ranked");

    const groupRows = await db
      .select()
      .from(allotmentGroups)
      .where(eq(allotmentGroups.academicYearId, newYear.id));
    const groupX = groupRows.find((group) => group.retainRoomId === roomX.id);
    const groupZ = groupRows.find((group) => group.retainRoomId === roomZ.id);
    assert(groupX?.status === "retained", "room X group retained");
    assert(groupZ?.status === "retention_denied", "room Z group denied");

    const [r1Allocation] = await db
      .select()
      .from(allocations)
      .where(
        and(eq(allocations.studentId, profileOf(STUDENTS[0].id).id), isNull(allocations.endDate)),
      );
    assert(
      r1Allocation?.id === allocationBefore[0]?.id &&
        r1Allocation?.academicYearId === newYear.id &&
        r1Allocation?.roomId === roomX.id,
      "retained allocation is re-stamped to the new year, same row and room",
    );
    assert(!(await r1.reallotment.mine()).carriedOver, "R1 is no longer carried over");

    await expectFailure(
      () => allocator.reallotment.decide({ groupId: groupX.id, approve: true }),
      "BAD_REQUEST",
      "retained group cannot be decided again",
    );

    // The denied group moves through a normal offer (D-120).
    await allocator.ranklist.publish();
    const issued = await allocator.offers.issue({ applicationId: r3Application.id });
    assert(issued.offers.length === 2, "one offer per group member");
    assert(issued.room.id !== roomZ.id, "offer is for a different room");

    for (const [student, studentCaller] of [
      [STUDENTS[2], r3],
      [STUDENTS[3], r4],
    ] as const) {
      const [offer] = await studentCaller.offers.mine();
      assert(offer?.status === "pending", `${student.id} has a pending offer`);
      await studentCaller.offers.accept({ offerId: offer.id });
      const active = await db
        .select()
        .from(allocations)
        .where(
          and(eq(allocations.studentId, profileOf(student.id).id), isNull(allocations.endDate)),
        );
      assert(
        active.length === 1 && active[0]!.academicYearId === newYear.id && active[0]!.roomId === issued.room.id,
        `${student.id} moved into the offered room`,
      );
      const [latest] = await db
        .select()
        .from(roomHistory)
        .where(eq(roomHistory.studentId, profileOf(student.id).id))
        .orderBy(desc(roomHistory.fromDate), desc(roomHistory.reason));
      const history = await db
        .select()
        .from(roomHistory)
        .where(eq(roomHistory.studentId, profileOf(student.id).id));
      assert(
        history.some((row) => row.reason === "moved" && row.toDate === null) &&
          history.some((row) => row.roomId === roomZ.id && row.toDate === todayISO()),
        `${student.id} room history records the move (${latest?.reason})`,
      );
    }
    const freedZ = await db.select().from(beds).where(eq(beds.roomId, roomZ.id));
    assert(freedZ.every((bed) => !bed.isOccupied), "old room Z beds are released");

    // Vacate date: refused before the date, then vacates only carried-over residents.
    await expectFailure(
      () => allocator.reallotment.runVacate(),
      "PRECONDITION_FAILED",
      "cannot vacate before the vacate date",
    );
    await allocator.reallotment.updateSettings({ threshold: 7.5, vacateOn: todayISO() });
    const testProfileIds = USER_IDS.map((id) => profileOf(id).id);
    const vacate = await runScheduledVacate(db, newYear.id, allocatorUser.id, {
      force: true,
      onlyStudentIds: testProfileIds,
    });
    assert(vacate.vacated === 1, `only R5 is vacated (got ${vacate.vacated})`);
    const stillActive = await db
      .select({ studentId: allocations.studentId })
      .from(allocations)
      .where(and(inArray(allocations.studentId, testProfileIds), isNull(allocations.endDate)));
    assert(stillActive.length === 4, "re-allotted residents keep their beds");
    const [bedW] = await db.select().from(beds).where(eq(beds.id, bedsW[0]!.id));
    assert(bedW && !bedW.isOccupied, "R5's bed is released");
    const [r5Profile] = await db
      .select({ status: studentProfiles.status })
      .from(studentProfiles)
      .where(eq(studentProfiles.id, profileOf(STUDENTS[4].id).id));
    assert(r5Profile?.status === "vacated", "R5 is marked vacated");

    console.log("M7 re-allotment smoke test passed", {
      retained: generated.retention.retained,
      denied: generated.retention.denied,
      movedTo: `${issued.hostel.code}-${issued.room.number}`,
      vacated: vacate.vacated,
    });
  } finally {
    await cleanup(originalYearId, previousThreshold);
    await db
      .delete(auditLogs)
      .where(
        and(
          gte(auditLogs.createdAt, started),
          inArray(auditLogs.action, [
            "group.create",
            "group.add_member",
            "retention.request",
            "retention.approve",
            "retention.deny",
            "reallotment.settings",
            "reallotment.vacate",
            "ranklist.generate",
            "ranklist.publish",
            "offer.issue",
            "offer.accept",
          ]),
        ),
      );
    await client.end({ timeout: 5 });
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
