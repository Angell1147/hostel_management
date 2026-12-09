import { and, asc, count, desc, eq, gte, inArray, isNotNull, isNull, lt, lte, ne, type SQL } from "drizzle-orm";
import { z } from "zod";
import type { Database } from "@hostel/db";
import {
  allocations,
  allotmentOffers,
  applications,
  attendanceNights,
  attendanceRecords,
  auditLogs,
  beds,
  complaints,
  documents,
  feePayments,
  gateLogs,
  hostels,
  leaveRequests,
  listings,
  mealScans,
  menuItems,
  messHostels,
  messMenus,
  outpasses,
  receipts,
  roleAssignments,
  rooms,
  staffLeaveRequests,
  studentProfiles,
  user,
  visitorLogs,
  zones,
} from "@hostel/db/schema";
import { createCallerFactory, protectedProcedure, roleProcedure, router, type Context } from "../trpc";
import { getActiveYear, getRegistrationWindow, isFeeWindowOpen, todayISO } from "../lib/helpers";
import {
  getMessSlots,
  istDateOf,
  istDayRange,
  istMinutesOf,
  istMonthOf,
  parseClock,
  requireMessScope,
  subscribedUserIds,
} from "../lib/mess";
import {
  activeOutpassForStudent,
  curfewInfo,
  hostelIdsForZones,
  lastReturnAt,
  markOverdue,
  roleList,
  wardenHostelIds,
  watchmanZoneIds,
} from "../lib/security";
import { feesRouter } from "./fees";
import { marketplaceRouter } from "./marketplace";
import { messRouter } from "./mess";
import { noticesRouter } from "./notices";
import { offersRouter } from "./offers";
import { ranklistRouter } from "./ranklist";
import { securityRouter } from "./security";

// Role dashboards (M7.4, D-129 … D-133). Each procedure feeds one tab and
// reuses the module routers, so scoping and role checks stay in one place.

const callers = {
  fees: createCallerFactory(feesRouter),
  marketplace: createCallerFactory(marketplaceRouter),
  mess: createCallerFactory(messRouter),
  notices: createCallerFactory(noticesRouter),
  offers: createCallerFactory(offersRouter),
  ranklist: createCallerFactory(ranklistRouter),
  security: createCallerFactory(securityRouter),
};

const OPEN_COMPLAINT = ["open", "in_progress"] as const;
const PREVIEW = 5;

function baseContext(ctx: Context): Context {
  return { db: ctx.db, session: ctx.session, headers: ctx.headers };
}

async function latestNotices(ctx: Context) {
  const notices = callers.notices(baseContext(ctx));
  const [rows, unread] = await Promise.all([notices.list(), notices.unreadCount()]);
  return {
    unread,
    latest: rows.slice(0, 3).map((row) => ({
      id: row.id,
      title: row.title,
      category: row.category,
      pinned: row.pinned,
      readAt: row.readAt,
      createdAt: row.publishAt ?? row.createdAt,
    })),
  };
}

// Complaints routed to a role (D-77): mess → Mess Manager + Rector,
// everything else → Warden + Rector of the complaint's hostel.
async function complaintSummary(db: Database, conditions: SQL[]) {
  const where = and(inArray(complaints.status, [...OPEN_COMPLAINT]), ...conditions);
  const [byStatus, latest] = await Promise.all([
    db.select({ status: complaints.status, total: count() }).from(complaints).where(where).groupBy(complaints.status),
    db
      .select({
        id: complaints.id,
        category: complaints.category,
        status: complaints.status,
        body: complaints.body,
        hostelCode: hostels.code,
        createdAt: complaints.createdAt,
      })
      .from(complaints)
      .leftJoin(hostels, eq(complaints.hostelId, hostels.id))
      .where(where)
      .orderBy(desc(complaints.createdAt))
      .limit(3),
  ]);
  const totalFor = (status: string) => byStatus.find((row) => row.status === status)?.total ?? 0;
  return {
    open: totalFor("open"),
    inProgress: totalFor("in_progress"),
    latest: latest.map((row) => ({ ...row, body: row.body.slice(0, 120) })),
  };
}

