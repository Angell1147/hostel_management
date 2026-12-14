import { createHmac, timingSafeEqual } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { and, desc, eq, gte, inArray, isNull, lte } from "drizzle-orm";
import type { Database } from "@hostel/db";
import {
  allocations,
  gateLogs,
  hostels,
  outpassDelegations,
  outpasses,
  roleAssignments,
  studentProfiles,
  user,
  watchmanAssignments,
  zoneHostels,
  zones,
} from "@hostel/db/schema";
import { getSetting, studentLabel } from "./helpers";
import { notify, usersWithRoles } from "./notify";
import { istMinutesOf } from "./mess";

const FALLBACK_SECRET = "dev-security-secret";

function qrSecret() {
  return (
    process.env.SECURITY_QR_SECRET ??
    process.env.BETTER_AUTH_SECRET ??
    FALLBACK_SECRET
  );
}

export function signOutpassToken(outpassId: string) {
  const signature = createHmac("sha256", qrSecret())
    .update(outpassId)
    .digest("base64url");
  return `${outpassId}.${signature}`;
}

export function verifyOutpassToken(token: string) {
  const separator = token.lastIndexOf(".");
  if (separator <= 0) return null;

  const outpassId = token.slice(0, separator);
  const signature = token.slice(separator + 1);
  const expected = createHmac("sha256", qrSecret())
    .update(outpassId)
    .digest("base64url");
  const signatureBuffer = Buffer.from(signature);
  const expectedBuffer = Buffer.from(expected);

  if (signatureBuffer.length !== expectedBuffer.length) return null;
  return timingSafeEqual(signatureBuffer, expectedBuffer) ? outpassId : null;
}

export async function roleList(db: Database, userId: string) {
  return db
    .select({
      role: roleAssignments.role,
      hostelId: roleAssignments.hostelId,
      messId: roleAssignments.messId,
    })
    .from(roleAssignments)
    .where(eq(roleAssignments.userId, userId));
}

export async function wardenHostelIds(db: Database, userId: string) {
  const rows = await roleList(db, userId);
  return [
    ...new Set(
      rows
        .filter((row) => row.role === "warden" || row.role === "rector")
        .map((row) => row.hostelId)
        .filter((id): id is string => Boolean(id)),
    ),
  ];
}

export async function watchmanZoneIds(db: Database, userId: string) {
  const rows = await db
    .select({ zoneId: watchmanAssignments.zoneId })
    .from(watchmanAssignments)
    .where(eq(watchmanAssignments.userId, userId));
  return [...new Set(rows.map((row) => row.zoneId))];
}

export async function hostelIdsForZones(db: Database, zoneIds: string[]) {
  if (zoneIds.length === 0) return [];
  const rows = await db
    .select({ hostelId: zoneHostels.hostelId })
    .from(zoneHostels)
    .where(inArray(zoneHostels.zoneId, zoneIds));
  return [...new Set(rows.map((row) => row.hostelId))];
}

export async function assertHostelAccess(
  db: Database,
  userId: string,
  hostelId: string,
) {
  const rows = await roleList(db, userId);
  if (rows.some((row) => row.role === "administrator")) return;

  const allowed = rows.some(
    (row) =>
      (row.role === "warden" || row.role === "rector") &&
      row.hostelId === hostelId,
  );
  if (!allowed) {
    throw new TRPCError({ code: "FORBIDDEN", message: "Not your hostel" });
  }
}

export async function assertZoneAccess(
  db: Database,
  userId: string,
  zoneId: string,
) {
  const rows = await roleList(db, userId);
  if (rows.some((row) => row.role === "administrator")) return;

  const zoneIds = new Set(await watchmanZoneIds(db, userId));
  for (const hostelId of await wardenHostelIds(db, userId)) {
    const zone = await zoneForHostel(db, hostelId);
    if (zone) zoneIds.add(zone.id);
  }
  if (!zoneIds.has(zoneId)) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Not your security zone",
    });
  }
}

export async function zoneForHostel(db: Database, hostelId: string) {
  const [row] = await db
    .select({ id: zones.id, code: zones.code, name: zones.name })
    .from(zoneHostels)
    .innerJoin(zones, eq(zoneHostels.zoneId, zones.id))
    .where(eq(zoneHostels.hostelId, hostelId))
    .limit(1);
  return row ?? null;
}

export async function studentHostel(db: Database, studentId: string) {
  const [row] = await db
    .select({
      hostelId: hostels.id,
      hostelCode: hostels.code,
      hostelName: hostels.name,
    })
    .from(allocations)
    .innerJoin(hostels, eq(allocations.hostelId, hostels.id))
    .where(and(eq(allocations.studentId, studentId), isNull(allocations.endDate)))
    .limit(1);
  return row ?? null;
}

