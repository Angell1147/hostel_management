import "dotenv/config";
import { and, asc, eq, gte, inArray, like } from "drizzle-orm";
import { createCaller } from "@hostel/api";
import type { Session } from "@hostel/auth";
import { client, db } from "@hostel/db";
import {
  academicYears,
  allocations,
  attendanceNights,
  auditLogs,
  beds,
  complaints,
  hostels,
  notices,
  notifications,
  outpasses,
  rooms,
  staffLeaveRequests,
  studentProfiles,
  user,
} from "@hostel/db/schema";

// In-app notifications (D-125 … D-128) for a temporary Block A resident.

const STUDENT_ID = "m7n-student";
const STUDENT_EMAIL = "m7n.student@vjti.ac.in";
const MARKER = "M7 notify smoke";
const ABSENCE_DATES = ["2039-01-01", "2039-01-02", "2039-01-03"];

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

async function inbox(userId: string, since: Date) {
  return db
    .select()
    .from(notifications)
    .where(and(eq(notifications.userId, userId), gte(notifications.createdAt, since)))
    .orderBy(asc(notifications.createdAt));
}

async function main() {
  const started = new Date();
  let testBedId = "";
  let hostelAId = "";
  let staffIds: string[] = [];

  try {
    await db.delete(user).where(eq(user.id, STUDENT_ID));

    const staffRows = await db
      .select()
      .from(user)
      .where(
        inArray(user.email, [
          "warden.a@vjti.ac.in",
          "rector.a@vjti.ac.in",
          "accounts@vjti.ac.in",
          "admin@vjti.ac.in",
        ]),
      );
    const staffBy = (email: string) => staffRows.find((row) => row.email === email)!;
    const wardenUser = staffBy("warden.a@vjti.ac.in");
    const rectorUser = staffBy("rector.a@vjti.ac.in");
    const accountantUser = staffBy("accounts@vjti.ac.in");
    assert(wardenUser && rectorUser && accountantUser, "seeded staff exist");
    staffIds = staffRows.map((row) => row.id);

    const [hostelA] = await db.select().from(hostels).where(eq(hostels.code, "A")).limit(1);
    assert(hostelA, "Block A exists");
    hostelAId = hostelA.id;

    const existingNights = await db
      .select({ id: attendanceNights.id })
      .from(attendanceNights)
      .where(
        and(eq(attendanceNights.hostelId, hostelA.id), inArray(attendanceNights.date, ABSENCE_DATES)),
      );
    assert(existingNights.length === 0, "test attendance dates are unused");

    const [freeSlot] = await db
      .select({ room: rooms, bed: beds })
      .from(beds)
      .innerJoin(rooms, eq(beds.roomId, rooms.id))
      .where(and(eq(rooms.hostelId, hostelA.id), eq(beds.isOccupied, false)))
      .orderBy(asc(rooms.number), asc(beds.label))
      .limit(1);
    assert(freeSlot, "a free Block A bed exists");
    testBedId = freeSlot.bed.id;

    const [year] = await db
      .select({ id: academicYears.id })
      .from(academicYears)
      .where(eq(academicYears.isActive, true))
      .limit(1);
    assert(year, "active year exists");

    await db
      .insert(user)
      .values({ id: STUDENT_ID, name: "M7 Notify Student", email: STUDENT_EMAIL, emailVerified: true });
    const [profile] = await db
      .insert(studentProfiles)
      .values({
        userId: STUDENT_ID,
        rollNumber: "990000101",
        branch: "Information Technology",
        admissionYear: 2024,
        studyYear: 3,
        gender: "female",
        status: "resident",
        cgpa: "8.00",
        phone: "9000000201",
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

    const caller = (row: { id: string; name: string; email: string }) =>
      createCaller({ db, session: sessionFor(row.id, row.name, row.email), headers: new Headers() });
    const student = caller({ id: STUDENT_ID, name: "M7 Notify Student", email: STUDENT_EMAIL });
    const warden = caller(wardenUser);
    const rector = caller(rectorUser);

    // Outpass request → Warden; decision → student.
    const outpass = await student.security.outpass.create({
      destination: `${MARKER} home`,
      placeOfStay: "Home",
      reason: "Weekend",
      guardianName: "Guardian",
      guardianPhone: "9000000202",
      leaveAt: new Date(Date.now() + 3600_000),
      expectedReturnAt: new Date(Date.now() + 7200_000),
    });
    assert(
      (await inbox(wardenUser.id, started)).some((row) => row.title === "Outpass awaiting approval"),
      "warden told about the outpass",
    );
    await warden.security.outpass.decide({ outpassId: outpass.id, approve: true });
    assert(
      (await inbox(STUDENT_ID, started)).some((row) => row.title === "Outpass approved"),
      "student told the outpass was approved",
    );

    // Overdue → Warden exactly once.
    await db
      .update(outpasses)
      .set({ status: "out", expectedReturnAt: new Date(Date.now() - 60_000) })
      .where(eq(outpasses.id, outpass.id));
    await warden.security.outpass.list({});
    await warden.security.outpass.list({});
    const overdue = (await inbox(wardenUser.id, started)).filter(
      (row) => row.title === "Student overdue on return",
    );
    assert(overdue.length === 1, `overdue notified once (got ${overdue.length})`);

    // Anonymous complaint → Warden + Rector, with nothing identifying the author.
    await student.complaints.create({
      category: "hygiene",
      body: `${MARKER}: washroom on floor one needs cleaning`,
      deviceId: "m7n-device",
    });
    const complaintNotes = [
      ...(await inbox(wardenUser.id, started)),
      ...(await inbox(rectorUser.id, started)),
    ].filter((row) => row.category === "complaint");
    assert(complaintNotes.length === 2, "warden and rector told about the complaint");
    for (const note of complaintNotes) {
      const text = `${note.title} ${note.body ?? ""} ${note.link ?? ""}`;
      assert(
        !text.includes("M7 Notify Student") && !text.includes("990000101") && !text.includes(STUDENT_EMAIL),
        "complaint notification never identifies the author",
      );
    }

    // Maintenance request reply → its (identified) author.
    await new Promise((resolve) => setTimeout(resolve, 61_000)); // complaint cooldown (D-107)
    await student.complaints.create({
      category: "maintenance",
      body: `${MARKER}: ceiling fan in my room is not working`,
      deviceId: "m7n-device",
    });
    const [maintenance] = await db
      .select({ id: complaints.id })
      .from(complaints)
      .where(and(like(complaints.body, `${MARKER}: ceiling%`), eq(complaints.authorId, STUDENT_ID)))
      .limit(1);
    assert(maintenance, "maintenance request stored with author");
    await warden.complaints.reply({ complaintId: maintenance.id, body: "Electrician tomorrow" });
    assert(
      (await inbox(STUDENT_ID, started)).some((row) => row.title === "Reply on your maintenance request"),
      "student told about the reply",
    );

    // Notices: live → residents now; scheduled → when due (once); edit → re-notify.
    const live = await rector.notices.create({
      scope: "hostel",
      hostelId: hostelA.id,
      title: `${MARKER} water cut`,
      body: "Water supply off 10-12 tomorrow.",
    });
    assert(
      (await inbox(STUDENT_ID, started)).some((row) => row.title === `New notice: ${MARKER} water cut`),
      "resident told about the live notice",
    );
    assert(
      !(await inbox(rectorUser.id, started)).some((row) => row.category === "notice"),
      "author is not notified of their own notice",
    );
    const scheduled = await rector.notices.create({
      scope: "hostel",
      hostelId: hostelA.id,
      title: `${MARKER} later`,
      body: "Scheduled notice body.",
      publishAt: new Date(Date.now() + 86_400_000),
    });
    assert(
      !(await inbox(STUDENT_ID, started)).some((row) => row.title.includes(`${MARKER} later`)),
      "scheduled notice is not announced early",
    );
    await db
      .update(notices)
      .set({ publishAt: new Date(Date.now() - 1000) })
      .where(eq(notices.id, scheduled.id));
    await student.notifications.unreadCount();
    await student.notifications.unreadCount();
    const scheduledNotes = (await inbox(STUDENT_ID, started)).filter((row) =>
      row.title.includes(`${MARKER} later`),
    );
    assert(scheduledNotes.length === 1, `due notice announced once (got ${scheduledNotes.length})`);
    await rector.notices.update({ noticeId: live.id, body: "Water supply off 11-12 tomorrow." });
    assert(
      (await inbox(STUDENT_ID, started)).some((row) => row.title === `Notice updated: ${MARKER} water cut`),
      "edit re-notifies residents",
    );

    // Three absences in a row → Warden once, on the third night.
    for (const [index, date] of ABSENCE_DATES.entries()) {
      await warden.security.attendance.save({
        date,
        hostelId: hostelA.id,
        records: [{ studentId: profile.id, status: "absent" }],
      });
      const flags = (await inbox(wardenUser.id, started)).filter((row) => row.category === "attendance");
      assert(flags.length === (index === 2 ? 1 : 0), `absence flag after night ${index + 1}`);
    }

    // Staff leave → Rector; decision → the requester.
    const leave = await warden.security.staffLeave.create({
      fromDate: "2039-02-01",
      toDate: "2039-02-02",
      reason: MARKER,
    });
    assert(
      (await inbox(rectorUser.id, started)).some((row) => row.title === "Staff leave awaiting approval"),
      "rector told about staff leave",
    );
    await rector.security.staffLeave.decide({ requestId: leave.id, approve: true });
    assert(
      (await inbox(wardenUser.id, started)).some((row) => row.title === "Leave approved"),
      "warden told the leave was approved",
    );

    // Fee proof upload → Accountant.
    await student.students.addDocument({ type: "fee_proof", fileUrl: "https://example.com/proof.pdf" });
    assert(
      (await inbox(accountantUser.id, started)).some((row) => row.title === "Document awaiting verification"),
      "accountant told about the fee proof",
    );

    // Bell API: count, paging, mark read, 90-day purge.
    const before = await student.notifications.unreadCount();
    assert(before.count >= 5, `student has unread notifications (${before.count})`);
    const firstPage = await student.notifications.list({ pageSize: 5 });
    assert(firstPage.rows.length === 5 && firstPage.total === before.count, "paging");
    await student.notifications.markRead({ id: firstPage.rows[0]!.id });
    assert((await student.notifications.unreadCount()).count === before.count - 1, "mark one read");
    const unreadOnly = await student.notifications.list({ unreadOnly: true, pageSize: 50 });
    assert(unreadOnly.rows.every((row) => row.readAt === null), "unread filter");
    await student.notifications.markAllRead();
    assert((await student.notifications.unreadCount()).count === 0, "mark all read");
    await db.insert(notifications).values({
      userId: STUDENT_ID,
      category: "notice",
      title: `${MARKER} ancient`,
      createdAt: new Date(Date.now() - 100 * 86_400_000),
    });
    await student.notifications.list({});
    const ancient = await db
      .select({ id: notifications.id })
      .from(notifications)
      .where(and(eq(notifications.userId, STUDENT_ID), eq(notifications.title, `${MARKER} ancient`)));
    assert(ancient.length === 0, "notifications older than 90 days are purged");

    // Someone else's notification can't be marked read.
    const [wardenNote] = await inbox(wardenUser.id, started);
    await student.notifications.markRead({ id: wardenNote!.id });
    const [stillUnread] = await db
      .select({ readAt: notifications.readAt })
      .from(notifications)
      .where(eq(notifications.id, wardenNote!.id));
    assert(stillUnread?.readAt === null, "cannot mark another user's notification");

    console.log("M7 notifications smoke test passed", {
      studentNotifications: firstPage.total,
      wardenNotifications: (await inbox(wardenUser.id, started)).length,
    });
  } finally {
    if (testBedId) await db.update(beds).set({ isOccupied: false }).where(eq(beds.id, testBedId));
    await db.delete(user).where(eq(user.id, STUDENT_ID));
    await db.delete(complaints).where(like(complaints.body, `${MARKER}%`));
    await db.delete(notices).where(like(notices.title, `${MARKER}%`));
    await db.delete(staffLeaveRequests).where(eq(staffLeaveRequests.reason, MARKER));
    if (hostelAId) {
      await db
        .delete(attendanceNights)
        .where(
          and(eq(attendanceNights.hostelId, hostelAId), inArray(attendanceNights.date, ABSENCE_DATES)),
        );
    }
    if (staffIds.length > 0) {
      await db
        .delete(notifications)
        .where(and(inArray(notifications.userId, staffIds), gte(notifications.createdAt, started)));
    }
    await db
      .delete(auditLogs)
      .where(
        and(
          gte(auditLogs.createdAt, started),
          inArray(auditLogs.action, [
            "outpass.create",
            "outpass.approve",
            "complaint.create",
            "complaint.reply",
            "notice.create",
            "notice.update",
            "attendance.save",
            "staff_leave.create",
            "staff_leave.approve",
            "document.add",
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
