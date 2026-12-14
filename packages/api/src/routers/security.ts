import { randomUUID } from "node:crypto";
import { TRPCError } from "@trpc/server";
import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  isNull,
  lte,
  or,
  type SQL,
} from "drizzle-orm";
import { z } from "zod";
import {
  allocations,
  attendanceNights,
  attendanceRecords,
  beds,
  floors,
  gateLogs,
  guardians,
  hostels,
  outpassDelegations,
  outpasses,
  roleAssignments,
  rooms,
  staffLeaveRequests,
  studentProfiles,
  user,
  visitorLogs,
  zoneHostels,
  zones,
} from "@hostel/db/schema";
import { protectedProcedure, roleProcedure, router } from "../trpc";
import {
  audit,
  getSetting,
  requireStudentProfile,
  studentLabel,
  todayISO,
} from "../lib/helpers";
import {
  activeOutpassForStudent,
  assertHostelAccess,
  assertZoneAccess,
  curfewInfo,
  delegatedApprover,
  delegatedHostelIds,
  eachDateOfMonth,
  hostelIdsForZones,
  lastReturnAt,
  markOverdue,
  outpassCoversDate,
  roleList,
  signOutpassToken,
  studentHostel,
  verifyOutpassToken,
  wardenHostelIds,
  watchmanZoneIds,
  zoneForHostel,
} from "../lib/security";
import { notify, userIdsForStudents, usersWithRoles } from "../lib/notify";

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD");
const optionalText = (max: number) => z.string().trim().max(max).optional().or(z.literal(""));
const attendanceStatus = z.enum(["present", "absent", "on_out"]);
const outpassStatusEnumInput = z.enum([
  "pending",
  "approved",
  "rejected",
  "out",
  "returned",
  "overdue",
  "cancelled",
]);

const STAFF_ROLES = [
  "allocator",
  "warden",
  "rector",
  "mess_manager",
  "mess_staff",
  "accountant",
  "watchman",
  "administrator",
] as const;

const SECURITY_VIEW_ROLES = ["warden", "rector", "administrator"] as const;
const GATE_ROLES = ["watchman", "administrator"] as const;

function toNull(value: string | undefined) {
  return value && value.length > 0 ? value : null;
}

function monthOf(date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
  }).format(date);
}

function shiftDate(date: string, days: number) {
  const [year, month, day] = date.split("-").map(Number);
  const next = new Date(Date.UTC(year!, month! - 1, day! + days));
  return `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, "0")}-${String(next.getUTCDate()).padStart(2, "0")}`;
}

async function allowedZones(db: Parameters<typeof roleList>[0], userId: string) {
  const roles = await roleList(db, userId);
  if (roles.some((row) => row.role === "administrator")) {
    return db.select({ id: zones.id, code: zones.code, name: zones.name }).from(zones).orderBy(asc(zones.code));
  }

  const zoneIds = new Set<string>();
  for (const zoneId of await watchmanZoneIds(db, userId)) zoneIds.add(zoneId);
  for (const hostelId of await wardenHostelIds(db, userId)) {
    const zone = await zoneForHostel(db, hostelId);
    if (zone) zoneIds.add(zone.id);
  }

  if (zoneIds.size === 0) return [];
  return db
    .select({ id: zones.id, code: zones.code, name: zones.name })
    .from(zones)
    .where(inArray(zones.id, [...zoneIds]))
    .orderBy(asc(zones.code));
}

async function outpassScopeHostelIds(db: Parameters<typeof roleList>[0], userId: string) {
  const roles = await roleList(db, userId);
  const isViewer = roles.some((row) =>
    (SECURITY_VIEW_ROLES as readonly string[]).includes(row.role),
  );
  const ownIds = isViewer
    ? (await scopedHostels(db, userId)).map((hostel) => hostel.id)
    : [];
  const delegatedIds = await delegatedHostelIds(db, userId);
  const hostelIds = [...new Set([...ownIds, ...delegatedIds])];
  return { isViewer, hasDelegation: delegatedIds.length > 0, hostelIds };
}

async function scopedHostels(db: Parameters<typeof roleList>[0], userId: string) {
  const roles = await roleList(db, userId);
  if (roles.some((row) => row.role === "administrator")) {
    return db.select().from(hostels).orderBy(asc(hostels.code));
  }
  const hostelIds = await wardenHostelIds(db, userId);
  if (hostelIds.length === 0) return [];
  return db
    .select()
    .from(hostels)
    .where(inArray(hostels.id, hostelIds))
    .orderBy(asc(hostels.code));
}

async function outpassRows(
  db: Parameters<typeof roleList>[0],
  conditions: SQL[],
  limit = 200,
) {
  return db
    .select({
      id: outpasses.id,
      studentId: outpasses.studentId,
      studentName: user.name,
      rollNumber: studentProfiles.rollNumber,
      branch: studentProfiles.branch,
      hostelId: outpasses.hostelId,
      hostelCode: hostels.code,
      hostelName: hostels.name,
      destination: outpasses.destination,
      placeOfStay: outpasses.placeOfStay,
      reason: outpasses.reason,
      guardianName: outpasses.guardianName,
      guardianPhone: outpasses.guardianPhone,
      leaveAt: outpasses.leaveAt,
      expectedReturnAt: outpasses.expectedReturnAt,
      status: outpasses.status,
      qrToken: outpasses.qrToken,
      decisionRemark: outpasses.decisionRemark,
      approvedById: outpasses.approvedById,
      createdAt: outpasses.createdAt,
    })
    .from(outpasses)
    .innerJoin(studentProfiles, eq(outpasses.studentId, studentProfiles.id))
    .innerJoin(user, eq(studentProfiles.userId, user.id))
    .innerJoin(hostels, eq(outpasses.hostelId, hostels.id))
    .where(and(...conditions))
    .orderBy(asc(outpasses.leaveAt))
    .limit(limit);
}