// Tonight's attendance per hostel: residents, whether the night is marked, and tallies.
async function attendanceToday(db: Database, hostelIds: string[]) {
  if (hostelIds.length === 0) return [];
  const date = todayISO();
  const [hostelRows, residentRows, nightRows] = await Promise.all([
    db.select({ id: hostels.id, code: hostels.code, name: hostels.name }).from(hostels).where(inArray(hostels.id, hostelIds)).orderBy(asc(hostels.code)),
    db
      .select({ hostelId: allocations.hostelId, total: count() })
      .from(allocations)
      .where(and(inArray(allocations.hostelId, hostelIds), isNull(allocations.endDate)))
      .groupBy(allocations.hostelId),
    db
      .select({ id: attendanceNights.id, hostelId: attendanceNights.hostelId })
      .from(attendanceNights)
      .where(and(inArray(attendanceNights.hostelId, hostelIds), eq(attendanceNights.date, date))),
  ]);
  const tallies = nightRows.length
    ? await db
        .select({ nightId: attendanceRecords.nightId, status: attendanceRecords.status, total: count() })
        .from(attendanceRecords)
        .where(inArray(attendanceRecords.nightId, nightRows.map((night) => night.id)))
        .groupBy(attendanceRecords.nightId, attendanceRecords.status)
    : [];

  return hostelRows.map((hostel) => {
    const night = nightRows.find((row) => row.hostelId === hostel.id);
    const tally = (status: string) =>
      night ? (tallies.find((row) => row.nightId === night.id && row.status === status)?.total ?? 0) : 0;
    return {
      hostelId: hostel.id,
      hostelCode: hostel.code,
      hostelName: hostel.name,
      residents: residentRows.find((row) => row.hostelId === hostel.id)?.total ?? 0,
      marked: Boolean(night),
      present: tally("present"),
      absent: tally("absent"),
      onOut: tally("on_out"),
    };
  });
}

async function flaggedAbsences(ctx: Context) {
  const rows = await callers.security(baseContext(ctx)).attendance.flagged();
  return {
    total: rows.length,
    latest: rows
      .sort((a, b) => (b.lastAbsentDate ?? "").localeCompare(a.lastAbsentDate ?? ""))
      .slice(0, PREVIEW)
      .map((row) => ({
        studentId: row.studentId,
        studentName: row.studentName,
        rollNumber: row.rollNumber,
        hostelCode: row.hostelCode,
        streak: row.maxConsecutiveAbsences,
        lastAbsentDate: row.lastAbsentDate,
      })),
  };
}

async function outpassCounts(db: Database, hostelIds: string[]) {
  if (hostelIds.length === 0) return { pending: 0, out: 0, overdue: 0 };
  await markOverdue(db, hostelIds);
  const rows = await db
    .select({ status: outpasses.status, total: count() })
    .from(outpasses)
    .where(and(inArray(outpasses.hostelId, hostelIds), inArray(outpasses.status, ["pending", "out", "overdue"])))
    .groupBy(outpasses.status);
  const totalFor = (status: string) => rows.find((row) => row.status === status)?.total ?? 0;
  return { pending: totalFor("pending"), out: totalFor("out"), overdue: totalFor("overdue") };
}

async function occupancy(db: Database) {
  const [hostelRows, bedRows] = await Promise.all([
    db.select({ id: hostels.id, code: hostels.code, name: hostels.name }).from(hostels).orderBy(asc(hostels.code)),
    db
      .select({ hostelId: rooms.hostelId, isOccupied: beds.isOccupied, total: count() })
      .from(beds)
      .innerJoin(rooms, eq(beds.roomId, rooms.id))
      .groupBy(rooms.hostelId, beds.isOccupied),
  ]);
  return hostelRows.map((hostel) => {
    const occupied = bedRows.find((row) => row.hostelId === hostel.id && row.isOccupied)?.total ?? 0;
    const free = bedRows.find((row) => row.hostelId === hostel.id && !row.isOccupied)?.total ?? 0;
    return { hostelId: hostel.id, hostelCode: hostel.code, hostelName: hostel.name, beds: occupied + free, occupied };
  });
}

