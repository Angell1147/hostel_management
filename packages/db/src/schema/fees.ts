import {
  date,
  index,
  integer,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { user } from "./auth";
import { feeStatusEnum } from "./enums";
import { hostels } from "./hostel";
import { reservationCategories, studentProfiles } from "./student";
import { academicYears } from "./system";

export const feeStructures = pgTable(
  "fee_structure",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    academicYearId: uuid("academic_year_id")
      .notNull()
      .references(() => academicYears.id, { onDelete: "cascade" }),
    hostelId: uuid("hostel_id")
      .notNull()
      .references(() => hostels.id, { onDelete: "cascade" }),
    categoryId: uuid("category_id")
      .notNull()
      .references(() => reservationCategories.id, { onDelete: "restrict" }),
    amount: numeric("amount", { precision: 10, scale: 2 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("fee_structure_uq").on(
      table.academicYearId,
      table.hostelId,
      table.categoryId,
    ),
  ],
);

export const feeAssignments = pgTable(
  "fee_assignment",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    studentId: uuid("student_id")
      .notNull()
      .references(() => studentProfiles.id, { onDelete: "cascade" }),
    feeStructureId: uuid("fee_structure_id")
      .notNull()
      .references(() => feeStructures.id, { onDelete: "restrict" }),
    academicYearId: uuid("academic_year_id")
      .notNull()
      .references(() => academicYears.id, { onDelete: "cascade" }),
    amount: numeric("amount", { precision: 10, scale: 2 }).notNull(),
    status: feeStatusEnum("status").notNull().default("unpaid"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("fee_assignment_student_year_uq").on(
      table.studentId,
      table.academicYearId,
    ),
  ],
);

export const feePayments = pgTable(
  "fee_payment",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    feeAssignmentId: uuid("fee_assignment_id")
      .notNull()
      .references(() => feeAssignments.id, { onDelete: "cascade" }),
    studentId: uuid("student_id")
      .notNull()
      .references(() => studentProfiles.id, { onDelete: "cascade" }),
    amount: numeric("amount", { precision: 10, scale: 2 }).notNull(),
    paidAt: date("paid_at").notNull(),
    mode: text("mode").notNull().default("sb_collect"),
    payerName: text("payer_name"),
    transactionRef: text("transaction_ref"),
    receiptUrl: text("receipt_url"),
    status: feeStatusEnum("status").notNull().default("submitted"),
    verifiedById: text("verified_by_id").references(() => user.id, {
      onDelete: "set null",
    }),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [index("fee_payment_student_idx").on(table.studentId)],
);

export const receipts = pgTable(
  "receipt",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    paymentId: uuid("payment_id")
      .notNull()
      .unique()
      .references(() => feePayments.id, { onDelete: "cascade" }),
    number: text("number").notNull().unique(),
    hostelId: uuid("hostel_id")
      .notNull()
      .references(() => hostels.id, { onDelete: "restrict" }),
    year: integer("year").notNull(),
    issuedAt: timestamp("issued_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    pdfUrl: text("pdf_url"),
  },
  (table) => [index("receipt_hostel_year_idx").on(table.hostelId, table.year)],
);