async function visitRows(
  db: Parameters<typeof roleList>[0],
  conditions: SQL[],
  limit = 200,
) {
  return db
    .select({
      id: visitorLogs.id,
      name: visitorLogs.name,
      phone: visitorLogs.phone,
      photoUrl: visitorLogs.photoUrl,
      idProofNumber: visitorLogs.idProofNumber,
      purpose: visitorLogs.purpose,
      inAt: visitorLogs.inAt,
      outAt: visitorLogs.outAt,
      zoneId: visitorLogs.zoneId,
      zoneCode: zones.code,
      zoneName: zones.name,
      hostStudentId: visitorLogs.hostStudentId,
      hostName: user.name,
      hostRollNumber: studentProfiles.rollNumber,
      createdById: visitorLogs.createdById,
    })
    .from(visitorLogs)
    .innerJoin(zones, eq(visitorLogs.zoneId, zones.id))
    .leftJoin(studentProfiles, eq(visitorLogs.hostStudentId, studentProfiles.id))
    .leftJoin(user, eq(studentProfiles.userId, user.id))
    .where(and(...conditions))
    .orderBy(desc(visitorLogs.inAt))
    .limit(limit);
}

async function attendanceStats(
  db: Parameters<typeof roleList>[0],
  hostelIds: string[],
  fromDate: string,
  toDate: string,
) {
  if (hostelIds.length === 0) return [];

  const nightRows = await db
    .select({ id: attendanceNights.id, date: attendanceNights.date, hostelId: attendanceNights.hostelId })
    .from(attendanceNights)
    .where(
      and(
        inArray(attendanceNights.hostelId, hostelIds),
        gte(attendanceNights.date, fromDate),
        lte(attendanceNights.date, toDate),
      ),
    );

  if (nightRows.length === 0) return [];
  const nightIds = nightRows.map((night) => night.id);
  const nightMap = new Map(nightRows.map((night) => [night.id, night]));

  const records = await db
    .select({
      nightId: attendanceRecords.nightId,
      studentId: attendanceRecords.studentId,
      status: attendanceRecords.status,
      note: attendanceRecords.note,
      studentName: user.name,
      rollNumber: studentProfiles.rollNumber,
      branch: studentProfiles.branch,
      hostelId: attendanceNights.hostelId,
      hostelCode: hostels.code,
      hostelName: hostels.name,
    })
    .from(attendanceRecords)
    .innerJoin(attendanceNights, eq(attendanceRecords.nightId, attendanceNights.id))
    .innerJoin(studentProfiles, eq(attendanceRecords.studentId, studentProfiles.id))
    .innerJoin(user, eq(studentProfiles.userId, user.id))
    .innerJoin(hostels, eq(attendanceNights.hostelId, hostels.id))
    .where(inArray(attendanceRecords.nightId, nightIds))
    .orderBy(asc(attendanceNights.date));

  const grouped = new Map<
    string,
    {
      studentId: string;
      studentName: string;
      rollNumber: string | null;
      branch: string;
      hostelCode: string;
      hostelName: string;
      present: number;
      absent: number;
      onOut: number;
      maxConsecutiveAbsences: number;
      currentAbsenceStreak: number;
      lastAbsentDate: string | null;
      records: Array<{ date: string; status: "present" | "absent" | "on_out"; note: string | null }>;
    }
  >();

  for (const record of records) {
    const date = nightMap.get(record.nightId)?.date;
    if (!date) continue;
    const entry =
      grouped.get(record.studentId) ??
      {
        studentId: record.studentId,
        studentName: record.studentName,
        rollNumber: record.rollNumber,
        branch: record.branch,
        hostelCode: record.hostelCode,
        hostelName: record.hostelName,
        present: 0,
        absent: 0,
        onOut: 0,
        maxConsecutiveAbsences: 0,
        currentAbsenceStreak: 0,
        lastAbsentDate: null,
        records: [],
      };

    if (record.status === "present") entry.present += 1;
    if (record.status === "absent") entry.absent += 1;
    if (record.status === "on_out") entry.onOut += 1;
    entry.records.push({ date, status: record.status, note: record.note });
    grouped.set(record.studentId, entry);
  }

  for (const entry of grouped.values()) {
    entry.records.sort((a, b) => a.date.localeCompare(b.date));
    let streak = 0;
    for (const record of entry.records) {
      if (record.status === "absent") {
        streak += 1;
        entry.maxConsecutiveAbsences = Math.max(entry.maxConsecutiveAbsences, streak);
        entry.lastAbsentDate = record.date;
      } else {
        streak = 0;
      }
    }
    entry.currentAbsenceStreak = streak;
  }

  return [...grouped.values()];
}