export async function markOverdue(db: Database, hostelIds?: string[]) {
  const base = [
    eq(outpasses.status, "out"),
    lte(outpasses.expectedReturnAt, new Date()),
  ];
  if (hostelIds?.length) {
    base.push(inArray(outpasses.hostelId, hostelIds));
  }
  const overdue = await db
    .update(outpasses)
    .set({ status: "overdue" })
    .where(and(...base))
    .returning({ id: outpasses.id, hostelId: outpasses.hostelId, studentId: outpasses.studentId });

  // Overdue returns notify the block's Warden only (D-63).
  for (const pass of overdue) {
    const [student] = await db
      .select({ name: user.name, rollNumber: studentProfiles.rollNumber })
      .from(studentProfiles)
      .innerJoin(user, eq(studentProfiles.userId, user.id))
      .where(eq(studentProfiles.id, pass.studentId))
      .limit(1);
    await notify(db, await usersWithRoles(db, ["warden"], { hostelId: pass.hostelId }), {
      category: "outpass",
      title: "Student overdue on return",
      body: student ? `${studentLabel(student.name, student.rollNumber)} has not returned.` : null,
      link: "/security",
    });
  }
}

export async function lastReturnAt(db: Database, studentId: string) {
  const [row] = await db
    .select({ scannedAt: gateLogs.scannedAt })
    .from(gateLogs)
    .innerJoin(outpasses, eq(gateLogs.outpassId, outpasses.id))
    .where(
      and(eq(outpasses.studentId, studentId), eq(gateLogs.direction, "in")),
    )
    .orderBy(desc(gateLogs.scannedAt))
    .limit(1);
  return row?.scannedAt ?? null;
}

function parseClock(value: string) {
  const [hour, minute] = value.split(":").map(Number);
  return (hour ?? 0) * 60 + (minute ?? 0);
}

export async function curfewInfo(db: Database, now = new Date()) {
  const weekday = await getSetting<string>(db, "curfew.weekday", "22:00");
  const weekend = await getSetting<string>(db, "curfew.weekend", "23:00");
  const day = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Kolkata",
    weekday: "short",
  }).format(now);
  const isWeekend = day === "Sat" || day === "Sun";
  const curfewTime = isWeekend ? weekend : weekday;
  const currentMinutes = istMinutesOf(now);
  return {
    day,
    isWeekend,
    weekdayTime: weekday,
    weekendTime: weekend,
    curfewTime,
    afterCurfew: currentMinutes >= parseClock(curfewTime),
  };
}

export async function activeOutpassForStudent(
  db: Database,
  studentId: string,
) {
  const [row] = await db
    .select()
    .from(outpasses)
    .where(
      and(
        eq(outpasses.studentId, studentId),
        inArray(outpasses.status, ["approved", "out", "overdue"]),
      ),
    )
    .orderBy(desc(outpasses.leaveAt))
    .limit(1);
  return row ?? null;
}

export async function outpassCoversDate(
  db: Database,
  studentIds: string[],
  date: string,
) {
  if (studentIds.length === 0) return new Set<string>();
  const start = new Date(`${date}T00:00:00+05:30`);
  const end = new Date(`${date}T23:59:59.999+05:30`);
  const rows = await db
    .select({ studentId: outpasses.studentId })
    .from(outpasses)
    .where(
      and(
        inArray(outpasses.studentId, studentIds),
        inArray(outpasses.status, ["approved", "out", "overdue"]),
        lte(outpasses.leaveAt, end),
        gte(outpasses.expectedReturnAt, start),
      ),
    );
  return new Set(rows.map((row) => row.studentId));
}

export async function delegatedHostelIds(
  db: Database,
  userId: string,
  now = new Date(),
) {
  const rows = await db
    .select({
      role: roleAssignments.role,
      hostelId: roleAssignments.hostelId,
    })
    .from(outpassDelegations)
    .innerJoin(
      roleAssignments,
      eq(roleAssignments.userId, outpassDelegations.delegatorId),
    )
    .where(
      and(
        eq(outpassDelegations.delegateId, userId),
        lte(outpassDelegations.startsAt, now),
        gte(outpassDelegations.endsAt, now),
      ),
    );

  if (rows.some((row) => row.role === "administrator")) {
    const allHostels = await db.select({ id: hostels.id }).from(hostels);
    return allHostels.map((hostel) => hostel.id);
  }

  return [
    ...new Set(
      rows
        .filter((row) => row.role === "warden" || row.role === "rector")
        .map((row) => row.hostelId)
        .filter((id): id is string => Boolean(id)),
    ),
  ];
}

export async function delegatedApprover(
  db: Database,
  userId: string,
  hostelId: string,
  now = new Date(),
) {
  const hostelIds = await delegatedHostelIds(db, userId, now);
  return hostelIds.includes(hostelId);
}

export function eachDateOfMonth(month: string) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Month must be YYYY-MM",
    });
  }
  const [year, monthNumber] = month.split("-").map(Number);
  const days = new Date(Date.UTC(year!, monthNumber!, 0)).getUTCDate();
  return Array.from(
    { length: days },
    (_, index) => `${month}-${String(index + 1).padStart(2, "0")}`,
  );
}