async function hostelIdsFor(db: Database, userId: string, role: "warden" | "rector") {
  const rows = await roleList(db, userId);
  return [
    ...new Set(
      rows
        .filter((row) => row.role === role)
        .map((row) => row.hostelId)
        .filter((id): id is string => Boolean(id)),
    ),
  ];
}

export const dashboardRouter = router({
  student: protectedProcedure.query(async ({ ctx }) => {
    const userId = ctx.session.user.id;
    const [profile] = await ctx.db
      .select({ id: studentProfiles.id })
      .from(studentProfiles)
      .where(eq(studentProfiles.userId, userId))
      .limit(1);
    const roles = (await roleList(ctx.db, userId)).map((row) => row.role);
    const isStudent = roles.includes("student");

    const notices = await latestNotices(ctx);
    if (!profile) {
      return { hasProfile: false as const, notices, curfew: await curfewInfo(ctx.db) };
    }

    const base = baseContext(ctx);
    // Batched to stay inside the shared 5-connection pool (D-133).
    const [mess, fee] = await Promise.all([callers.mess(base).mine(), callers.fees(base).mine()]);
    const [chatUnread, activeListings, pendingLeaves] = await Promise.all([
      isStudent ? callers.marketplace(base).unreadCount() : Promise.resolve(0),
      ctx.db
        .select({ total: count() })
        .from(listings)
        .where(and(eq(listings.sellerId, userId), inArray(listings.status, ["available", "reserved"]))),
      ctx.db
        .select({ total: count() })
        .from(leaveRequests)
        .where(and(eq(leaveRequests.userId, userId), eq(leaveRequests.status, "pending"))),
    ]);
    const [active, pendingPasses, returnedAt, myRequests] = await Promise.all([
      activeOutpassForStudent(ctx.db, profile.id),
      ctx.db
        .select({ total: count() })
        .from(outpasses)
        .where(and(eq(outpasses.studentId, profile.id), eq(outpasses.status, "pending"))),
      lastReturnAt(ctx.db, profile.id),
      // Only maintenance requests carry an author (D-84); anonymous ones stay untraceable.
      ctx.db
        .select({ total: count() })
        .from(complaints)
        .where(and(eq(complaints.authorId, userId), inArray(complaints.status, [...OPEN_COMPLAINT]))),
    ]);

    return {
      hasProfile: true as const,
      notices,
      curfew: await curfewInfo(ctx.db),
      mess: {
        name: mess.subscription?.mess.name ?? mess.assignedMess?.name ?? null,
        subscribed: Boolean(mess.subscription),
        nextMeal: mess.nextMeal,
        pendingLeaves: pendingLeaves[0]?.total ?? 0,
      },
      outpass: {
        active: active
          ? { id: active.id, status: active.status, destination: active.destination, leaveAt: active.leaveAt, expectedReturnAt: active.expectedReturnAt }
          : null,
        pending: pendingPasses[0]?.total ?? 0,
        lastReturnAt: returnedAt,
      },
      complaints: { openRequests: myRequests[0]?.total ?? 0 },
      marketplace: { unreadMessages: chatUnread, activeListings: activeListings[0]?.total ?? 0 },
      fee: {
        windowOpen: fee.window?.open ?? false,
        closesAt: fee.window?.feeClosesAt ?? null,
        byOffer: fee.window?.source === "offer",
        awaitingAcceptance: fee.window?.awaitingAcceptance ?? false,
        amount: fee.assignment?.amount ?? null,
        status: fee.assignment?.status ?? null,
      },
    };
  }),

  warden: roleProcedure("warden").query(async ({ ctx }) => {
    const hostelIds = await hostelIdsFor(ctx.db, ctx.session.user.id, "warden");
    const [notices, attendance, flagged, outpass, complaintsRouted] = await Promise.all([
      latestNotices(ctx),
      attendanceToday(ctx.db, hostelIds),
      flaggedAbsences(ctx),
      outpassCounts(ctx.db, hostelIds),
      hostelIds.length
        ? complaintSummary(ctx.db, [ne(complaints.category, "mess"), inArray(complaints.hostelId, hostelIds)])
        : Promise.resolve({ open: 0, inProgress: 0, latest: [] }),
    ]);
    return { curfew: await curfewInfo(ctx.db), notices, attendance, flagged, outpass, complaints: complaintsRouted };
  }),

  rector: roleProcedure("rector").query(async ({ ctx }) => {
    const hostelIds = await hostelIdsFor(ctx.db, ctx.session.user.id, "rector");
    const today = todayISO();
    const [notices, attendance, flagged, complaintsRouted, onLeave, pendingLeave] = await Promise.all([
      latestNotices(ctx),
      attendanceToday(ctx.db, hostelIds),
      flaggedAbsences(ctx),
      hostelIds.length
        ? complaintSummary(ctx.db, [inArray(complaints.hostelId, hostelIds)])
        : Promise.resolve({ open: 0, inProgress: 0, latest: [] }),
      ctx.db
        .select({
          id: staffLeaveRequests.id,
          name: user.name,
          fromDate: staffLeaveRequests.fromDate,
          toDate: staffLeaveRequests.toDate,
        })
        .from(staffLeaveRequests)
        .innerJoin(user, eq(staffLeaveRequests.userId, user.id))
        .where(
          and(
            eq(staffLeaveRequests.status, "approved"),
            lte(staffLeaveRequests.fromDate, today),
            gte(staffLeaveRequests.toDate, today),
          ),
        )
        .orderBy(asc(staffLeaveRequests.toDate)),
      // The Rector decides level-1 requests (D-65), same as staffLeave.list.
      ctx.db
        .select({ total: count() })
        .from(staffLeaveRequests)
        .where(and(eq(staffLeaveRequests.status, "pending"), eq(staffLeaveRequests.level, 1))),
    ]);
    return {
      notices,
      attendance,
      flagged,
      complaints: complaintsRouted,
      staffLeave: { onLeaveToday: onLeave, pending: pendingLeave[0]?.total ?? 0 },
    };
  }),

  messManager: roleProcedure("mess_manager")
    .input(z.object({ messId: z.string().uuid().optional() }).default({}))
    .query(async ({ ctx, input }) => {
      const managed = await ctx.db
        .select({ messId: roleAssignments.messId })
        .from(roleAssignments)
        .where(and(eq(roleAssignments.userId, ctx.session.user.id), eq(roleAssignments.role, "mess_manager")));
      const messIds = managed.map((row) => row.messId).filter((id): id is string => Boolean(id));
      // Managers of several messes see the first one unless they pick another.
      const mess = await requireMessScope(ctx.db, ctx.session.user.id, ["mess_manager"], input.messId ?? messIds[0]);
      const date = istDateOf();
      const month = istMonthOf();
      const userIds = await subscribedUserIds(ctx.db, mess.id, month);
      const messHostelRows = await ctx.db
        .select({ hostelId: messHostels.hostelId })
        .from(messHostels)
        .where(eq(messHostels.messId, mess.id));
      const messHostelIds = messHostelRows.map((row) => row.hostelId);

      const [overview, onLeave, complaintsRouted] = await Promise.all([
        callers.mess(baseContext(ctx)).managerOverview({ messId: mess.id }),
        userIds.length
          ? ctx.db
              .select({ total: count() })
              .from(leaveRequests)
              .where(
                and(
                  inArray(leaveRequests.userId, userIds),
                  inArray(leaveRequests.status, ["approved", "auto"]),
                  lte(leaveRequests.fromDate, date),
                  gte(leaveRequests.toDate, date),
                ),
              )
          : Promise.resolve([{ total: 0 }]),
        messHostelIds.length
          ? complaintSummary(ctx.db, [
              eq(complaints.category, "mess"),
              inArray(complaints.hostelId, messHostelIds),
            ])
          : Promise.resolve({ open: 0, inProgress: 0, latest: [] }),
      ]);

      // Today's menu from the latest published menu (day 0 = Monday, as in the menu editor).
      const weekday = (new Date(`${date}T12:00:00+05:30`).getUTCDay() + 6) % 7;
      const [published] = await ctx.db
        .select({ id: messMenus.id, title: messMenus.title })
        .from(messMenus)
        .where(and(eq(messMenus.messId, mess.id), isNotNull(messMenus.publishedAt)))
        .orderBy(desc(messMenus.publishedAt))
        .limit(1);
      const todayItems = published
        ? await ctx.db
            .select({ meal: menuItems.meal, name: menuItems.name, isVeg: menuItems.isVeg })
            .from(menuItems)
            .where(and(eq(menuItems.menuId, published.id), eq(menuItems.dayOfWeek, weekday)))
        : [];

      const scansToday = overview.scansToday
        .filter((row) => row.status === "ok" || row.status === "manual")
        .reduce((sum, row) => sum + row.total, 0);

      return {
        mess: { id: mess.id, code: mess.code, name: mess.name },
        messIds,
        slots: overview.slots,
        subscribers: overview.subscriberCount,
        scansToday,
        pendingLeaves: overview.pendingLeaves,
        absentToday: onLeave[0]?.total ?? 0,
        menu: { title: published?.title ?? null, today: todayItems },
        complaints: complaintsRouted,
      };
    }),

  messStaff: roleProcedure("mess_staff").query(async ({ ctx }) => {
    const [assignment] = await ctx.db
      .select({ messId: roleAssignments.messId })
      .from(roleAssignments)
      .where(and(eq(roleAssignments.userId, ctx.session.user.id), eq(roleAssignments.role, "mess_staff")))
      .limit(1);
    if (!assignment?.messId) return { mess: null, slots: [], currentMeal: null, scansToday: 0 };
    const mess = await requireMessScope(ctx.db, ctx.session.user.id, ["mess_staff"], assignment.messId);
    const range = istDayRange(istDateOf());
    const [slots, scans] = await Promise.all([
      getMessSlots(ctx.db, mess.id),
      ctx.db
        .select({ total: count() })
        .from(mealScans)
        .where(
          and(
            eq(mealScans.messId, mess.id),
            eq(mealScans.counted, true),
            gte(mealScans.scannedAt, range.start),
            lt(mealScans.scannedAt, range.end),
          ),
        ),
    ]);
    const minutes = istMinutesOf();
    const current = slots.find((slot) => {
      const start = parseClock(slot.startTime);
      const end = parseClock(slot.endTime);
      return start !== null && end !== null && minutes >= start && minutes <= end;
    });
    return {
      mess: { id: mess.id, code: mess.code, name: mess.name },
      slots,
      currentMeal: current?.meal ?? null,
      scansToday: scans[0]?.total ?? 0,
    };
  }),

  watchman: roleProcedure("watchman").query(async ({ ctx }) => {
    const zoneIds = await watchmanZoneIds(ctx.db, ctx.session.user.id);
    const hostelIds = await hostelIdsForZones(ctx.db, zoneIds);
    const range = istDayRange(istDateOf());
    const zoneRows = zoneIds.length
      ? await ctx.db.select({ id: zones.id, code: zones.code, name: zones.name }).from(zones).where(inArray(zones.id, zoneIds))
      : [];
    if (hostelIds.length) await markOverdue(ctx.db, hostelIds);

    const [gateToday, recentGate, outNow, visitorsInside, visitorsToday] = await Promise.all([
      hostelIds.length
        ? ctx.db
            .select({ direction: gateLogs.direction, total: count() })
            .from(gateLogs)
            .innerJoin(outpasses, eq(gateLogs.outpassId, outpasses.id))
            .where(
              and(
                inArray(outpasses.hostelId, hostelIds),
                gte(gateLogs.scannedAt, range.start),
                lt(gateLogs.scannedAt, range.end),
              ),
            )
            .groupBy(gateLogs.direction)
        : Promise.resolve([]),
      hostelIds.length
        ? ctx.db
            .select({
              id: gateLogs.id,
              direction: gateLogs.direction,
              scannedAt: gateLogs.scannedAt,
              studentName: user.name,
              rollNumber: studentProfiles.rollNumber,
              hostelCode: hostels.code,
            })
            .from(gateLogs)
            .innerJoin(outpasses, eq(gateLogs.outpassId, outpasses.id))
            .innerJoin(studentProfiles, eq(outpasses.studentId, studentProfiles.id))
            .innerJoin(user, eq(studentProfiles.userId, user.id))
            .innerJoin(hostels, eq(outpasses.hostelId, hostels.id))
            .where(inArray(outpasses.hostelId, hostelIds))
            .orderBy(desc(gateLogs.scannedAt))
            .limit(PREVIEW)
        : Promise.resolve([]),
      hostelIds.length
        ? ctx.db
            .select({ status: outpasses.status, total: count() })
            .from(outpasses)
            .where(and(inArray(outpasses.hostelId, hostelIds), inArray(outpasses.status, ["out", "overdue"])))
            .groupBy(outpasses.status)
        : Promise.resolve([]),
      zoneIds.length
        ? ctx.db
            .select({ id: visitorLogs.id, name: visitorLogs.name, purpose: visitorLogs.purpose, inAt: visitorLogs.inAt, zoneCode: zones.code })
            .from(visitorLogs)
            .innerJoin(zones, eq(visitorLogs.zoneId, zones.id))
            .where(and(inArray(visitorLogs.zoneId, zoneIds), isNull(visitorLogs.outAt)))
            .orderBy(desc(visitorLogs.inAt))
        : Promise.resolve([]),
      zoneIds.length
        ? ctx.db
            .select({ total: count() })
            .from(visitorLogs)
            .where(
              and(
                inArray(visitorLogs.zoneId, zoneIds),
                gte(visitorLogs.inAt, range.start),
                lt(visitorLogs.inAt, range.end),
              ),
            )
        : Promise.resolve([{ total: 0 }]),
    ]);

    const gateFor = (direction: string) => gateToday.find((row) => row.direction === direction)?.total ?? 0;
    const outFor = (status: string) => outNow.find((row) => row.status === status)?.total ?? 0;
    return {
      zones: zoneRows,
      gate: { outToday: gateFor("out"), inToday: gateFor("in"), recent: recentGate },
      outNow: { out: outFor("out"), overdue: outFor("overdue") },
      visitors: { insideCount: visitorsInside.length, inside: visitorsInside.slice(0, PREVIEW), today: visitorsToday[0]?.total ?? 0 },
    };
  }),

  allocator: roleProcedure("allocator").query(async ({ ctx }) => {
    const year = await getActiveYear(ctx.db);
    const base = baseContext(ctx);
    const [ranklist, offers, toVerify, beds] = await Promise.all([
      callers.ranklist(base).status(),
      callers.offers(base).listAll(),
      ctx.db
        .select({ total: count() })
        .from(applications)
        .where(and(eq(applications.academicYearId, year.id), eq(applications.status, "applied"))),
      occupancy(ctx.db),
    ]);
    const soon = Date.now() + 24 * 3600_000;
    return {
      year: ranklist.year,
      ranklist: { generated: ranklist.generated, published: ranklist.published, verified: ranklist.verified },
      toVerify: toVerify[0]?.total ?? 0,
      offers: {
        pending: offers.length,
        expiringSoon: offers.filter((offer) => new Date(offer.expiresAt).getTime() <= soon).length,
        next: offers.slice(0, PREVIEW).map((offer) => ({
          id: offer.id,
          name: offer.name,
          rollNumber: offer.rollNumber,
          hostelCode: offer.hostel.code,
          roomNumber: offer.room.number,
          expiresAt: offer.expiresAt,
        })),
      },
      occupancy: beds,
    };
  }),

  accountant: roleProcedure("accountant").query(async ({ ctx }) => {
    const year = await getActiveYear(ctx.db);
    const window = await getRegistrationWindow(ctx.db, year.id);
    const [queue, oldest, receiptCount, latestReceipts, documentQueue] = await Promise.all([
      ctx.db
        .select({ total: count() })
        .from(feePayments)
        .where(eq(feePayments.status, "submitted")),
      ctx.db
        .select({
          id: feePayments.id,
          amount: feePayments.amount,
          paidAt: feePayments.paidAt,
          studentName: user.name,
          rollNumber: studentProfiles.rollNumber,
        })
        .from(feePayments)
        .innerJoin(studentProfiles, eq(feePayments.studentId, studentProfiles.id))
        .innerJoin(user, eq(studentProfiles.userId, user.id))
        .where(eq(feePayments.status, "submitted"))
        .orderBy(asc(feePayments.paidAt))
        .limit(PREVIEW),
      ctx.db.select({ total: count() }).from(receipts).where(eq(receipts.year, new Date().getFullYear())),
      ctx.db
        .select({ id: receipts.id, number: receipts.number, issuedAt: receipts.issuedAt, amount: feePayments.amount })
        .from(receipts)
        .innerJoin(feePayments, eq(receipts.paymentId, feePayments.id))
        .orderBy(desc(receipts.issuedAt))
        .limit(3),
      ctx.db
        .select({ total: count() })
        .from(documents)
        .where(and(eq(documents.type, "fee_proof"), eq(documents.verified, false))),
    ]);
    return {
      year: { id: year.id, label: year.label },
      window: window
        ? { open: isFeeWindowOpen(window), opensAt: window.feeOpensAt, closesAt: window.feeClosesAt }
        : null,
      queue: { submitted: queue[0]?.total ?? 0, oldest },
      feeProofsToVerify: documentQueue[0]?.total ?? 0,
      receipts: { thisYear: receiptCount[0]?.total ?? 0, latest: latestReceipts },
    };
  }),

  // College-wide summary (D-131): counts across modules plus the latest audit entries.
  // Queries run in two small batches so the shared 5-connection pool is never
  // oversubscribed (nested Promise.all in one batch used to stall the pool).
  admin: roleProcedure("administrator").query(async ({ ctx }) => {
    const year = await getActiveYear(ctx.db);
    await markOverdue(ctx.db);
    const [toVerify, pendingOffers, feeQueue, openComplaints, pendingStaffLeave] = await Promise.all([
      ctx.db
        .select({ total: count() })
        .from(applications)
        .where(and(eq(applications.academicYearId, year.id), eq(applications.status, "applied"))),
      ctx.db
        .select({ total: count() })
        .from(allotmentOffers)
        .where(and(eq(allotmentOffers.academicYearId, year.id), eq(allotmentOffers.status, "pending"))),
      ctx.db.select({ total: count() }).from(feePayments).where(eq(feePayments.status, "submitted")),
      ctx.db
        .select({ total: count() })
        .from(complaints)
        .where(inArray(complaints.status, [...OPEN_COMPLAINT])),
      ctx.db
        .select({ total: count() })
        .from(staffLeaveRequests)
        .where(eq(staffLeaveRequests.status, "pending")),
    ]);
    const [outpassRows, disabledUsers, beds, audit] = await Promise.all([
      ctx.db
        .select({ status: outpasses.status, total: count() })
        .from(outpasses)
        .where(inArray(outpasses.status, ["pending", "overdue"]))
        .groupBy(outpasses.status),
      ctx.db.select({ total: count() }).from(user).where(isNotNull(user.disabledAt)),
      occupancy(ctx.db),
      ctx.db
        .select({
          id: auditLogs.id,
          action: auditLogs.action,
          entity: auditLogs.entity,
          createdAt: auditLogs.createdAt,
          actorName: user.name,
        })
        .from(auditLogs)
        .leftJoin(user, eq(auditLogs.actorId, user.id))
        .orderBy(desc(auditLogs.createdAt))
        .limit(PREVIEW),
    ]);
    const outpassFor = (status: string) => outpassRows.find((row) => row.status === status)?.total ?? 0;
    const totalBeds = beds.reduce((sum, row) => sum + row.beds, 0);
    const occupiedBeds = beds.reduce((sum, row) => sum + row.occupied, 0);
    return {
      year: { id: year.id, label: year.label },
      counts: {
        applicationsToVerify: toVerify[0]?.total ?? 0,
        pendingOffers: pendingOffers[0]?.total ?? 0,
        feePaymentsToVerify: feeQueue[0]?.total ?? 0,
        openComplaints: openComplaints[0]?.total ?? 0,
        pendingOutpasses: outpassFor("pending"),
        overdueOutpasses: outpassFor("overdue"),
        pendingStaffLeave: pendingStaffLeave[0]?.total ?? 0,
        disabledAccounts: disabledUsers[0]?.total ?? 0,
      },
      occupancy: { beds: totalBeds, occupied: occupiedBeds, hostels: beds },
      audit,
    };
  }),
});
