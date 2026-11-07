import "dotenv/config";
import { randomUUID } from "node:crypto";
import { and, asc, eq, gte, sql } from "drizzle-orm";
import { createCaller } from "@hostel/api";
import { client, db } from "@hostel/db";
import type { Session } from "@hostel/auth";
import {
  allocations,
  auditLogs,
  beds,
  floors,
  hostels,
  mealScans,
  mealSlots,
  messMenus,
  messes,
  rooms,
  studentProfiles,
  subscriptions,
  user,
} from "@hostel/db/schema";

const TEST_USER_ID = "m2-smoke-user";
const TEST_EMAIL = "m2.smoke@vjti.ac.in";
const TEST_ROLL = "M2SMOKE01";

function sessionFor(id: string, name: string, email: string) {
  return {
    session: { id: `sess-${id}`, token: `tok-${id}`, userId: id, expiresAt: new Date(Date.now() + 3600_000), createdAt: new Date(), updatedAt: new Date(), ipAddress: null, userAgent: null },
    user: { id, name, email, emailVerified: true, image: null, createdAt: new Date(), updatedAt: new Date() },
  } as unknown as Session;
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`ASSERT: ${message}`);
}

async function main() {
  const started = new Date();
  let cHostelId = "";
  let testBedId = "";
  let messId = "";
  let originalSettings: { dailyRate: string; breakfastShare: number; lunchShare: number; dinnerShare: number; subscriptionOpen: boolean } | null = null;
  let originalSlots: Array<{ meal: "breakfast" | "lunch" | "dinner"; startTime: string; endTime: string }> = [];

  try {
    await db.delete(user).where(eq(user.id, TEST_USER_ID));

    const [hostel] = await db.select().from(hostels).where(eq(hostels.code, "C")).limit(1);
    assert(hostel, "Block C exists");
    cHostelId = hostel.id;

    const [floor] = await db.select().from(floors).where(eq(floors.hostelId, hostel.id)).orderBy(asc(floors.number)).limit(1);
    assert(floor, "Block C floor exists");
    // Use a genuinely free bed: seeded test residents may occupy the first one.
    const [freeSlot] = await db
      .select({ room: rooms, bed: beds })
      .from(beds)
      .innerJoin(rooms, eq(beds.roomId, rooms.id))
      .where(and(eq(rooms.hostelId, hostel.id), eq(beds.isOccupied, false)))
      .orderBy(asc(rooms.number), asc(beds.label))
      .limit(1);
    assert(freeSlot, "a free Block C bed exists");
    const { room, bed } = freeSlot;
    testBedId = bed.id;

    const [mess2] = await db.select().from(messes).where(eq(messes.code, "M2")).limit(1);
    assert(mess2, "Mess-2 exists");
    messId = mess2.id;
    originalSettings = {
      dailyRate: mess2.dailyRate,
      breakfastShare: mess2.breakfastShare,
      lunchShare: mess2.lunchShare,
      dinnerShare: mess2.dinnerShare,
      subscriptionOpen: mess2.subscriptionOpen,
    };
    originalSlots = await db
      .select({ meal: mealSlots.meal, startTime: mealSlots.startTime, endTime: mealSlots.endTime })
      .from(mealSlots)
      .where(eq(mealSlots.messId, mess2.id))
      .orderBy(asc(mealSlots.startTime));

    const [manager] = await db.select().from(user).where(eq(user.email, "mess2@vjti.ac.in")).limit(1);
    const [staff] = await db.select().from(user).where(eq(user.email, "messstaff2@vjti.ac.in")).limit(1);
    assert(manager && staff, "seeded Mess-2 manager and staff");

    await db.insert(user).values({
      id: TEST_USER_ID,
      name: "M2 Smoke Student",
      email: TEST_EMAIL,
      emailVerified: true,
    });

    const [profile] = await db.insert(studentProfiles).values({
      userId: TEST_USER_ID,
      rollNumber: TEST_ROLL,
      branch: "Computer Engineering",
      admissionYear: 2025,
      studyYear: 2,
      gender: "male",
      status: "resident",
      cgpa: "8.50",
      phone: "9000000001",
    }).returning();
    assert(profile, "profile inserted");

    await db.update(beds).set({ isOccupied: true }).where(eq(beds.id, bed.id));
    await db.insert(allocations).values({
      studentId: profile.id,
      academicYearId: (await db.select({ id: sql<string>`id` }).from(sql`academic_year`).where(sql`is_active = true`).limit(1))[0]!.id,
      hostelId: hostel.id,
      roomId: room.id,
      bedId: bed.id,
      startDate: new Date().toLocaleDateString("en-CA"),
    });

    const student = createCaller({ db, session: sessionFor(TEST_USER_ID, "M2 Smoke Student", TEST_EMAIL), headers: new Headers() });
    const managerCaller = createCaller({ db, session: sessionFor(manager.id, manager.name, manager.email), headers: new Headers() });
    const staffCaller = createCaller({ db, session: sessionFor(staff.id, staff.name, staff.email), headers: new Headers() });

    const mineBefore = await student.mess.mine();
    assert(mineBefore.assignedMess?.code === "M2", `assigned mess is M2 (got ${mineBefore.assignedMess?.code})`);

    await managerCaller.mess.settingsUpdate({
      dailyRate: 90,
      breakfastShare: 20,
      lunchShare: 40,
      dinnerShare: 40,
      subscriptionOpen: true,
    });
    await managerCaller.mess.slotsUpdate({
      slots: [
        { meal: "breakfast", startTime: "00:00", endTime: "23:59" },
        { meal: "lunch", startTime: "00:00", endTime: "23:59" },
        { meal: "dinner", startTime: "00:00", endTime: "23:59" },
      ],
    });

    const subscription = await student.mess.subscribe({});
    assert(subscription?.mess.code === "M2", "student subscribed to M2");

    const mine = await student.mess.mine();
    assert(mine.subscription?.mess.code === "M2", "mine shows subscription");
    assert(mine.cardToken.includes("."), "card token signed");

    const scanId = randomUUID();
    const first = await staffCaller.mess.scan({
      scanId,
      cardToken: mine.cardToken,
      meal: "lunch",
      scannedAt: new Date().toISOString(),
    });
    assert(first.status === "ok" && first.counted, `first scan ok (got ${first.status})`);
    assert(first.user.name === "M2 Smoke Student", "scan shows student name");

    const replay = await staffCaller.mess.scan({
      scanId,
      cardToken: mine.cardToken,
      meal: "lunch",
      scannedAt: new Date().toISOString(),
    });
    assert(replay.replayed === true, "idempotent replay");

    const duplicate = await staffCaller.mess.scan({
      scanId: randomUUID(),
      cardToken: mine.cardToken,
      meal: "lunch",
      scannedAt: new Date().toISOString(),
      override: true,
    });
    assert(duplicate.status === "duplicate" && !duplicate.counted, "duplicate blocked");
    assert(duplicate.previousScanAt, "duplicate shows previous scan time");

    const lookup = await staffCaller.mess.lookup({ query: TEST_ROLL });
    assert(lookup.some((row) => row.rollNumber === TEST_ROLL), "manual lookup finds student");

    const tomorrow = new Date(Date.now() + 24 * 3600_000).toLocaleDateString("en-CA");
    const dayAfter = new Date(Date.now() + 48 * 3600_000).toLocaleDateString("en-CA");
    const leave = await student.mess.leaveCreate({ fromDate: tomorrow, toDate: dayAfter, reason: "Smoke test" });
    assert(leave.autoApproved, "short leave auto-approved");

    const overview = await managerCaller.mess.managerOverview({});
    assert(overview.subscriberCount === 1, `overview subscriber count 1 (got ${overview.subscriberCount})`);
    assert(overview.scansToday.some((row) => row.status === "ok" && row.total === 1), "overview sees ok scan");

    const now = new Date();
    const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const prevMonth = `${prev.getFullYear()}-${String(prev.getMonth() + 1).padStart(2, "0")}`;
    await db.insert(subscriptions).values({ userId: TEST_USER_ID, messId, month: prevMonth });

    const generated = await managerCaller.mess.billsGenerate({ month: prevMonth });
    assert(generated.written === 1, `generated one previous-month bill (got ${generated.written})`);
    const billRows = await managerCaller.mess.billsList({ month: prevMonth });
    assert(billRows.length === 1 && Number(billRows[0]!.bill.payable) > 0, "bill payable computed");
    const issued = await managerCaller.mess.billsIssue({ month: prevMonth });
    assert(issued.issued === 1, "bill issued");
    const studentBills = await student.mess.billsMine();
    assert(studentBills.some((row) => row.bill.month === prevMonth), "student sees bill");

    const menu = await managerCaller.mess.menuSave({
      title: "Smoke menu",
      weekStart: tomorrow,
      items: [
        { dayOfWeek: 1, meal: "lunch", name: "Dal rice", isVeg: true },
        { dayOfWeek: 1, meal: "dinner", name: "Paneer", isVeg: true },
      ],
    });
    await managerCaller.mess.menuPublish({ menuId: menu.id });
    const current = await student.mess.menuCurrent();
    assert(current?.menu?.title === "Smoke menu", "published menu visible to student");

    console.log("M2 smoke test passed", {
      firstScan: first.status,
      replay: replay.replayed,
      duplicate: duplicate.status,
      lookup: lookup.length,
      leave: leave.leave.status,
      billPayable: billRows[0]!.bill.payable,
      menu: current?.menu?.title,
    });
  } finally {
    await db.delete(user).where(eq(user.id, TEST_USER_ID));
    if (testBedId) await db.update(beds).set({ isOccupied: false }).where(eq(beds.id, testBedId));
    if (messId) {
      if (originalSettings) await db.update(messes).set(originalSettings).where(eq(messes.id, messId));
      await db.delete(mealSlots).where(eq(mealSlots.messId, messId));
      if (originalSlots.length > 0) {
        await db.insert(mealSlots).values(originalSlots.map((slot) => ({ ...slot, messId })));
      }
      await db
        .delete(messMenus)
        .where(and(eq(messMenus.messId, messId), eq(messMenus.title, "Smoke menu")));
    }
    await db
      .delete(auditLogs)
      .where(and(gte(auditLogs.createdAt, started), sql`${auditLogs.action} like 'mess.%'`));
    await client.end({ timeout: 5 });
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
