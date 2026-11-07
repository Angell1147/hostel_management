import "dotenv/config";
import { and, asc, eq, gte, inArray } from "drizzle-orm";
import { createCaller } from "@hostel/api";
import { client, db } from "@hostel/db";
import type { Session } from "@hostel/auth";
import {
  academicYears,
  allocations,
  attendanceNights,
  auditLogs,
  beds,
  hostels,
  roleAssignments,
  rooms,
  staffLeaveRequests,
  studentProfiles,
  user,
  visitorLogs,
} from "@hostel/db/schema";

const TEST_STUDENT_ID = "m4-smoke-student";
const TEST_WARDEN_ID = "m4-smoke-warden";
const TEST_STUDENT_EMAIL = "m4.smoke@vjti.ac.in";
const TEST_WARDEN_EMAIL = "m4.warden@vjti.ac.in";
const TEST_ROLL = "M4SMOKE01";
const TEST_DATE = "2031-01-15";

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

async function expectFailure(
  fn: () => Promise<unknown>,
  code: string,
  label: string,
) {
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
  const started = new Date();
  let testBedId = "";
  let nightId = "";
  let visitorId = "";
  const leaveIds: string[] = [];

  try {
    await db.delete(user).where(inArray(user.id, [TEST_STUDENT_ID, TEST_WARDEN_ID]));

    const [hostel] = await db
      .select()
      .from(hostels)
      .where(eq(hostels.code, "C"))
      .limit(1);
    assert(hostel, "Block C exists");

    const [bed] = await db
      .select({ id: beds.id, roomId: beds.roomId })
      .from(beds)
      .innerJoin(rooms, eq(beds.roomId, rooms.id))
      .where(and(eq(rooms.hostelId, hostel.id), eq(beds.isOccupied, false)))
      .orderBy(asc(beds.label))
      .limit(1);
    assert(bed, "a free Block C bed exists");
    testBedId = bed.id;

    const [year] = await db
      .select({ id: academicYears.id })
      .from(academicYears)
      .where(eq(academicYears.isActive, true))
      .limit(1);
    assert(year, "active academic year exists");

    const [watchman] = await db
      .select()
      .from(user)
      .where(eq(user.email, "watchman.c@vjti.ac.in"))
      .limit(1);
    const [rector] = await db
      .select()
      .from(user)
      .where(eq(user.email, "rector.a@vjti.ac.in"))
      .limit(1);
    const [admin] = await db
      .select()
      .from(user)
      .where(eq(user.email, "admin@vjti.ac.in"))
      .limit(1);
    assert(watchman && rector && admin, "seeded watchman/rector/admin exist");

    await db.insert(user).values([
      {
        id: TEST_STUDENT_ID,
        name: "M4 Smoke Student",
        email: TEST_STUDENT_EMAIL,
        emailVerified: true,
      },
      {
        id: TEST_WARDEN_ID,
        name: "M4 Smoke Warden",
        email: TEST_WARDEN_EMAIL,
        emailVerified: true,
      },
    ]);
    await db.insert(roleAssignments).values({
      userId: TEST_WARDEN_ID,
      role: "warden",
      hostelId: hostel.id,
    });

    const [profile] = await db
      .insert(studentProfiles)
      .values({
        userId: TEST_STUDENT_ID,
        rollNumber: TEST_ROLL,
        branch: "Computer Engineering",
        admissionYear: 2025,
        studyYear: 2,
        gender: "male",
        status: "resident",
        cgpa: "8.50",
        phone: "9000000004",
      })
      .returning();
    assert(profile, "test profile inserted");

    await db.update(beds).set({ isOccupied: true }).where(eq(beds.id, bed.id));
    await db.insert(allocations).values({
      studentId: profile.id,
      academicYearId: year.id,
      hostelId: hostel.id,
      roomId: bed.roomId,
      bedId: bed.id,
      startDate: new Date().toLocaleDateString("en-CA"),
    });

    const student = createCaller({
      db,
      session: sessionFor(TEST_STUDENT_ID, "M4 Smoke Student", TEST_STUDENT_EMAIL),
      headers: new Headers(),
    });
    const warden = createCaller({
      db,
      session: sessionFor(TEST_WARDEN_ID, "M4 Smoke Warden", TEST_WARDEN_EMAIL),
      headers: new Headers(),
    });
    const watchmanCaller = createCaller({
      db,
      session: sessionFor(watchman.id, watchman.name, watchman.email),
      headers: new Headers(),
    });
    const rectorCaller = createCaller({
      db,
      session: sessionFor(rector.id, rector.name, rector.email),
      headers: new Headers(),
    });
    const adminCaller = createCaller({
      db,
      session: sessionFor(admin.id, admin.name, admin.email),
      headers: new Headers(),
    });

    await expectFailure(
      () =>
        student.security.attendance.save({
          date: TEST_DATE,
          hostelId: hostel.id,
          records: [{ studentId: profile.id, status: "present" }],
        }),
      "FORBIDDEN",
      "student cannot save attendance",
    );

    const pass = await student.security.outpass.create({
      destination: "Pune",
      placeOfStay: "Family home",
      reason: "Weekend visit",
      guardianName: "Smoke Guardian",
      guardianPhone: "9876543210",
      leaveAt: new Date(`${TEST_DATE}T12:00:00+05:30`),
      expectedReturnAt: new Date("2031-01-16T12:00:00+05:30"),
    });
    assert(pass.status === "pending", "outpass starts pending");

    const pending = await warden.security.outpass.list({ status: "pending" });
    assert(
      pending.some((row) => row.id === pass.id),
      "warden sees pending outpass",
    );

    await expectFailure(
      () =>
        watchmanCaller.security.outpass.decide({
          outpassId: pass.id,
          approve: true,
        }),
      "FORBIDDEN",
      "watchman cannot approve without delegation",
    );

    const approved = await warden.security.outpass.decide({
      outpassId: pass.id,
      approve: true,
      remark: "Approved for the weekend",
    });
    assert(approved.status === "approved", "warden approves outpass");

    const board = await warden.security.attendance.board({
      date: TEST_DATE,
      hostelId: hostel.id,
    });
    const boardStudent = board.hostels
      .flatMap((row) => row.students)
      .find((row) => row.studentId === profile.id);
    assert(boardStudent?.status === "on_out", "board auto-marks approved outpass on out");

    const night = await warden.security.attendance.save({
      date: TEST_DATE,
      hostelId: hostel.id,
      records: [{ studentId: profile.id, status: "on_out" }],
    });
    nightId = night.id;

    const outScan = await watchmanCaller.security.outpass.scan({ token: pass.qrToken });
    assert(outScan.direction === "out", "first scan records OUT");
    assert(outScan.outpass?.status === "out", "outpass status is out");

    const returnScan = await watchmanCaller.security.outpass.scan({ token: pass.qrToken });
    assert(returnScan.direction === "in", "second scan records RETURN");
    assert(returnScan.outpass?.status === "returned", "outpass closes as returned");

    const zones = await watchmanCaller.security.visitor.zones();
    const zoneC = zones.find((zone) => zone.code === "C");
    assert(zoneC, "watchman C has zone C");

    const hostSearch = await watchmanCaller.security.visitor.hostSearch({
      query: TEST_ROLL,
      zoneId: zoneC.id,
    });
    assert(
      hostSearch.some((row) => row.studentId === profile.id),
      "watchman can find host resident",
    );

    const visitor = await watchmanCaller.security.visitor.create({
      zoneId: zoneC.id,
      name: "Smoke Visitor",
      phone: "9123456780",
      idProofNumber: "AADHAAR-SMOKE-1",
      hostStudentId: profile.id,
      purpose: "Family visit",
    });
    visitorId = visitor.id;

    const inside = await watchmanCaller.security.visitor.inside();
    assert(
      inside.some((row) => row.id === visitor.id),
      "visitor appears inside",
    );

    const checkedOut = await watchmanCaller.security.visitor.checkout({
      visitorId: visitor.id,
    });
    assert(checkedOut.outAt, "visitor checked out");

    const staffLeave = await watchmanCaller.security.staffLeave.create({
      fromDate: "2031-02-01",
      toDate: "2031-02-02",
      reason: "Family function",
    });
    leaveIds.push(staffLeave.id);
    assert(staffLeave.level === 1, "watchman leave is level 1");

    const rectorQueue = await rectorCaller.security.staffLeave.list({ status: "pending" });
    assert(
      rectorQueue.some((row) => row.id === staffLeave.id),
      "rector sees level 1 request",
    );
    const approvedLeave = await rectorCaller.security.staffLeave.decide({
      requestId: staffLeave.id,
      approve: true,
    });
    assert(approvedLeave.status === "approved", "rector approves level 1 leave");

    const rectorLeave = await rectorCaller.security.staffLeave.create({
      fromDate: "2031-03-01",
      toDate: "2031-03-02",
      reason: "Personal",
    });
    leaveIds.push(rectorLeave.id);
    assert(rectorLeave.level === 2, "rector leave is level 2");

    await expectFailure(
      () =>
        rectorCaller.security.staffLeave.decide({
          requestId: rectorLeave.id,
          approve: true,
        }),
      "FORBIDDEN",
      "rector cannot approve level 2 leave",
    );

    const adminLeave = await adminCaller.security.staffLeave.decide({
      requestId: rectorLeave.id,
      approve: true,
    });
    assert(adminLeave.status === "approved", "admin approves level 2 leave");

    const secondPass = await student.security.outpass.create({
      destination: "Mumbai",
      placeOfStay: "Aunt's home",
      reason: "Family event",
      guardianName: "Smoke Guardian",
      guardianPhone: "9876543210",
      leaveAt: new Date(Date.now() + 3600_000),
      expectedReturnAt: new Date(Date.now() + 2 * 3600_000),
    });
    const delegation = await warden.security.outpass.createDelegation({
      delegateId: watchman.id,
      startsAt: new Date(Date.now() - 3600_000),
      endsAt: new Date(Date.now() + 3600_000),
    });
    const delegatedApproval = await watchmanCaller.security.outpass.decide({
      outpassId: secondPass.id,
      approve: true,
      remark: "Delegated approval",
    });
    assert(
      delegatedApproval.status === "approved",
      "delegated watchman approves outpass",
    );
    await warden.security.outpass.removeDelegation({ delegationId: delegation.id });

    await watchmanCaller.security.outpass.scan({ token: secondPass.qrToken });
    const secondReturn = await watchmanCaller.security.outpass.scan({
      token: secondPass.qrToken,
    });
    assert(secondReturn.outpass?.status === "returned", "second outpass closed");

    const overduePass = await student.security.outpass.create({
      destination: "Nashik",
      placeOfStay: "Relative home",
      reason: "Late return test",
      guardianName: "Smoke Guardian",
      guardianPhone: "9876543210",
      leaveAt: new Date(Date.now() - 2 * 3600_000),
      expectedReturnAt: new Date(Date.now() - 3600_000),
    });
    await warden.security.outpass.decide({
      outpassId: overduePass.id,
      approve: true,
    });
    await watchmanCaller.security.outpass.scan({ token: overduePass.qrToken });
    const overdue = await warden.security.outpass.overdue();
    assert(
      overdue.some((row) => row.id === overduePass.id && row.status === "overdue"),
      "overdue outpass is flagged",
    );
    const overdueReturn = await watchmanCaller.security.outpass.scan({
      token: overduePass.qrToken,
    });
    assert(overdueReturn.outpass?.status === "returned", "overdue pass can still return");

    console.log("M4 smoke test passed", {
      outpass: returnScan.outpass?.status,
      attendance: boardStudent.status,
      visitor: checkedOut.outAt ? "checked-out" : "inside",
      staffLeave: approvedLeave.status,
      delegatedApproval: delegatedApproval.status,
      overdue: overdue.find((row) => row.id === overduePass.id)?.status,
    });
  } finally {
    if (nightId) {
      await db.delete(attendanceNights).where(eq(attendanceNights.id, nightId));
    }
    if (visitorId) {
      await db.delete(visitorLogs).where(eq(visitorLogs.id, visitorId));
    }
    if (leaveIds.length > 0) {
      await db.delete(staffLeaveRequests).where(inArray(staffLeaveRequests.id, leaveIds));
    }
    await db.delete(user).where(inArray(user.id, [TEST_STUDENT_ID, TEST_WARDEN_ID]));
    if (testBedId) {
      await db.update(beds).set({ isOccupied: false }).where(eq(beds.id, testBedId));
    }
    await db
      .delete(auditLogs)
      .where(
        and(
          gte(auditLogs.createdAt, started),
          inArray(auditLogs.action, [
            "outpass.create",
            "outpass.approve",
            "outpass.reject",
            "outpass.out",
            "outpass.in",
            "outpass.delegate",
            "outpass.delegate.remove",
            "attendance.save",
            "visitor.in",
            "visitor.out",
            "staff_leave.create",
            "staff_leave.approve",
            "staff_leave.reject",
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