export const securityRouter = router({
  attendance: router({
    board: roleProcedure(...SECURITY_VIEW_ROLES)
      .input(z.object({ date: dateSchema.optional(), hostelId: z.string().uuid().optional() }))
      .query(async ({ ctx, input }) => {
        const date = input.date ?? todayISO();
        const hostelRows = await scopedHostels(ctx.db, ctx.session.user.id);
        const selected = input.hostelId
          ? hostelRows.filter((hostel) => hostel.id === input.hostelId)
          : hostelRows;

        if (selected.length === 0) return { date, hostels: [] };

        const hostelIds = selected.map((hostel) => hostel.id);
        const students = await ctx.db
          .select({
            studentId: studentProfiles.id,
            studentName: user.name,
            rollNumber: studentProfiles.rollNumber,
            branch: studentProfiles.branch,
            hostelId: hostels.id,
            hostelCode: hostels.code,
            hostelName: hostels.name,
            floorNumber: floors.number,
            roomNumber: rooms.number,
            bedLabel: beds.label,
          })
          .from(allocations)
          .innerJoin(studentProfiles, eq(allocations.studentId, studentProfiles.id))
          .innerJoin(user, eq(studentProfiles.userId, user.id))
          .innerJoin(hostels, eq(allocations.hostelId, hostels.id))
          .innerJoin(rooms, eq(allocations.roomId, rooms.id))
          .innerJoin(floors, eq(rooms.floorId, floors.id))
          .innerJoin(beds, eq(allocations.bedId, beds.id))
          .where(and(isNull(allocations.endDate), inArray(allocations.hostelId, hostelIds)))
          .orderBy(asc(hostels.code), asc(floors.number), asc(rooms.number), asc(beds.label));

        const nights = await ctx.db
          .select()
          .from(attendanceNights)
          .where(and(inArray(attendanceNights.hostelId, hostelIds), eq(attendanceNights.date, date)));
        const nightMap = new Map(nights.map((night) => [night.hostelId, night]));
        const nightIds = nights.map((night) => night.id);
        const records = nightIds.length
          ? await ctx.db
              .select()
              .from(attendanceRecords)
              .where(inArray(attendanceRecords.nightId, nightIds))
          : [];
        const recordMap = new Map(records.map((record) => [`${record.nightId}:${record.studentId}`, record]));
        const outSet = await outpassCoversDate(ctx.db, students.map((row) => row.studentId), date);

        return {
          date,
          hostels: selected.map((hostel) => {
            const night = nightMap.get(hostel.id);
            return {
              hostelId: hostel.id,
              hostelCode: hostel.code,
              hostelName: hostel.name,
              marked: Boolean(night),
              students: students
                .filter((student) => student.hostelId === hostel.id)
                .map((student) => {
                  const record = night ? recordMap.get(`${night.id}:${student.studentId}`) : null;
                  return {
                    ...student,
                    status: record?.status ?? (outSet.has(student.studentId) ? "on_out" : "present"),
                    note: record?.note ?? null,
                    autoOnOut: !record && outSet.has(student.studentId),
                  };
                }),
            };
          }),
        };
      }),

    save: roleProcedure("warden")
      .input(
        z.object({
          date: dateSchema,
          hostelId: z.string().uuid(),
          records: z
            .array(
              z.object({
                studentId: z.string().uuid(),
                status: attendanceStatus,
                note: optionalText(200),
              }),
            )
            .min(1),
        }),
      )
      .mutation(async ({ ctx, input }) => {
        await assertHostelAccess(ctx.db, ctx.session.user.id, input.hostelId);
        const studentIds = [...new Set(input.records.map((record) => record.studentId))];

        const residents = await ctx.db
          .select({ studentId: allocations.studentId })
          .from(allocations)
          .where(
            and(
              eq(allocations.hostelId, input.hostelId),
              isNull(allocations.endDate),
              inArray(allocations.studentId, studentIds),
            ),
          );

        if (residents.length !== studentIds.length) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "One or more students are not active residents of this hostel",
          });
        }

        const [night] = await ctx.db
          .insert(attendanceNights)
          .values({
            hostelId: input.hostelId,
            date: input.date,
            markedById: ctx.session.user.id,
          })
          .onConflictDoUpdate({
            target: [attendanceNights.hostelId, attendanceNights.date],
            set: { markedById: ctx.session.user.id },
          })
          .returning();

        await ctx.db.delete(attendanceRecords).where(eq(attendanceRecords.nightId, night!.id));
        await ctx.db.insert(attendanceRecords).values(
          input.records.map((record) => ({
            nightId: night!.id,
            studentId: record.studentId,
            status: record.status,
            note: toNull(record.note),
          })),
        );

        await audit(ctx.db, ctx.session.user.id, "attendance.save", "attendance_night", night.id, {
          date: input.date,
          hostelId: input.hostelId,
          count: input.records.length,
        });

        // A streak reaching exactly 3 recorded absences flags the Warden once (D-60).
        const absentIds = input.records
          .filter((record) => record.status === "absent")
          .map((record) => record.studentId);
        const flagged: string[] = [];
        for (const studentId of absentIds) {
          const recent = await ctx.db
            .select({ status: attendanceRecords.status })
            .from(attendanceRecords)
            .innerJoin(attendanceNights, eq(attendanceRecords.nightId, attendanceNights.id))
            .where(
              and(
                eq(attendanceRecords.studentId, studentId),
                eq(attendanceNights.hostelId, input.hostelId),
                lte(attendanceNights.date, input.date),
              ),
            )
            .orderBy(desc(attendanceNights.date))
            .limit(4);
          const streak = recent.findIndex((row) => row.status !== "absent");
          if ((streak === -1 ? recent.length : streak) === 3) flagged.push(studentId);
        }
        if (flagged.length > 0) {
          const names = await ctx.db
            .select({ name: user.name, rollNumber: studentProfiles.rollNumber })
            .from(studentProfiles)
            .innerJoin(user, eq(studentProfiles.userId, user.id))
            .where(inArray(studentProfiles.id, flagged));
          await notify(ctx.db, await usersWithRoles(ctx.db, ["warden"], { hostelId: input.hostelId }), {
            category: "attendance",
            title: `${flagged.length} student(s) absent 3 nights in a row`,
            body: names.map((row) => studentLabel(row.name, row.rollNumber)).join(", "),
            link: "/security",
          });
        }
        return night;
      }),

    report: roleProcedure(...SECURITY_VIEW_ROLES)
      .input(z.object({ month: z.string().optional(), hostelId: z.string().uuid().optional() }))
      .query(async ({ ctx, input }) => {
        const month = input.month ?? monthOf();
        const hostels = await scopedHostels(ctx.db, ctx.session.user.id);
        const selected = input.hostelId
          ? hostels.filter((hostel) => hostel.id === input.hostelId)
          : hostels;
        const dates = eachDateOfMonth(month);
        const rows = await attendanceStats(
          ctx.db,
          selected.map((hostel) => hostel.id),
          dates[0]!,
          dates[dates.length - 1]!,
        );
        return {
          month,
          hostels: selected,
          rows: rows.map((row) => ({ ...row, flagged: row.maxConsecutiveAbsences >= 3 })),
        };
      }),

    flagged: roleProcedure(...SECURITY_VIEW_ROLES).query(async ({ ctx }) => {
      const hostels = await scopedHostels(ctx.db, ctx.session.user.id);
      const toDate = todayISO();
      const rows = await attendanceStats(
        ctx.db,
        hostels.map((hostel) => hostel.id),
        shiftDate(toDate, -30),
        toDate,
      );
      return rows
        .filter((row) => row.maxConsecutiveAbsences >= 3)
        .map((row) => ({ ...row, flagged: true }));
    }),
  }),

  outpass: router({
    mine: protectedProcedure.query(async ({ ctx }) => {
      const profile = await requireStudentProfile(ctx.db, ctx.session.user.id);
      const hostel = await studentHostel(ctx.db, profile.id);
      if (hostel) await markOverdue(ctx.db, [hostel.hostelId]);

      const passes = await outpassRows(ctx.db, [eq(outpasses.studentId, profile.id)], 100);
      const ids = passes.map((pass) => pass.id);
      const gates = ids.length
        ? await ctx.db
            .select()
            .from(gateLogs)
            .where(inArray(gateLogs.outpassId, ids))
            .orderBy(desc(gateLogs.scannedAt))
        : [];
      const [guardian] = await ctx.db
        .select()
        .from(guardians)
        .where(eq(guardians.studentId, profile.id))
        .limit(1);

      return {
        curfew: await curfewInfo(ctx.db),
        lastReturnAt: await lastReturnAt(ctx.db, profile.id),
        active: await activeOutpassForStudent(ctx.db, profile.id),
        guardian: guardian ?? null,
        hostel,
        passes: passes.map((pass) => ({
          ...pass,
          qrToken: ["approved", "out", "overdue"].includes(pass.status) ? pass.qrToken : null,
          gates: gates.filter((gate) => gate.outpassId === pass.id),
        })),
      };
    }),

    create: protectedProcedure
      .input(
        z.object({
          destination: z.string().trim().min(2).max(200),
          placeOfStay: z.string().trim().min(2).max(200),
          reason: z.string().trim().min(2).max(500),
          guardianName: z.string().trim().min(2).max(120),
          guardianPhone: z.string().trim().min(10).max(15),
          leaveAt: z.coerce.date(),
          expectedReturnAt: z.coerce.date(),
        }),
      )
      .mutation(async ({ ctx, input }) => {
        const profile = await requireStudentProfile(ctx.db, ctx.session.user.id);
        const hostel = await studentHostel(ctx.db, profile.id);
        if (!hostel) {
          throw new TRPCError({
            code: "PRECONDITION_FAILED",
            message: "An active hostel allocation is required for an outpass",
          });
        }
        if (input.expectedReturnAt <= input.leaveAt) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Expected return must be after leaving",
          });
        }

        const active = await activeOutpassForStudent(ctx.db, profile.id);
        if (active) {
          throw new TRPCError({
            code: "CONFLICT",
            message: "You already have an active or pending outpass",
          });
        }

        const id = randomUUID();
        const [outpass] = await ctx.db
          .insert(outpasses)
          .values({
            id,
            studentId: profile.id,
            hostelId: hostel.hostelId,
            destination: input.destination,
            placeOfStay: input.placeOfStay,
            reason: input.reason,
            guardianName: input.guardianName,
            guardianPhone: input.guardianPhone,
            leaveAt: input.leaveAt,
            expectedReturnAt: input.expectedReturnAt,
            qrToken: signOutpassToken(id),
            status: "pending",
          })
          .returning();

        await audit(ctx.db, ctx.session.user.id, "outpass.create", "outpass", outpass.id);
        await notify(ctx.db, await usersWithRoles(ctx.db, ["warden"], { hostelId: hostel.hostelId }), {
          category: "approval",
          title: "Outpass awaiting approval",
          body: `${studentLabel(ctx.session.user.name, profile.rollNumber)} → ${input.destination}`,
          link: "/security",
        });
        return outpass;
      }),

    hasActiveDelegation: protectedProcedure.query(async ({ ctx }) => {
      const hostelIds = await delegatedHostelIds(ctx.db, ctx.session.user.id);
      return { active: hostelIds.length > 0, hostelCount: hostelIds.length };
    }),

    list: protectedProcedure
      .input(z.object({ status: outpassStatusEnumInput.optional() }))
      .query(async ({ ctx, input }) => {
        const { isViewer, hasDelegation, hostelIds } = await outpassScopeHostelIds(
          ctx.db,
          ctx.session.user.id,
        );
        if (!isViewer && !hasDelegation) {
          throw new TRPCError({ code: "FORBIDDEN", message: "Missing required role" });
        }
        if (hostelIds.length === 0) return [];
        await markOverdue(ctx.db, hostelIds);
        const conditions: SQL[] = [inArray(outpasses.hostelId, hostelIds)];
        if (input.status) conditions.push(eq(outpasses.status, input.status));
        return outpassRows(ctx.db, conditions);
      }),

    decide: protectedProcedure
      .input(
        z.object({
          outpassId: z.string().uuid(),
          approve: z.boolean(),
          remark: optionalText(300),
        }),
      )
      .mutation(async ({ ctx, input }) => {
        const [outpass] = await ctx.db
          .select()
          .from(outpasses)
          .where(eq(outpasses.id, input.outpassId))
          .limit(1);
        if (!outpass) throw new TRPCError({ code: "NOT_FOUND" });
        if (outpass.status !== "pending") {
          throw new TRPCError({ code: "CONFLICT", message: "Outpass is already decided" });
        }

        const roles = await roleList(ctx.db, ctx.session.user.id);
        const canApprove =
          roles.some((row) => row.role === "administrator") ||
          roles.some(
            (row) =>
              (row.role === "warden" || row.role === "rector") &&
              row.hostelId === outpass.hostelId,
          ) ||
          (await delegatedApprover(
            ctx.db,
            ctx.session.user.id,
            outpass.hostelId,
          ));

        if (!canApprove) {
          throw new TRPCError({
            code: "FORBIDDEN",
            message: "You are not an approver for this hostel",
          });
        }

        const [updated] = await ctx.db
          .update(outpasses)
          .set({
            status: input.approve ? "approved" : "rejected",
            approvedById: ctx.session.user.id,
            decisionRemark: toNull(input.remark),
          })
          .where(eq(outpasses.id, outpass.id))
          .returning();

        await audit(
          ctx.db,
          ctx.session.user.id,
          input.approve ? "outpass.approve" : "outpass.reject",
          "outpass",
          outpass.id,
          { remark: input.remark ?? null },
        );
        await notify(ctx.db, await userIdsForStudents(ctx.db, [outpass.studentId]), {
          category: "outpass",
          title: input.approve ? "Outpass approved" : "Outpass rejected",
          body: input.remark ?? (input.approve ? "Show the QR pass at the gate." : null),
          link: "/outpass",
        });
        return updated;
      }),

    scan: roleProcedure(...GATE_ROLES)
      .input(
        z.object({
          token: z.string().trim().min(1),
          scannedAt: z.coerce.date().optional(),
        }),
      )
      .mutation(async ({ ctx, input }) => {
        const outpassId = verifyOutpassToken(input.token);
        const [outpass] = await ctx.db
          .select()
          .from(outpasses)
          .where(outpassId ? eq(outpasses.id, outpassId) : eq(outpasses.qrToken, input.token))
          .limit(1);
        if (!outpass) {
          if (!outpassId) {
            throw new TRPCError({ code: "BAD_REQUEST", message: "Invalid outpass QR" });
          }
          throw new TRPCError({ code: "NOT_FOUND" });
        }

        const zone = await zoneForHostel(ctx.db, outpass.hostelId);
        if (!zone) {
          throw new TRPCError({
            code: "PRECONDITION_FAILED",
            message: "Hostel is not mapped to a security zone",
          });
        }
        await assertZoneAccess(ctx.db, ctx.session.user.id, zone.id);

        let direction: "out" | "in";
        let status: "out" | "returned";
        if (outpass.status === "approved") {
          direction = "out";
          status = "out";
        } else if (outpass.status === "out" || outpass.status === "overdue") {
          direction = "in";
          status = "returned";
        } else if (outpass.status === "returned") {
          throw new TRPCError({ code: "CONFLICT", message: "Outpass already closed" });
        } else {
          throw new TRPCError({
            code: "PRECONDITION_FAILED",
            message: "Outpass is not approved",
          });
        }

        const scannedAt = input.scannedAt ?? new Date();
        const [updated] = await ctx.db
          .update(outpasses)
          .set({ status })
          .where(and(eq(outpasses.id, outpass.id), eq(outpasses.status, outpass.status)))
          .returning({ id: outpasses.id });
        if (!updated) {
          throw new TRPCError({ code: "CONFLICT", message: "Outpass status changed, please rescan" });
        }
        await ctx.db.insert(gateLogs).values({
          outpassId: outpass.id,
          direction,
          scannedById: ctx.session.user.id,
          scannedAt,
        });

        await audit(ctx.db, ctx.session.user.id, `outpass.${direction}`, "outpass", outpass.id, {
          zoneId: zone.id,
        });

        const [view] = await outpassRows(ctx.db, [eq(outpasses.id, outpass.id)], 1);
        return {
          direction,
          message: direction === "out" ? "OUT recorded" : "RETURN recorded",
          zone,
          outpass: view,
          scannedAt,
        };
      }),

    register: roleProcedure("watchman", ...SECURITY_VIEW_ROLES)
      .input(z.object({ date: dateSchema.optional(), direction: z.enum(["in", "out"]).optional() }))
      .query(async ({ ctx, input }) => {
        const zones = await allowedZones(ctx.db, ctx.session.user.id);
        const hostelIds = await hostelIdsForZones(
          ctx.db,
          zones.map((zone) => zone.id),
        );
        if (hostelIds.length === 0) return [];

        const conditions: SQL[] = [inArray(outpasses.hostelId, hostelIds)];
        if (input.direction) conditions.push(eq(gateLogs.direction, input.direction));
        if (input.date) {
          conditions.push(gte(gateLogs.scannedAt, new Date(`${input.date}T00:00:00+05:30`)));
          conditions.push(lte(gateLogs.scannedAt, new Date(`${input.date}T23:59:59.999+05:30`)));
        }

        return ctx.db
          .select({
            id: gateLogs.id,
            direction: gateLogs.direction,
            scannedAt: gateLogs.scannedAt,
            outpassId: outpasses.id,
            studentId: studentProfiles.id,
            studentName: user.name,
            rollNumber: studentProfiles.rollNumber,
            hostelCode: hostels.code,
            hostelName: hostels.name,
            destination: outpasses.destination,
            expectedReturnAt: outpasses.expectedReturnAt,
            status: outpasses.status,
          })
          .from(gateLogs)
          .innerJoin(outpasses, eq(gateLogs.outpassId, outpasses.id))
          .innerJoin(studentProfiles, eq(outpasses.studentId, studentProfiles.id))
          .innerJoin(user, eq(studentProfiles.userId, user.id))
          .innerJoin(hostels, eq(outpasses.hostelId, hostels.id))
          .where(and(...conditions))
          .orderBy(desc(gateLogs.scannedAt))
          .limit(300);
      }),

    overdue: protectedProcedure.query(async ({ ctx }) => {
      const { isViewer, hasDelegation, hostelIds } = await outpassScopeHostelIds(
        ctx.db,
        ctx.session.user.id,
      );
      if (!isViewer && !hasDelegation) {
        throw new TRPCError({ code: "FORBIDDEN", message: "Missing required role" });
      }
      if (hostelIds.length === 0) return [];
      await markOverdue(ctx.db, hostelIds);
      return outpassRows(ctx.db, [
        inArray(outpasses.hostelId, hostelIds),
        inArray(outpasses.status, ["overdue", "out"]),
        lte(outpasses.expectedReturnAt, new Date()),
      ]);
    }),

    staffOptions: roleProcedure("warden", "rector", "administrator").query(async ({ ctx }) => {
      const rows = await ctx.db
        .select({
          id: user.id,
          name: user.name,
          email: user.email,
          role: roleAssignments.role,
        })
        .from(roleAssignments)
        .innerJoin(user, eq(roleAssignments.userId, user.id))
        .orderBy(asc(user.name));

      const map = new Map<string, { id: string; name: string; email: string; roles: string[] }>();
      for (const row of rows) {
        const entry = map.get(row.id) ?? {
          id: row.id,
          name: row.name,
          email: row.email,
          roles: [],
        };
        entry.roles.push(row.role);
        map.set(row.id, entry);
      }
      return [...map.values()];
    }),

    delegations: roleProcedure("warden", "rector", "administrator").query(async ({ ctx }) => {
      return ctx.db
        .select({
          id: outpassDelegations.id,
          delegateId: outpassDelegations.delegateId,
          delegateName: user.name,
          delegateEmail: user.email,
          startsAt: outpassDelegations.startsAt,
          endsAt: outpassDelegations.endsAt,
          createdAt: outpassDelegations.createdAt,
        })
        .from(outpassDelegations)
        .innerJoin(user, eq(outpassDelegations.delegateId, user.id))
        .where(eq(outpassDelegations.delegatorId, ctx.session.user.id))
        .orderBy(desc(outpassDelegations.createdAt));
    }),

    createDelegation: roleProcedure("warden", "rector", "administrator")
      .input(
        z.object({
          delegateId: z.string().min(1),
          startsAt: z.coerce.date(),
          endsAt: z.coerce.date(),
        }),
      )
      .mutation(async ({ ctx, input }) => {
        if (input.endsAt <= input.startsAt) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Delegation must end after it starts",
          });
        }
        if (input.delegateId === ctx.session.user.id) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "Pick another staff member" });
        }
        const roles = await roleList(ctx.db, input.delegateId);
        if (!roles.some((row) => STAFF_ROLES.includes(row.role as (typeof STAFF_ROLES)[number]))) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "Delegate must be a staff member" });
        }

        const [delegation] = await ctx.db
          .insert(outpassDelegations)
          .values({
            delegatorId: ctx.session.user.id,
            delegateId: input.delegateId,
            startsAt: input.startsAt,
            endsAt: input.endsAt,
          })
          .returning();

        await audit(
          ctx.db,
          ctx.session.user.id,
          "outpass.delegate",
          "outpass_delegation",
          delegation.id,
          { delegateId: input.delegateId },
        );
        return delegation;
      }),

    removeDelegation: roleProcedure("warden", "rector", "administrator")
      .input(z.object({ delegationId: z.string().uuid() }))
      .mutation(async ({ ctx, input }) => {
        const [deleted] = await ctx.db
          .delete(outpassDelegations)
          .where(
            and(
              eq(outpassDelegations.id, input.delegationId),
              eq(outpassDelegations.delegatorId, ctx.session.user.id),
            ),
          )
          .returning({ id: outpassDelegations.id });
        if (!deleted) throw new TRPCError({ code: "NOT_FOUND" });
        await audit(
          ctx.db,
          ctx.session.user.id,
          "outpass.delegate.remove",
          "outpass_delegation",
          deleted.id,
        );
        return { ok: true };
      }),
  }),

  visitor: router({
    zones: roleProcedure("watchman", ...SECURITY_VIEW_ROLES).query(async ({ ctx }) => {
      return allowedZones(ctx.db, ctx.session.user.id);
    }),

    hostSearch: roleProcedure("watchman", ...SECURITY_VIEW_ROLES)
      .input(z.object({ query: z.string().trim().min(1), zoneId: z.string().uuid().optional() }))
      .query(async ({ ctx, input }) => {
        const zones = await allowedZones(ctx.db, ctx.session.user.id);
        if (zones.length === 0) return [];
        const zoneIds = input.zoneId
          ? zones.filter((zone) => zone.id === input.zoneId).map((zone) => zone.id)
          : zones.map((zone) => zone.id);
        const hostelIds = await hostelIdsForZones(ctx.db, zoneIds);
        if (hostelIds.length === 0) return [];

        return ctx.db
          .select({
            studentId: studentProfiles.id,
            name: user.name,
            rollNumber: studentProfiles.rollNumber,
            branch: studentProfiles.branch,
            hostelCode: hostels.code,
            hostelName: hostels.name,
          })
          .from(allocations)
          .innerJoin(studentProfiles, eq(allocations.studentId, studentProfiles.id))
          .innerJoin(user, eq(studentProfiles.userId, user.id))
          .innerJoin(hostels, eq(allocations.hostelId, hostels.id))
          .where(
            and(
              isNull(allocations.endDate),
              inArray(allocations.hostelId, hostelIds),
              or(
                ilike(user.name, `%${input.query}%`),
                ilike(studentProfiles.rollNumber, `%${input.query}%`),
              ),
            ),
          )
          .limit(20);
      }),

    create: roleProcedure("watchman", ...SECURITY_VIEW_ROLES)
      .input(
        z.object({
          zoneId: z.string().uuid().optional(),
          name: z.string().trim().min(2).max(120),
          phone: z.string().trim().min(10).max(15),
          photoUrl: z.string().trim().url().optional().or(z.literal("")),
          idProofNumber: z.string().trim().min(3).max(60),
          hostStudentId: z.string().uuid().optional(),
          purpose: optionalText(200),
        }),
      )
      .mutation(async ({ ctx, input }) => {
        let zoneId = input.zoneId;
        if (!zoneId) {
          const zoneIds = await watchmanZoneIds(ctx.db, ctx.session.user.id);
          if (zoneIds.length === 1) zoneId = zoneIds[0];
        }
        if (!zoneId) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "Select a security zone" });
        }
        await assertZoneAccess(ctx.db, ctx.session.user.id, zoneId);

        if (input.hostStudentId) {
          const hostel = await studentHostel(ctx.db, input.hostStudentId);
          if (!hostel) {
            throw new TRPCError({ code: "BAD_REQUEST", message: "Host resident has no active allocation" });
          }
          const zone = await zoneForHostel(ctx.db, hostel.hostelId);
          if (!zone || zone.id !== zoneId) {
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: "Host resident is not in the selected zone",
            });
          }
        }

        const [visitor] = await ctx.db
          .insert(visitorLogs)
          .values({
            zoneId,
            name: input.name,
            phone: input.phone,
            photoUrl: toNull(input.photoUrl),
            idProofNumber: input.idProofNumber,
            hostStudentId: input.hostStudentId ?? null,
            purpose: toNull(input.purpose),
            createdById: ctx.session.user.id,
          })
          .returning();

        await audit(ctx.db, ctx.session.user.id, "visitor.in", "visitor_log", visitor.id);
        return visitor;
      }),

    checkout: roleProcedure("watchman", ...SECURITY_VIEW_ROLES)
      .input(z.object({ visitorId: z.string().uuid() }))
      .mutation(async ({ ctx, input }) => {
        const [visitor] = await ctx.db
          .select()
          .from(visitorLogs)
          .where(eq(visitorLogs.id, input.visitorId))
          .limit(1);
        if (!visitor) throw new TRPCError({ code: "NOT_FOUND" });
        await assertZoneAccess(ctx.db, ctx.session.user.id, visitor.zoneId);
        if (visitor.outAt) {
          throw new TRPCError({ code: "CONFLICT", message: "Visitor already checked out" });
        }

        const [updated] = await ctx.db
          .update(visitorLogs)
          .set({ outAt: new Date() })
          .where(eq(visitorLogs.id, visitor.id))
          .returning();
        await audit(ctx.db, ctx.session.user.id, "visitor.out", "visitor_log", visitor.id);
        return updated;
      }),

    inside: roleProcedure("watchman", ...SECURITY_VIEW_ROLES).query(async ({ ctx }) => {
      const zones = await allowedZones(ctx.db, ctx.session.user.id);
      if (zones.length === 0) return [];
      return visitRows(ctx.db, [
        inArray(visitorLogs.zoneId, zones.map((zone) => zone.id)),
        isNull(visitorLogs.outAt),
      ]);
    }),

    list: roleProcedure("watchman", ...SECURITY_VIEW_ROLES)
      .input(z.object({ date: dateSchema.optional() }))
      .query(async ({ ctx, input }) => {
        const zones = await allowedZones(ctx.db, ctx.session.user.id);
        if (zones.length === 0) return [];
        const conditions: SQL[] = [
          inArray(visitorLogs.zoneId, zones.map((zone) => zone.id)),
        ];
        if (input.date) {
          conditions.push(gte(visitorLogs.inAt, new Date(`${input.date}T00:00:00+05:30`)));
          conditions.push(lte(visitorLogs.inAt, new Date(`${input.date}T23:59:59.999+05:30`)));
        }
        return visitRows(ctx.db, conditions);
      }),
  }),

  staffLeave: router({
    mine: protectedProcedure.query(async ({ ctx }) => {
      const roles = await roleList(ctx.db, ctx.session.user.id);
      if (!roles.some((row) => STAFF_ROLES.includes(row.role as (typeof STAFF_ROLES)[number]))) {
        throw new TRPCError({ code: "FORBIDDEN", message: "Staff only" });
      }
      return ctx.db
        .select()
        .from(staffLeaveRequests)
        .where(eq(staffLeaveRequests.userId, ctx.session.user.id))
        .orderBy(desc(staffLeaveRequests.createdAt));
    }),

    create: protectedProcedure
      .input(
        z.object({
          fromDate: dateSchema,
          toDate: dateSchema,
          reason: optionalText(500),
        }),
      )
      .mutation(async ({ ctx, input }) => {
        const roles = await roleList(ctx.db, ctx.session.user.id);
        if (!roles.some((row) => STAFF_ROLES.includes(row.role as (typeof STAFF_ROLES)[number]))) {
          throw new TRPCError({ code: "FORBIDDEN", message: "Staff only" });
        }
        if (roles.some((row) => row.role === "administrator")) {
          throw new TRPCError({
            code: "PRECONDITION_FAILED",
            message: "Administrator leave is outside the staff leave flow",
          });
        }
        if (input.toDate < input.fromDate) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "To date must be after from date" });
        }

        const level = roles.some((row) => row.role === "rector") ? 2 : 1;
        const [request] = await ctx.db
          .insert(staffLeaveRequests)
          .values({
            userId: ctx.session.user.id,
            fromDate: input.fromDate,
            toDate: input.toDate,
            reason: toNull(input.reason),
            level,
          })
          .returning();

        await audit(ctx.db, ctx.session.user.id, "staff_leave.create", "staff_leave_request", request.id, {
          level,
        });
        await notify(
          ctx.db,
          await usersWithRoles(ctx.db, level === 2 ? ["administrator"] : ["rector"]),
          {
            category: "approval",
            title: "Staff leave awaiting approval",
            body: `${ctx.session.user.name}: ${input.fromDate} to ${input.toDate}`,
            link: "/staff",
          },
        );
        return request;
      }),

    list: roleProcedure("rector", "administrator")
      .input(z.object({ status: z.enum(["pending", "approved", "rejected"]).optional() }))
      .query(async ({ ctx, input }) => {
        const roles = await roleList(ctx.db, ctx.session.user.id);
        const isAdmin = roles.some((row) => row.role === "administrator");
        const conditions: SQL[] = [];
        if (!isAdmin) conditions.push(eq(staffLeaveRequests.level, 1));
        if (input.status) conditions.push(eq(staffLeaveRequests.status, input.status));

        return ctx.db
          .select({
            id: staffLeaveRequests.id,
            fromDate: staffLeaveRequests.fromDate,
            toDate: staffLeaveRequests.toDate,
            reason: staffLeaveRequests.reason,
            status: staffLeaveRequests.status,
            level: staffLeaveRequests.level,
            approvedById: staffLeaveRequests.approvedById,
            createdAt: staffLeaveRequests.createdAt,
            userId: user.id,
            userName: user.name,
            userEmail: user.email,
          })
          .from(staffLeaveRequests)
          .innerJoin(user, eq(staffLeaveRequests.userId, user.id))
          .where(conditions.length ? and(...conditions) : undefined)
          .orderBy(desc(staffLeaveRequests.createdAt))
          .limit(200);
      }),

    decide: roleProcedure("rector", "administrator")
      .input(
        z.object({
          requestId: z.string().uuid(),
          approve: z.boolean(),
        }),
      )
      .mutation(async ({ ctx, input }) => {
        const [request] = await ctx.db
          .select()
          .from(staffLeaveRequests)
          .where(eq(staffLeaveRequests.id, input.requestId))
          .limit(1);
        if (!request) throw new TRPCError({ code: "NOT_FOUND" });
        if (request.status !== "pending") {
          throw new TRPCError({ code: "CONFLICT", message: "Request already decided" });
        }

        const roles = await roleList(ctx.db, ctx.session.user.id);
        const isAdmin = roles.some((row) => row.role === "administrator");
        if (request.level === 2 && !isAdmin) {
          throw new TRPCError({
            code: "FORBIDDEN",
            message: "Level 2 requests are approved by the Administrator",
          });
        }

        const [updated] = await ctx.db
          .update(staffLeaveRequests)
          .set({
            status: input.approve ? "approved" : "rejected",
            approvedById: ctx.session.user.id,
          })
          .where(eq(staffLeaveRequests.id, request.id))
          .returning();

        await audit(
          ctx.db,
          ctx.session.user.id,
          input.approve ? "staff_leave.approve" : "staff_leave.reject",
          "staff_leave_request",
          request.id,
        );
        await notify(ctx.db, [request.userId], {
          category: "approval",
          title: input.approve ? "Leave approved" : "Leave rejected",
          body: `${request.fromDate} to ${request.toDate}`,
          link: "/staff",
        });
        return updated;
      }),
  }),

  summary: protectedProcedure.query(async ({ ctx }) => {
    const profile = await ctx.db
      .select({ id: studentProfiles.id })
      .from(studentProfiles)
      .where(eq(studentProfiles.userId, ctx.session.user.id))
      .limit(1);
    const curfew = await curfewInfo(ctx.db);
    const roles = await roleList(ctx.db, ctx.session.user.id);

    return {
      curfew,
      lastReturnAt: profile[0] ? await lastReturnAt(ctx.db, profile[0].id) : null,
      student: Boolean(profile[0]),
      roles: roles.map((row) => row.role),
      weekdayCurfew: await getSetting<string>(ctx.db, "curfew.weekday", "22:00"),
      weekendCurfew: await getSetting<string>(ctx.db, "curfew.weekend", "23:00"),
    };
  }),
});
