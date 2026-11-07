import { createHmac, timingSafeEqual } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { and, asc, eq, gte, inArray, isNull, lt, lte, or, sql } from "drizzle-orm";
import type { Database } from "@hostel/db";
import {
  allocations,
  hostels,
  leaveRequests,
  mealScans,
  mealSkips,
  mealSlots,
  messBills,
  messHostels,
  messes,
  roleAssignments,
  studentProfiles,
  subscriptions,
} from "@hostel/db/schema";
import { getSetting, todayISO } from "./helpers";

export type Meal = "breakfast" | "lunch" | "dinner";
export type MessRow = typeof messes.$inferSelect;

const IST_TIME_ZONE = "Asia/Kolkata";

export function istDateOf(date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: IST_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

export function istMonthOf(date = new Date()) {
  return istDateOf(date).slice(0, 7);
}

export function istMinutesOf(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: IST_TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);

  const hour = Number(parts.find((part) => part.type === "hour")?.value ?? "0");
  const minute = Number(parts.find((part) => part.type === "minute")?.value ?? "0");
  return hour * 60 + minute;
}

export function isValidMonth(month: string) {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(month);
}

export function monthBounds(month: string) {
  if (!isValidMonth(month)) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Month must be YYYY-MM" });
  }

  const [year, monthNumber] = month.split("-").map(Number);
  const days = new Date(Date.UTC(year!, monthNumber!, 0)).getUTCDate();
  return {
    month,
    daysInMonth: days,
    firstDate: `${month}-01`,
    lastDate: `${month}-${String(days).padStart(2, "0")}`,
    start: new Date(`${month}-01T00:00:00+05:30`),
    end: new Date(`${month}-${String(days).padStart(2, "0")}T23:59:59.999+05:30`),
  };
}

export function istDayRange(date: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Date must be YYYY-MM-DD" });
  }

  const [year, month, day] = date.split("-").map(Number);
  const next = new Date(Date.UTC(year!, month! - 1, day! + 1));
  const nextDate = `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, "0")}-${String(next.getUTCDate()).padStart(2, "0")}`;

  return {
    start: new Date(`${date}T00:00:00+05:30`),
    end: new Date(`${nextDate}T00:00:00+05:30`),
  };
}

export function addDays(date: string, days: number) {
  const [year, month, day] = date.split("-").map(Number);
  const next = new Date(Date.UTC(year!, month! - 1, day! + days));
  return `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, "0")}-${String(next.getUTCDate()).padStart(2, "0")}`;
}

export function eachDate(fromDate: string, toDate: string) {
  const dates: string[] = [];
  let cursor = fromDate;
  while (cursor <= toDate) {
    dates.push(cursor);
    cursor = addDays(cursor, 1);
  }
  return dates;
}

export function parseClock(value: string) {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
  if (!match) {
    return null;
  }
  return Number(match[1]) * 60 + Number(match[2]);
}

