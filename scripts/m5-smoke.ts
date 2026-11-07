import "dotenv/config";
import { and, asc, eq, gte, inArray, isNull, like } from "drizzle-orm";
import { createCaller } from "@hostel/api";
import { client, db } from "@hostel/db";
import type { Session } from "@hostel/auth";
import {
  academicYears,
  allocations,
  auditLogs,
  beds,
  complaintTrackingCodes,
  complaints,
  hostels,
  messes,
  noticeReads,
  notices,
  rooms,
  settings,
  studentProfiles,
  subscriptions,
  user,
} from "@hostel/db/schema";

const TEST_STUDENT_ID = "m5-smoke-student";
const TEST_ANON_ID = "m5-smoke-anon";
const TEST_STUDENT_EMAIL = "m5.smoke@vjti.ac.in";
const TEST_ANON_EMAIL = "m5.anon@vjti.ac.in";
const TEST_ROLL = "M5SMOKE01";
const BODY_PREFIX = "M5 smoke";
const TITLE_PREFIX = "M5 smoke";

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

function istDate() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

async function main() {
  const started = new Date();
  let testBedId = "";
  let originalCurfew: { weekday: string; weekend: string } | null = null;
  const complaintCodes: string[] = [];
  const noticeIds: string[] = [];

  try {
    await db.delete(complaints).where(like(complaints.body, `${BODY_PREFIX}%`));
    await db.delete(notices).where(like(notices.title, `${TITLE_PREFIX}%`));
    await db.delete(user).where(inArray(user.id, [TEST_STUDENT_ID, TEST_ANON_ID]));

    const [hostelA] = await db.select().from(hostels).where(eq(hostels.code, "A")).limit(1);
    const [hostelC] = await db.select().from(hostels).where(eq(hostels.code, "C")).limit(1);
    const [mess1] = await db.select().from(messes).where(eq(messes.code, "M1")).limit(1);
    const [mess2] = await db.select().from(messes).where(eq(messes.code, "M2")).limit(1);
    assert(hostelA && hostelC && mess1 && mess2, "seeded hostels A/C and messes M1/M2 exist");

    const [bed] = await db
      .select({ id: beds.id, roomId: beds.roomId })
      .from(beds)
      .innerJoin(rooms, eq(beds.roomId, rooms.id))
      .where(and(eq(rooms.hostelId, hostelA.id), eq(beds.isOccupied, false)))
      .orderBy(asc(beds.label))
      .limit(1);
    assert(bed, "a free Block A bed exists");
    testBedId = bed.id;

    const [year] = await db
      .select({ id: academicYears.id })
      .from(academicYears)
      .where(eq(academicYears.isActive, true))
      .limit(1);
    assert(year, "active academic year exists");

    const [admin] = await db.select().from(user).where(eq(user.email, "admin@vjti.ac.in")).limit(1);
    const [rectorA] = await db
      .select()
      .from(user)
      .where(eq(user.email, "rector.a@vjti.ac.in"))
      .limit(1);
    const [wardenA] = await db
      .select()
      .from(user)
      .where(eq(user.email, "warden.a@vjti.ac.in"))
      .limit(1);
    const [messManager1] = await db
      .select()
      .from(user)
      .where(eq(user.email, "mess1@vjti.ac.in"))
      .limit(1);
    assert(admin && rectorA && wardenA && messManager1, "seeded staff accounts exist");

    await db.insert(user).values([
      {
        id: TEST_STUDENT_ID,
        name: "M5 Smoke Student",
        email: TEST_STUDENT_EMAIL,
        emailVerified: true,
      },
      {
        id: TEST_ANON_ID,
        name: "M5 Smoke Anonymous",
        email: TEST_ANON_EMAIL,
        emailVerified: true,
      },
    ]);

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
        phone: "9000000005",
      })
      .returning();
    assert(profile, "test profile inserted");

    await db.update(beds).set({ isOccupied: true }).where(eq(beds.id, bed.id));
    await db.insert(allocations).values({
      studentId: profile.id,
      academicYearId: year.id,
      hostelId: hostelA.id,
      roomId: bed.roomId,
      bedId: bed.id,
      startDate: istDate(),
    });
    const month = istDate().slice(0, 7);
    await db.insert(subscriptions).values({
      userId: TEST_STUDENT_ID,
      messId: mess1.id,
      month,
    });

    const student = createCaller({
      db,
      session: sessionFor(TEST_STUDENT_ID, "M5 Smoke Student", TEST_STUDENT_EMAIL),
      headers: new Headers(),
    });
    const anon = createCaller({
      db,
      session: sessionFor(TEST_ANON_ID, "M5 Smoke Anonymous", TEST_ANON_EMAIL),
      headers: new Headers(),
    });
    const adminCaller = createCaller({
      db,
      session: sessionFor(admin.id, admin.name, admin.email),
      headers: new Headers(),
    });
    const rectorCaller = createCaller({
      db,
      session: sessionFor(rectorA.id, rectorA.name, rectorA.email),
      headers: new Headers(),
    });
    const wardenCaller = createCaller({
      db,
      session: sessionFor(wardenA.id, wardenA.name, wardenA.email),
      headers: new Headers(),
    });
    const messManagerCaller = createCaller({
      db,
      session: sessionFor(messManager1.id, messManager1.name, messManager1.email),
      headers: new Headers(),
    });

    const collegeNotice = await adminCaller.notices.create({
      scope: "college",
      category: "general",
      title: `${TITLE_PREFIX} college notice`,
      body: "The college office will remain open late this Friday.",
      pinned: true,
      publishAt: new Date(Date.now() - 60_000),
      attachments: [
        {
          fileUrl: "https://example.com/m5-college.pdf",
          fileName: "m5-college.pdf",
          mimeType: "application/pdf",
          sizeBytes: 1024,
        },
      ],
    });
    noticeIds.push(collegeNotice.id);

    const hostelNotice = await rectorCaller.notices.create({
      scope: "hostel",
      hostelId: hostelA.id,
      category: "urgent",
      title: `${TITLE_PREFIX} hostel notice`,
      body: "Water supply maintenance in Block A tomorrow morning.",
      publishAt: new Date(Date.now() - 30_000),
    });
    noticeIds.push(hostelNotice.id);

    const messNotice = await messManagerCaller.notices.create({
      scope: "mess",
      messId: mess1.id,
      category: "mess",
      title: `${TITLE_PREFIX} mess notice`,
      body: "Special dinner menu this Sunday evening.",
      publishAt: new Date(Date.now() - 20_000),
    });
    noticeIds.push(messNotice.id);

    const futureNotice = await adminCaller.notices.create({
      scope: "college",
      category: "general",
      title: `${TITLE_PREFIX} future notice`,
      body: "This notice must stay hidden until its publish time.",
      publishAt: new Date(Date.now() + 24 * 3600_000),
    });
    noticeIds.push(futureNotice.id);

    const expiredNotice = await adminCaller.notices.create({
      scope: "college",
      category: "general",
      title: `${TITLE_PREFIX} expired notice`,
      body: "This notice is already expired and must stay hidden.",
      publishAt: new Date(Date.now() - 2 * 24 * 3600_000),
      expiresAt: new Date(Date.now() - 24 * 3600_000),
    });
    noticeIds.push(expiredNotice.id);

    await expectFailure(
      () =>
        wardenCaller.notices.create({
          scope: "hostel",
          hostelId: hostelC.id,
          category: "general",
          title: `${TITLE_PREFIX} wrong hostel`,
          body: "Warden A must not publish for Block C.",
        }),
      "FORBIDDEN",
      "warden cannot publish for another hostel",
    );
    await expectFailure(
      () =>
        wardenCaller.notices.create({
          scope: "college",
          category: "general",
          title: `${TITLE_PREFIX} wrong scope`,
          body: "Only the administrator publishes college notices.",
        }),
      "FORBIDDEN",
      "warden cannot publish college notices",
    );
    await expectFailure(
      () =>
        messManagerCaller.notices.create({
          scope: "mess",
          messId: mess2.id,
          category: "mess",
          title: `${TITLE_PREFIX} wrong mess`,
          body: "Mess manager M1 must not publish for M2.",
        }),
      "FORBIDDEN",
      "mess manager cannot publish for another mess",
    );
    await expectFailure(
      () =>
        student.notices.create({
          scope: "college",
          category: "general",
          title: `${TITLE_PREFIX} student notice`,
          body: "Students cannot publish notices.",
        }),
      "FORBIDDEN",
      "student cannot publish notices",
    );

    const studentList = await student.notices.list();
    const studentIds = new Set(studentList.map((row) => row.id));
    assert(studentIds.has(collegeNotice.id), "student sees college notice");
    assert(studentIds.has(hostelNotice.id), "student sees allocated hostel notice");
    assert(studentIds.has(messNotice.id), "student sees subscribed mess notice");
    assert(!studentIds.has(futureNotice.id), "future notice is hidden");
    assert(!studentIds.has(expiredNotice.id), "expired notice is hidden");
    assert(
      studentList.find((row) => row.id === collegeNotice.id)?.attachments.length === 1,
      "notice attachment is returned",
    );

    const unreadBefore = await student.notices.unreadCount();
    assert(unreadBefore >= 3, "student has at least three unread notices");
    await student.notices.markRead({ noticeId: collegeNotice.id });
    const unreadAfterOne = await student.notices.unreadCount();
    assert(unreadAfterOne === unreadBefore - 1, "markRead reduces unread count");
    const marked = await student.notices.markAllRead();
    assert(marked.marked >= 3, "markAllRead marks visible notices");
    assert((await student.notices.unreadCount()) === 0, "all visible notices are read");
    const readRows = await db
      .select({ id: noticeReads.id })
      .from(noticeReads)
      .where(
        and(
          eq(noticeReads.userId, TEST_STUDENT_ID),
          eq(noticeReads.noticeId, collegeNotice.id),
        ),
      );
    assert(readRows.length === 1, "passive read receipt was stored once");

    const wardenManage = await wardenCaller.notices.manageList({ archived: false });
    assert(
      wardenManage.some((row) => row.id === hostelNotice.id),
      "warden manages own hostel notice",
    );
    assert(
      !wardenManage.some((row) => row.id === collegeNotice.id),
      "warden cannot manage college notices",
    );

    const updated = await adminCaller.notices.update({
      noticeId: collegeNotice.id,
      title: `${TITLE_PREFIX} college notice edited`,
      body: "The college office will remain open late this Friday and Saturday.",
      attachments: [
        {
          fileUrl: "https://example.com/m5-college-v2.pdf",
          fileName: "m5-college-v2.pdf",
          mimeType: "application/pdf",
          sizeBytes: 2048,
        },
      ],
    });
    assert(updated.editedAt, "notice records edited timestamp");
    assert(
      (await student.notices.unreadCount()) >= 1,
      "editing a published notice re-notifies readers",
    );
    const afterEdit = await student.notices.list();
    const editedNotice = afterEdit.find((row) => row.id === collegeNotice.id);
    assert(editedNotice?.title.endsWith("edited"), "student sees updated title");
    assert(
      editedNotice?.attachments.length === 1 &&
        editedNotice.attachments[0]?.fileName === "m5-college-v2.pdf",
      "notice attachments were replaced",
    );

    await adminCaller.notices.archive({ noticeId: collegeNotice.id });
    assert(
      !(await student.notices.list()).some((row) => row.id === collegeNotice.id),
      "archived notice disappears from student list",
    );
    const archived = await adminCaller.notices.manageList({ archived: true });
    assert(
      archived.some((row) => row.id === collegeNotice.id),
      "archived notice appears in manager archive",
    );
    await adminCaller.notices.restore({ noticeId: collegeNotice.id });
    assert(
      (await student.notices.list()).some((row) => row.id === collegeNotice.id),
      "restored notice returns to student list",
    );

    const anonComplaint = await anon.complaints.create({
      category: "mess",
      body: `${BODY_PREFIX} anonymous complaint about repeated delays at dinner service.`,
      deviceId: "m5-smoke-device-anon",
      attachments: [
        {
          fileUrl: "https://example.com/m5-complaint.jpg",
          fileName: "m5-complaint.jpg",
          mimeType: "image/jpeg",
          sizeBytes: 4096,
        },
      ],
    });
    complaintCodes.push(anonComplaint.code);
    assert(anonComplaint.identified === false, "mess complaint is anonymous");
    assert(anonComplaint.code.length === 10, "tracking code has expected length");

    const maintenance = await student.complaints.create({
      category: "maintenance",
      body: `${BODY_PREFIX} maintenance complaint about a leaking tap in the washroom.`,
      deviceId: "m5-smoke-device-student",
    });
    complaintCodes.push(maintenance.code);
    assert(maintenance.identified === true, "maintenance complaint is identified");

    await expectFailure(
      () =>
        student.complaints.create({
          category: "hygiene",
          body: `${BODY_PREFIX} duplicate rate limit complaint should be rejected immediately.`,
          deviceId: "m5-smoke-device-student",
        }),
      "TOO_MANY_REQUESTS",
      "complaint rate limit blocks immediate resubmission",
    );

    const trackedAnon = await anon.complaints.track({ code: anonComplaint.code });
    assert(trackedAnon.status === "open", "new complaint is open");
    assert(trackedAnon.body.includes("anonymous complaint"), "tracking returns complaint body");
    assert(trackedAnon.attachments.length === 1, "tracking returns attachments");

    const trackedMaintenance = await student.complaints.track({ code: maintenance.code });
    assert(
      trackedMaintenance.roomNumber && trackedMaintenance.hostelCode === "A",
      "maintenance tracking includes room and hostel",
    );

    const staffList = await wardenCaller.complaints.list({});
    const anonRow = staffList.find((row) => row.body.includes("anonymous complaint"));
    assert(anonRow && anonRow.authorName === null, "staff cannot identify anonymous complaint");
    const maintenanceRow = staffList.find((row) => row.body.includes("leaking tap"));
    assert(
      maintenanceRow?.authorName === "M5 Smoke Student" &&
        maintenanceRow.roomNumber === trackedMaintenance.roomNumber,
      "staff sees identified maintenance author and room",
    );

    await expectFailure(
      () => student.complaints.list({}),
      "FORBIDDEN",
      "student cannot access staff complaint list",
    );

    await wardenCaller.complaints.reply({
      complaintId: anonRow.id,
      body: "Mess timing is being reviewed with the manager.",
    });
    const detailAfterReply = await wardenCaller.complaints.detail({ complaintId: anonRow.id });
    assert(detailAfterReply.status === "in_progress", "staff reply moves complaint in progress");
    assert(detailAfterReply.replies.length === 1, "staff reply is stored");

    await wardenCaller.complaints.updateStatus({
      complaintId: anonRow.id,
      status: "closed",
      closeReason: "Resolved after mess timing review.",
    });
    const trackedClosed = await anon.complaints.track({ code: anonComplaint.code });
    assert(trackedClosed.status === "closed", "tracking shows closed status");
    assert(
      trackedClosed.closeReason === "Resolved after mess timing review.",
      "tracking shows close reason",
    );
    assert(trackedClosed.replies.length === 1, "tracking shows staff reply");

    const messFeedback = await student.complaints.feedbackCreate({
      target: "mess",
      meal: "lunch",
      rating: 5,
      comment: "Good food today.",
      date: istDate(),
    });
    assert(messFeedback.rating === 5, "mess feedback submitted");
    await expectFailure(
      () =>
        student.complaints.feedbackCreate({
          target: "mess",
          meal: "lunch",
          rating: 3,
          date: istDate(),
        }),
      "CONFLICT",
      "duplicate meal feedback is rejected",
    );
    const serviceFeedback = await student.complaints.feedbackCreate({
      target: "hostel_service",
      rating: 4,
      comment: "Housekeeping was prompt.",
      date: istDate(),
    });
    assert(serviceFeedback.target === "hostel_service", "hostel-service feedback submitted");

    const mine = await student.complaints.feedbackMine();
    assert(mine.length >= 2, "student sees own feedback history");
    const managerFeedback = await messManagerCaller.complaints.feedbackList({ target: "mess" });
    assert(
      managerFeedback.some(
        (row) => row.rating === 5 && row.studentName === "M5 Smoke Student",
      ),
      "mess manager sees mess feedback",
    );
    const rectorFeedback = await rectorCaller.complaints.feedbackList({});
    assert(rectorFeedback.length >= 2, "rector sees all feedback");
    await expectFailure(
      () => wardenCaller.complaints.feedbackList({}),
      "FORBIDDEN",
      "warden cannot view feedback dashboards",
    );

    originalCurfew = await adminCaller.settings.getCurfew();
    const curfewChange = await adminCaller.settings.updateCurfew({
      weekday: "21:15",
      weekend: "22:15",
      sendNotice: true,
    });
    if (curfewChange.noticeId) noticeIds.push(curfewChange.noticeId);
    assert(curfewChange.noticeId, "curfew change publishes a notice");
    assert(
      (await student.notices.list()).some((row) => row.id === curfewChange.noticeId),
      "curfew notice reaches students",
    );
    await adminCaller.settings.updateCurfew({
      weekday: originalCurfew.weekday,
      weekend: originalCurfew.weekend,
      sendNotice: false,
    });

    console.log("M5 smoke test passed", {
      notices: studentIds.size,
      unread: unreadBefore,
      complaint: maintenance.code,
      complaints: staffList.length,
      feedback: mine.length,
      curfewNotice: Boolean(curfewChange.noticeId),
    });
  } finally {
    const tracked = complaintCodes.length
      ? await db
          .select({ complaintId: complaintTrackingCodes.complaintId })
          .from(complaintTrackingCodes)
          .where(inArray(complaintTrackingCodes.code, complaintCodes))
      : [];
    const complaintIds = tracked.map((row) => row.complaintId);
    if (complaintIds.length > 0) {
      await db.delete(complaints).where(inArray(complaints.id, complaintIds));
    }
    await db.delete(complaints).where(like(complaints.body, `${BODY_PREFIX}%`));
    if (noticeIds.length > 0) {
      await db.delete(notices).where(inArray(notices.id, noticeIds));
    }
    await db.delete(notices).where(like(notices.title, `${TITLE_PREFIX}%`));
    if (originalCurfew) {
      for (const [key, value] of [
        ["curfew.weekday", originalCurfew.weekday],
        ["curfew.weekend", originalCurfew.weekend],
      ] as const) {
        await db
          .insert(settings)
          .values({ key, value })
          .onConflictDoUpdate({
            target: settings.key,
            set: { value, updatedAt: new Date() },
          });
      }
    }
    if (testBedId) {
      await db.update(beds).set({ isOccupied: false }).where(eq(beds.id, testBedId));
    }
    await db.delete(user).where(inArray(user.id, [TEST_STUDENT_ID, TEST_ANON_ID]));
    await db
      .delete(auditLogs)
      .where(
        and(
          gte(auditLogs.createdAt, started),
          inArray(auditLogs.action, [
            "notice.create",
            "notice.update",
            "notice.archive",
            "notice.restore",
            "complaint.create",
            "complaint.reply",
            "complaint.status",
            "feedback.create",
            "setting.curfew",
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
