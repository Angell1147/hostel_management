import {
  date,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { user } from "./auth";
import {
  attendanceStatusEnum,
  gateDirectionEnum,
  outpassStatusEnum,
  staffLeaveStatusEnum,
} from "./enums";
import { hostels, zones } from "./hostel";
import { studentProfiles } from "./student";

export const attendanceNights = pgTable(
  "attendance_night",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    hostelId: uuid("hostel_id")
      .notNull()
      .references(() => hostels.id, { onDelete: "cascade" }),
    date: date("date").notNull(),
    markedById: text("marked_by_id").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("attendance_night_hostel_date_uq").on(table.hostelId, table.date)],
);

export const attendanceRecords = pgTable(
  "attendance_record",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    nightId: uuid("night_id")
      .notNull()
      .references(() => attendanceNights.id, { onDelete: "cascade" }),
    studentId: uuid("student_id")
      .notNull()
      .references(() => studentProfiles.id, { onDelete: "cascade" }),
    status: attendanceStatusEnum("status").notNull(),
    note: text("note"),
  },
  (table) => [uniqueIndex("attendance_record_uq").on(table.nightId, table.studentId)],
);

export const outpasses = pgTable(
  "outpass",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    studentId: uuid("student_id")
      .notNull()
      .references(() => studentProfiles.id, { onDelete: "cascade" }),
    hostelId: uuid("hostel_id")
      .notNull()
      .references(() => hostels.id, { onDelete: "cascade" }),
    destination: text("destination").notNull(),
    placeOfStay: text("place_of_stay").notNull(),
    reason: text("reason").notNull(),
    guardianName: text("guardian_name").notNull(),
    guardianPhone: text("guardian_phone").notNull(),
    leaveAt: timestamp("leave_at", { withTimezone: true }).notNull(),
    expectedReturnAt: timestamp("expected_return_at", { withTimezone: true }).notNull(),
    approvedById: text("approved_by_id").references(() => user.id, { onDelete: "set null" }),
    decisionRemark: text("decision_remark"),
    status: outpassStatusEnum("status").notNull().default("pending"),
    qrToken: text("qr_token").notNull().unique(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("outpass_student_idx").on(table.studentId)],
);

export const outpassDelegations = pgTable("outpass_delegation", {
  id: uuid("id").primaryKey().defaultRandom(),
  delegatorId: text("delegator_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  delegateId: text("delegate_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
  endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const gateLogs = pgTable(
  "gate_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    outpassId: uuid("outpass_id")
      .notNull()
      .references(() => outpasses.id, { onDelete: "cascade" }),
    direction: gateDirectionEnum("direction").notNull(),
    scannedById: text("scanned_by_id").references(() => user.id, { onDelete: "set null" }),
    scannedAt: timestamp("scanned_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("gate_log_outpass_idx").on(table.outpassId)],
);

export const visitorLogs = pgTable(
  "visitor_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    zoneId: uuid("zone_id")
      .notNull()
      .references(() => zones.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    phone: text("phone").notNull(),
    photoUrl: text("photo_url"),
    idProofNumber: text("id_proof_number").notNull(),
    hostStudentId: uuid("host_student_id").references(() => studentProfiles.id, {
      onDelete: "set null",
    }),
    purpose: text("purpose"),
    inAt: timestamp("in_at", { withTimezone: true }).notNull().defaultNow(),
    outAt: timestamp("out_at", { withTimezone: true }),
    createdById: text("created_by_id").references(() => user.id, { onDelete: "set null" }),
  },
  (table) => [index("visitor_log_zone_idx").on(table.zoneId, table.inAt)],
);

export const staffLeaveRequests = pgTable(
  "staff_leave_request",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    fromDate: date("from_date").notNull(),
    toDate: date("to_date").notNull(),
    reason: text("reason"),
    status: staffLeaveStatusEnum("status").notNull().default("pending"),
    level: integer("level").notNull().default(1),
    approvedById: text("approved_by_id").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("staff_leave_user_idx").on(table.userId)],
);