export function formatClock(minutes: number) {
  const hour = Math.floor(minutes / 60) % 24;
  const minute = minutes % 60;
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

export function detectMeal(slots: Array<{ meal: Meal; startTime: string; endTime: string }>, minutes: number) {
  const inWindow = slots.find((slot) => {
    const start = parseClock(slot.startTime);
    const end = parseClock(slot.endTime);
    return start !== null && end !== null && minutes >= start && minutes <= end;
  });

  if (inWindow) {
    return inWindow.meal;
  }

  if (minutes < 11 * 60) {
    return "breakfast" as const;
  }
  if (minutes < 17 * 60) {
    return "lunch" as const;
  }
  return "dinner" as const;
}

export function isInSlot(
  slots: Array<{ meal: Meal; startTime: string; endTime: string }>,
  meal: Meal,
  minutes: number,
) {
  const slot = slots.find((row) => row.meal === meal);
  if (!slot) {
    return false;
  }
  const start = parseClock(slot.startTime);
  const end = parseClock(slot.endTime);
  return start !== null && end !== null && minutes >= start && minutes <= end;
}

function qrSecret() {
  return process.env.MESS_QR_SECRET ?? process.env.BETTER_AUTH_SECRET ?? "dev-mess-secret";
}

export function signCardToken(userId: string) {
  const signature = createHmac("sha256", qrSecret()).update(userId).digest("base64url");
  return `${userId}.${signature}`;
}

export function verifyCardToken(token: string) {
  const separator = token.lastIndexOf(".");
  if (separator <= 0) {
    return null;
  }

  const userId = token.slice(0, separator);
  const signature = token.slice(separator + 1);
  const expected = createHmac("sha256", qrSecret()).update(userId).digest("base64url");

  const signatureBuffer = Buffer.from(signature);
  const expectedBuffer = Buffer.from(expected);

  if (signatureBuffer.length !== expectedBuffer.length) {
    return null;
  }

  return timingSafeEqual(signatureBuffer, expectedBuffer) ? userId : null;
}

export async function listMessRows(db: Database) {
  const rows = await db
    .select({
      mess: messes,
      hostelId: hostels.id,
      hostelCode: hostels.code,
      hostelName: hostels.name,
    })
    .from(messes)
    .leftJoin(messHostels, eq(messHostels.messId, messes.id))
    .leftJoin(hostels, eq(hostels.id, messHostels.hostelId))
    .orderBy(asc(messes.code), asc(hostels.code));

  const map = new Map<
    string,
    MessRow & { hostels: Array<{ id: string; code: string; name: string }> }
  >();

  for (const row of rows) {
    const existing = map.get(row.mess.id) ?? { ...row.mess, hostels: [] };
    if (row.hostelId && row.hostelCode && row.hostelName) {
      if (!existing.hostels.some((item) => item.id === row.hostelId)) {
        existing.hostels.push({ id: row.hostelId, code: row.hostelCode, name: row.hostelName });
      }
    }
    map.set(row.mess.id, existing);
  }

  return [...map.values()];
}

export async function getMessSlots(db: Database, messId: string) {
  return db
    .select({ meal: mealSlots.meal, startTime: mealSlots.startTime, endTime: mealSlots.endTime })
    .from(mealSlots)
    .where(eq(mealSlots.messId, messId))
    .orderBy(asc(mealSlots.startTime));
}

export async function getProfileByUserId(db: Database, userId: string) {
  const [profile] = await db
    .select()
    .from(studentProfiles)
    .where(eq(studentProfiles.userId, userId))
    .limit(1);
  return profile ?? null;
}

export async function getAssignedMess(db: Database, userId: string) {
  const [profile] = await db
    .select({ id: studentProfiles.id })
    .from(studentProfiles)
    .where(eq(studentProfiles.userId, userId))
    .limit(1);

  if (!profile) {
    return null;
  }

  const today = todayISO();
  const [allocation] = await db
    .select({ hostelId: allocations.hostelId, messId: messHostels.messId })
    .from(allocations)
    .innerJoin(messHostels, eq(messHostels.hostelId, allocations.hostelId))
    .where(
      and(
        eq(allocations.studentId, profile.id),
        or(isNull(allocations.endDate), gte(allocations.endDate, today)),
      ),
    )
    .orderBy(sql`${allocations.startDate} desc`)
    .limit(1);

  if (!allocation) {
    return null;
  }

  const [mess] = await db.select().from(messes).where(eq(messes.id, allocation.messId)).limit(1);
  return mess ?? null;
}

export async function getSubscription(db: Database, userId: string, month: string) {
  const [row] = await db
    .select({ subscription: subscriptions, mess: messes })
    .from(subscriptions)
    .innerJoin(messes, eq(messes.id, subscriptions.messId))
    .where(and(eq(subscriptions.userId, userId), eq(subscriptions.month, month)))
    .limit(1);
  return row ?? null;
}

export async function requireMessScope(
  db: Database,
  userId: string,
  roles: string[],
  requestedMessId?: string,
) {
  if (roles.includes("administrator")) {
    if (!requestedMessId) {
      throw new TRPCError({ code: "BAD_REQUEST", message: "Choose a mess" });
    }
    const [mess] = await db.select().from(messes).where(eq(messes.id, requestedMessId)).limit(1);
    if (!mess) {
      throw new TRPCError({ code: "NOT_FOUND", message: "Mess not found" });
    }
    return mess;
  }

  const assignments = await db
    .select({ messId: roleAssignments.messId })
    .from(roleAssignments)
    .where(
      and(
        eq(roleAssignments.userId, userId),
        inArray(roleAssignments.role, ["mess_manager", "mess_staff"]),
      ),
    );

  const allowed = assignments.map((row) => row.messId).filter((id): id is string => Boolean(id));

  if (allowed.length === 0) {
    throw new TRPCError({ code: "FORBIDDEN", message: "No mess assigned" });
  }

  const messId = requestedMessId ?? (allowed.length === 1 ? allowed[0] : null);

  if (!messId || !allowed.includes(messId)) {
    throw new TRPCError({ code: "FORBIDDEN", message: "You do not manage that mess" });
  }

  const [mess] = await db.select().from(messes).where(eq(messes.id, messId)).limit(1);
  if (!mess) {
    throw new TRPCError({ code: "NOT_FOUND", message: "Mess not found" });
  }
  return mess;
}

export async function leaveDaysForMonth(db: Database, userId: string, month: string) {
  const bounds = monthBounds(month);
  const rows = await db
    .select({ fromDate: leaveRequests.fromDate, toDate: leaveRequests.toDate })
    .from(leaveRequests)
    .where(
      and(
        eq(leaveRequests.userId, userId),
        inArray(leaveRequests.status, ["approved", "auto"]),
        lte(leaveRequests.fromDate, bounds.lastDate),
        gte(leaveRequests.toDate, bounds.firstDate),
      ),
    );

  let days = 0;
  for (const row of rows) {
    const from = row.fromDate < bounds.firstDate ? bounds.firstDate : row.fromDate;
    const to = row.toDate > bounds.lastDate ? bounds.lastDate : row.toDate;
    if (from <= to) {
      days += eachDate(from, to).length;
    }
  }
  return days;
}

export type BillComputation = {
  userId: string;
  messId: string;
  month: string;
  daysInMonth: number;
  dailyRate: string;
  refund: string;
  payable: string;
  breakfastSkips: number;
  lunchSkips: number;
  dinnerSkips: number;
};

export async function computeBills(db: Database, messId: string, month: string) {
  const bounds = monthBounds(month);
  const [mess] = await db.select().from(messes).where(eq(messes.id, messId)).limit(1);
  if (!mess) {
    throw new TRPCError({ code: "NOT_FOUND", message: "Mess not found" });
  }

  const caps = await getSetting<{ breakfast: number; lunchDinner: number }>(db, "mess.skipCaps", {
    breakfast: 10,
    lunchDinner: 5,
  });

  const subscribers = await db
    .select({ userId: subscriptions.userId })
    .from(subscriptions)
    .where(and(eq(subscriptions.messId, messId), eq(subscriptions.month, month)));

  if (subscribers.length === 0) {
    return [] as BillComputation[];
  }

  const userIds = subscribers.map((row) => row.userId);

  const scans = await db
    .select({ userId: mealScans.userId, meal: mealScans.meal, scannedAt: mealScans.scannedAt })
    .from(mealScans)
    .where(
      and(
        eq(mealScans.messId, messId),
        eq(mealScans.counted, true),
        inArray(mealScans.userId, userIds),
        gte(mealScans.scannedAt, bounds.start),
        lt(mealScans.scannedAt, bounds.end),
      ),
    );

  const leaves = await db
    .select({
      userId: leaveRequests.userId,
      fromDate: leaveRequests.fromDate,
      toDate: leaveRequests.toDate,
    })
    .from(leaveRequests)
    .where(
      and(
        inArray(leaveRequests.userId, userIds),
        inArray(leaveRequests.status, ["approved", "auto"]),
        lte(leaveRequests.fromDate, bounds.lastDate),
        gte(leaveRequests.toDate, bounds.firstDate),
      ),
    );

  const explicitSkips = await db
    .select({ userId: mealSkips.userId, date: mealSkips.date, meal: mealSkips.meal })
    .from(mealSkips)
    .where(
      and(
        eq(mealSkips.messId, messId),
        inArray(mealSkips.userId, userIds),
        gte(mealSkips.date, bounds.firstDate),
        lte(mealSkips.date, bounds.lastDate),
      ),
    );

  const scanSet = new Set(scans.map((row) => `${row.userId}|${istDateOf(row.scannedAt)}|${row.meal}`));
  const skipSet = new Set(explicitSkips.map((row) => `${row.userId}|${row.date}|${row.meal}`));
  const leaveSet = new Set<string>();

  for (const row of leaves) {
    const from = row.fromDate < bounds.firstDate ? bounds.firstDate : row.fromDate;
    const to = row.toDate > bounds.lastDate ? bounds.lastDate : row.toDate;
    for (const date of eachDate(from, to)) {
      leaveSet.add(`${row.userId}|${date}`);
    }
  }

  const today = todayISO();
  const dailyRate = Number(mess.dailyRate);
  const breakfastRefund = (dailyRate * mess.breakfastShare) / 100;
  const lunchDinnerRefund = (dailyRate * mess.lunchShare) / 100;

  const results: BillComputation[] = [];

  for (const userId of userIds) {
    let breakfastSkips = 0;
    let lunchSkips = 0;
    let dinnerSkips = 0;

    for (let day = 1; day <= bounds.daysInMonth; day++) {
      const date = `${month}-${String(day).padStart(2, "0")}`;
      const isElapsed = month < today.slice(0, 7) || date < today;
      const onLeave = leaveSet.has(`${userId}|${date}`);

      for (const meal of ["breakfast", "lunch", "dinner"] as const) {
        const key = `${userId}|${date}|${meal}`;
        if (onLeave || skipSet.has(key)) {
          if (meal === "breakfast") breakfastSkips++;
          if (meal === "lunch") lunchSkips++;
          if (meal === "dinner") dinnerSkips++;
          continue;
        }

        if (isElapsed && !scanSet.has(key)) {
          if (meal === "breakfast") breakfastSkips++;
          if (meal === "lunch") lunchSkips++;
          if (meal === "dinner") dinnerSkips++;
        }
      }
    }

    const cappedBreakfast = Math.min(breakfastSkips, Math.max(0, Number(caps.breakfast) || 0));
    const cappedLunchDinner = Math.min(
      lunchSkips + dinnerSkips,
      Math.max(0, Number(caps.lunchDinner) || 0),
    );

    const refund = cappedBreakfast * breakfastRefund + cappedLunchDinner * lunchDinnerRefund;
    const payable = Math.max(0, bounds.daysInMonth * dailyRate - refund);

    results.push({
      userId,
      messId,
      month,
      daysInMonth: bounds.daysInMonth,
      dailyRate: dailyRate.toFixed(2),
      refund: refund.toFixed(2),
      payable: payable.toFixed(2),
      breakfastSkips,
      lunchSkips,
      dinnerSkips,
    });
  }

  return results;
}

export async function upsertBills(db: Database, rows: BillComputation[]) {
  if (rows.length === 0) {
    return 0;
  }

  const paid = await db
    .select({ userId: messBills.userId })
    .from(messBills)
    .where(
      and(
        eq(messBills.messId, rows[0]!.messId),
        eq(messBills.month, rows[0]!.month),
        eq(messBills.status, "paid"),
      ),
    );

  const paidUsers = new Set(paid.map((row) => row.userId));
  let written = 0;

  for (const row of rows) {
    if (paidUsers.has(row.userId)) {
      continue;
    }

    await db
      .insert(messBills)
      .values({
        userId: row.userId,
        messId: row.messId,
        month: row.month,
        daysInMonth: row.daysInMonth,
        dailyRate: row.dailyRate,
        refund: row.refund,
        payable: row.payable,
        status: "draft",
      })
      .onConflictDoUpdate({
        target: [messBills.userId, messBills.messId, messBills.month],
        set: {
          daysInMonth: row.daysInMonth,
          dailyRate: row.dailyRate,
          refund: row.refund,
          payable: row.payable,
        },
      });

    written++;
  }

  return written;
}

export async function messForUser(db: Database, userId: string, month: string) {
  const subscription = await getSubscription(db, userId, month);
  if (subscription) {
    return subscription.mess;
  }
  return getAssignedMess(db, userId);
}

export async function subscribedUserIds(db: Database, messId: string, month: string) {
  const rows = await db
    .select({ userId: subscriptions.userId })
    .from(subscriptions)
    .where(and(eq(subscriptions.messId, messId), eq(subscriptions.month, month)));
  return rows.map((row) => row.userId);
}
