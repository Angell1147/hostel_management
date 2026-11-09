// CSV exports (M7.5, D-97). Every procedure is role-scoped server-side:
// Rector/Administrator get general reports, Mess Manager gets their mess, and
// the Accountant/Administrator get fee reports. The web route handler wraps
// these results in a downloadable text/csv response.

import { TRPCError } from "@trpc/server";
import { and, asc, desc, eq, gte, inArray, isNull, lte, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { z } from "zod";
import type { Database } from "@hostel/db";
import {
  academicYears,
  allocations,
  attendanceNights,
  attendanceRecords,
  beds,
  feeAssignments,
  feePayments,
  feeStructures,
  gateLogs,
  hostels,
  mealScans,
  messBills,
  messes,
  outpasses,
  receipts,
  rooms,
  studentProfiles,
  subscriptions,
  user,
} from "@hostel/db/schema";
import { roleProcedure, router, type Context } from "../trpc";
import { csvFile, timestamp, type CsvFile } from "../lib/csv";
import { istMonthOf } from "../lib/mess";
import { roleList, wardenHostelIds } from "../lib/security";

const uuid = z.string().uuid();
const monthSchema = z.string().regex(/^\d{4}-\d{2}$/, "Month must be YYYY-MM");
const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD");

export const GENERAL_DATASETS = ["occupancy", "attendance", "movements"] as const;
export const MESS_DATASETS = ["scans", "subscriptions", "bills"] as const;
export const FEE_DATASETS = ["payments", "receipts"] as const;

export type GeneralDataset = (typeof GENERAL_DATASETS)[number];
export type MessDataset = (typeof MESS_DATASETS)[number];
export type FeeDataset = (typeof FEE_DATASETS)[number];

function todayStamp() {
  return new Date().toISOString().slice(0, 10);
}

function istDayStart(date: string) {
  return new Date(`${date}T00:00:00+05:30`);
}

function monthRange(month: string) {
  const [year, value] = month.split("-").map(Number);
  const start = new Date(`${month}-01T00:00:00+05:30`);
  const end =
    value === 12
      ? new Date(`${year + 1}-01-01T00:00:00+05:30`)
      : new Date(`${year}-${String(value + 1).padStart(2, "0")}-01T00:00:00+05:30`);
  return { start, end };
}

async function generalHostelIds(ctx: Context, hostelId?: string) {
  const roles = ctx.roles ?? [];
  if (roles.includes("administrator")) {
    if (hostelId) return [hostelId];
    const rows = await ctx.db.select({ id: hostels.id }).from(hostels);
    return rows.map((row) => row.id);
  }
  const allowed = await wardenHostelIds(ctx.db, ctx.session!.user.id);
  if (hostelId) {
    if (!allowed.includes(hostelId)) {
      throw new TRPCError({ code: "FORBIDDEN", message: "Not your hostel" });
    }
    return [hostelId];
  }
  return allowed;
}

async function messIdsFor(ctx: Context, messId?: string) {
  const roles = ctx.roles ?? [];
  if (roles.includes("administrator")) {
    if (messId) return [messId];
    const rows = await ctx.db.select({ id: messes.id }).from(messes);
    return rows.map((row) => row.id);
  }
  const rows = await roleList(ctx.db, ctx.session!.user.id);
  const allowed = rows
    .filter((row) => row.role === "mess_manager")
    .map((row) => row.messId)
    .filter((id): id is string => Boolean(id));
  if (messId) {
    if (!allowed.includes(messId)) {
      throw new TRPCError({ code: "FORBIDDEN", message: "Not your mess" });
    }
    return [messId];
  }
  return allowed;
}

function emptyFile(prefix: string, headers: string[]): CsvFile {
  return csvFile(prefix, headers, [], todayStamp());
}

async function generalCsv(
  db: Database,
  hostelIds: string[],
  dataset: GeneralDataset,
  from?: string,
  to?: string,
): Promise<CsvFile> {
  if (dataset === "occupancy") {
    const headers = ["Hostel", "Room", "Bed", "Status", "Roll number", "Student", "Branch", "Admission year"];
    if (hostelIds.length === 0) return emptyFile("general-occupancy", headers);
    const rows = await db
      .select({
        hostelCode: hostels.code,
        roomNumber: rooms.number,
        bedLabel: beds.label,
        isOccupied: beds.isOccupied,
        rollNumber: studentProfiles.rollNumber,
        studentName: user.name,
        branch: studentProfiles.branch,
        admissionYear: studentProfiles.admissionYear,
      })
      .from(beds)
      .innerJoin(rooms, eq(beds.roomId, rooms.id))
      .innerJoin(hostels, eq(rooms.hostelId, hostels.id))
      .leftJoin(allocations, and(eq(allocations.bedId, beds.id), isNull(allocations.endDate)))
      .leftJoin(studentProfiles, eq(allocations.studentId, studentProfiles.id))
      .leftJoin(user, eq(studentProfiles.userId, user.id))
      .where(inArray(hostels.id, hostelIds))
      .orderBy(asc(hostels.code), asc(rooms.number), asc(beds.label));
    return csvFile(
      "general-occupancy",
      headers,
      rows.map((row) => [
        row.hostelCode,
        row.roomNumber,
        row.bedLabel,
        row.isOccupied ? "occupied" : "free",
        row.rollNumber ?? "",
        row.studentName ?? "",
        row.branch ?? "",
        row.admissionYear ?? "",
      ]),
      todayStamp(),
    );
  }

  if (dataset === "attendance") {
    const headers = ["Date", "Hostel", "Room", "Roll number", "Student", "Status", "Note"];
    if (hostelIds.length === 0) return emptyFile("general-attendance", headers);
    const conditions: SQL[] = [inArray(hostels.id, hostelIds)];
    if (from) conditions.push(gte(attendanceNights.date, from));
    if (to) conditions.push(lte(attendanceNights.date, to));
    const rows = await db
      .select({
        date: attendanceNights.date,
        hostelCode: hostels.code,
        roomNumber: rooms.number,
        rollNumber: studentProfiles.rollNumber,
        studentName: user.name,
        status: attendanceRecords.status,
        note: attendanceRecords.note,
      })
      .from(attendanceRecords)
      .innerJoin(attendanceNights, eq(attendanceRecords.nightId, attendanceNights.id))
      .innerJoin(hostels, eq(attendanceNights.hostelId, hostels.id))
      .innerJoin(studentProfiles, eq(attendanceRecords.studentId, studentProfiles.id))
      .innerJoin(user, eq(studentProfiles.userId, user.id))
      .leftJoin(
        allocations,
        and(eq(allocations.studentId, studentProfiles.id), isNull(allocations.endDate)),
      )
      .leftJoin(rooms, eq(allocations.roomId, rooms.id))
      .where(and(...conditions))
      .orderBy(desc(attendanceNights.date), asc(hostels.code), asc(studentProfiles.rollNumber));
    return csvFile(
      "general-attendance",
      headers,
      rows.map((row) => [
        row.date,
        row.hostelCode,
        row.roomNumber ?? "",
        row.rollNumber,
        row.studentName,
        row.status,
        row.note ?? "",
      ]),
      todayStamp(),
    );
  }

  const headers = [
    "Scanned at",
    "Direction",
    "Hostel",
    "Roll number",
    "Student",
    "Destination",
    "Expected return",
    "Outpass status",
  ];
  if (hostelIds.length === 0) return emptyFile("general-movements", headers);
  const conditions: SQL[] = [inArray(hostels.id, hostelIds)];
  if (from) conditions.push(gte(gateLogs.scannedAt, istDayStart(from)));
  if (to) conditions.push(lte(gateLogs.scannedAt, new Date(`${to}T23:59:59+05:30`)));
  const rows = await db
    .select({
      scannedAt: gateLogs.scannedAt,
      direction: gateLogs.direction,
      hostelCode: hostels.code,
      rollNumber: studentProfiles.rollNumber,
      studentName: user.name,
      destination: outpasses.destination,
      expectedReturnAt: outpasses.expectedReturnAt,
      outpassStatus: outpasses.status,
    })
    .from(gateLogs)
    .innerJoin(outpasses, eq(gateLogs.outpassId, outpasses.id))
    .innerJoin(hostels, eq(outpasses.hostelId, hostels.id))
    .innerJoin(studentProfiles, eq(outpasses.studentId, studentProfiles.id))
    .innerJoin(user, eq(studentProfiles.userId, user.id))
    .where(and(...conditions))
    .orderBy(desc(gateLogs.scannedAt));
  return csvFile(
    "general-movements",
    headers,
    rows.map((row) => [
      timestamp(row.scannedAt),
      row.direction,
      row.hostelCode,
      row.rollNumber,
      row.studentName,
      row.destination,
      timestamp(row.expectedReturnAt),
      row.outpassStatus,
    ]),
    todayStamp(),
  );
}

async function messCsv(
  db: Database,
  messIds: string[],
  dataset: MessDataset,
  month: string,
): Promise<CsvFile> {
  if (dataset === "scans") {
    const headers = ["Scanned at", "Mess", "Roll number", "Student", "Meal", "Status", "Counted", "Device"];
    if (messIds.length === 0) return emptyFile("mess-scans", headers);
    const { start, end } = monthRange(month);
    const rows = await db
      .select({
        scannedAt: mealScans.scannedAt,
        messCode: messes.code,
        rollNumber: studentProfiles.rollNumber,
        studentName: user.name,
        meal: mealScans.meal,
        status: mealScans.status,
        counted: mealScans.counted,
        deviceId: mealScans.deviceId,
      })
      .from(mealScans)
      .innerJoin(messes, eq(mealScans.messId, messes.id))
      .innerJoin(user, eq(mealScans.userId, user.id))
      .leftJoin(studentProfiles, eq(studentProfiles.userId, user.id))
      .where(
        and(
          inArray(mealScans.messId, messIds),
          gte(mealScans.scannedAt, start),
          lte(mealScans.scannedAt, end),
        ),
      )
      .orderBy(desc(mealScans.scannedAt));
    return csvFile(
      "mess-scans",
      headers,
      rows.map((row) => [
        timestamp(row.scannedAt),
        row.messCode,
        row.rollNumber ?? "",
        row.studentName,
        row.meal,
        row.status,
        row.counted ? "yes" : "no",
        row.deviceId ?? "",
      ]),
      month,
    );
  }

  if (dataset === "subscriptions") {
    const headers = ["Month", "Mess", "Roll number", "Student", "Email", "Subscribed at"];
    if (messIds.length === 0) return emptyFile("mess-subscriptions", headers);
    const rows = await db
      .select({
        month: subscriptions.month,
        messCode: messes.code,
        rollNumber: studentProfiles.rollNumber,
        studentName: user.name,
        email: user.email,
        createdAt: subscriptions.createdAt,
      })
      .from(subscriptions)
      .innerJoin(messes, eq(subscriptions.messId, messes.id))
      .innerJoin(user, eq(subscriptions.userId, user.id))
      .leftJoin(studentProfiles, eq(studentProfiles.userId, user.id))
      .where(and(inArray(subscriptions.messId, messIds), eq(subscriptions.month, month)))
      .orderBy(asc(messes.code), asc(user.name));
    return csvFile(
      "mess-subscriptions",
      headers,
      rows.map((row) => [
        row.month,
        row.messCode,
        row.rollNumber ?? "",
        row.studentName,
        row.email,
        timestamp(row.createdAt),
      ]),
      month,
    );
  }

  const headers = [
    "Month",
    "Mess",
    "Roll number",
    "Student",
    "Days",
    "Daily rate",
    "Refund",
    "Payable",
    "Status",
    "Generated at",
  ];
  if (messIds.length === 0) return emptyFile("mess-bills", headers);
  const rows = await db
    .select({
      month: messBills.month,
      messCode: messes.code,
      rollNumber: studentProfiles.rollNumber,
      studentName: user.name,
      daysInMonth: messBills.daysInMonth,
      dailyRate: messBills.dailyRate,
      refund: messBills.refund,
      payable: messBills.payable,
      status: messBills.status,
      generatedAt: messBills.generatedAt,
    })
    .from(messBills)
    .innerJoin(messes, eq(messBills.messId, messes.id))
    .innerJoin(user, eq(messBills.userId, user.id))
    .leftJoin(studentProfiles, eq(studentProfiles.userId, user.id))
    .where(and(inArray(messBills.messId, messIds), eq(messBills.month, month)))
    .orderBy(asc(messes.code), asc(user.name));
  return csvFile(
    "mess-bills",
    headers,
    rows.map((row) => [
      row.month,
      row.messCode,
      row.rollNumber ?? "",
      row.studentName,
      row.daysInMonth,
      row.dailyRate,
      row.refund,
      row.payable,
      row.status,
      timestamp(row.generatedAt),
    ]),
    month,
  );
}

async function feeCsv(db: Database, dataset: FeeDataset): Promise<CsvFile> {
  const verifier = alias(user, "verifier");

  if (dataset === "payments") {
    const headers = [
      "Paid at",
      "Roll number",
      "Student",
      "Hostel",
      "Academic year",
      "Amount",
      "Status",
      "Mode",
      "Payer",
      "Transaction ref",
      "Verified at",
      "Verified by",
    ];
    const rows = await db
      .select({
        paidAt: feePayments.paidAt,
        rollNumber: studentProfiles.rollNumber,
        studentName: user.name,
        hostelCode: hostels.code,
        yearLabel: academicYears.label,
        amount: feePayments.amount,
        status: feePayments.status,
        mode: feePayments.mode,
        payerName: feePayments.payerName,
        transactionRef: feePayments.transactionRef,
        verifiedAt: feePayments.verifiedAt,
        verifiedByName: verifier.name,
      })
      .from(feePayments)
      .innerJoin(studentProfiles, eq(feePayments.studentId, studentProfiles.id))
      .innerJoin(user, eq(studentProfiles.userId, user.id))
      .innerJoin(feeAssignments, eq(feePayments.feeAssignmentId, feeAssignments.id))
      .innerJoin(feeStructures, eq(feeAssignments.feeStructureId, feeStructures.id))
      .innerJoin(hostels, eq(feeStructures.hostelId, hostels.id))
      .innerJoin(academicYears, eq(feeAssignments.academicYearId, academicYears.id))
      .leftJoin(verifier, eq(feePayments.verifiedById, verifier.id))
      .orderBy(desc(feePayments.paidAt), asc(studentProfiles.rollNumber));
    return csvFile(
      "fees-payments",
      headers,
      rows.map((row) => [
        row.paidAt,
        row.rollNumber,
        row.studentName,
        row.hostelCode,
        row.yearLabel,
        row.amount,
        row.status,
        row.mode,
        row.payerName ?? "",
        row.transactionRef ?? "",
        timestamp(row.verifiedAt),
        row.verifiedByName ?? "",
      ]),
      todayStamp(),
    );
  }

  const headers = ["Receipt number", "Issued at", "Year", "Hostel", "Roll number", "Student", "Amount"];
  const rows = await db
    .select({
      number: receipts.number,
      issuedAt: receipts.issuedAt,
      year: receipts.year,
      hostelCode: hostels.code,
      rollNumber: studentProfiles.rollNumber,
      studentName: user.name,
      amount: feePayments.amount,
    })
    .from(receipts)
    .innerJoin(feePayments, eq(receipts.paymentId, feePayments.id))
    .innerJoin(studentProfiles, eq(feePayments.studentId, studentProfiles.id))
    .innerJoin(user, eq(studentProfiles.userId, user.id))
    .innerJoin(hostels, eq(receipts.hostelId, hostels.id))
    .orderBy(desc(receipts.issuedAt));
  return csvFile(
    "fees-receipts",
    headers,
    rows.map((row) => [
      row.number,
      timestamp(row.issuedAt),
      row.year,
      row.hostelCode,
      row.rollNumber,
      row.studentName,
      row.amount,
    ]),
    todayStamp(),
  );
}

export const exportsRouter = router({
  general: roleProcedure("rector", "administrator")
    .input(
      z.object({
        dataset: z.enum(GENERAL_DATASETS),
        hostelId: uuid.optional(),
        from: dateSchema.optional(),
        to: dateSchema.optional(),
      }),
    )
    .query(async ({ ctx, input }) => {
      const hostelIds = await generalHostelIds(ctx, input.hostelId);
      return generalCsv(ctx.db, hostelIds, input.dataset, input.from, input.to);
    }),

  mess: roleProcedure("mess_manager", "administrator")
    .input(
      z.object({
        dataset: z.enum(MESS_DATASETS),
        messId: uuid.optional(),
        month: monthSchema.optional(),
      }),
    )
    .query(async ({ ctx, input }) => {
      const messIds = await messIdsFor(ctx, input.messId);
      return messCsv(ctx.db, messIds, input.dataset, input.month ?? istMonthOf());
    }),

  fees: roleProcedure("accountant", "administrator")
    .input(z.object({ dataset: z.enum(FEE_DATASETS) }))
    .query(async ({ ctx, input }) => feeCsv(ctx.db, input.dataset)),
});
