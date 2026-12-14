import {
  boolean,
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
import {
  applicationStatusEnum,
  documentTypeEnum,
  genderEnum,
  offerStatusEnum,
  residentStatusEnum,
} from "./enums";
import { beds, hostels, rooms } from "./hostel";
import { academicYears } from "./system";

export const reservationCategories = pgTable("reservation_category", {
  id: uuid("id").primaryKey().defaultRandom(),
  code: text("code").notNull().unique(),
  name: text("name").notNull(),
});

export const studentProfiles = pgTable(
  "student_profile",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .unique()
      .references(() => user.id, { onDelete: "cascade" }),
    // Optional for FY students who have not been given one yet (D-140).
    rollNumber: text("roll_number").unique(),
    branch: text("branch").notNull(),
    admissionYear: integer("admission_year").notNull(),
    studyYear: integer("study_year").notNull(),
    isDsy: boolean("is_dsy").notNull().default(false),
    gender: genderEnum("gender").notNull(),
    phone: text("phone"),
    address: text("address"),
    bloodGroup: text("blood_group"),
    cetPercentile: numeric("cet_percentile", { precision: 5, scale: 2 }),
    diplomaPercentage: numeric("diploma_percentage", {
      precision: 5,
      scale: 2,
    }),
    cgpa: numeric("cgpa", { precision: 4, scale: 2 }),
    graduationYear: integer("graduation_year"),
    status: residentStatusEnum("status").notNull().default("applicant"),
    photoUrl: text("photo_url"),
    reservationCategoryId: uuid("reservation_category_id").references(
      () => reservationCategories.id,
      { onDelete: "set null" },
    ),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("student_profile_branch_idx").on(table.branch),
    index("student_profile_status_idx").on(table.status),
  ],
);

export const guardians = pgTable("guardian", {
  id: uuid("id").primaryKey().defaultRandom(),
  studentId: uuid("student_id")
    .notNull()
    .references(() => studentProfiles.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  relation: text("relation").notNull(),
  phone1: text("phone1").notNull(),
  phone2: text("phone2"),
  address: text("address"),
});

export const documents = pgTable(
  "document",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    studentId: uuid("student_id")
      .notNull()
      .references(() => studentProfiles.id, { onDelete: "cascade" }),
    type: documentTypeEnum("type").notNull(),
    fileUrl: text("file_url").notNull(),
    verified: boolean("verified").notNull().default(false),
    verifiedById: text("verified_by_id").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [index("document_student_idx").on(table.studentId)],
);

export const applications = pgTable(
  "application",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    studentId: uuid("student_id")
      .notNull()
      .references(() => studentProfiles.id, { onDelete: "cascade" }),
    academicYearId: uuid("academic_year_id")
      .notNull()
      .references(() => academicYears.id, { onDelete: "cascade" }),
    status: applicationStatusEnum("status").notNull().default("applied"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("application_student_year_uq").on(
      table.studentId,
      table.academicYearId,
    ),
  ],
);

export const allotmentGroups = pgTable("allotment_group", {
  id: uuid("id").primaryKey().defaultRandom(),
  leaderStudentId: uuid("leader_student_id")
    .notNull()
    .references(() => studentProfiles.id, { onDelete: "cascade" }),
  academicYearId: uuid("academic_year_id")
    .notNull()
    .references(() => academicYears.id, { onDelete: "cascade" }),
  avgCgpa: numeric("avg_cgpa", { precision: 4, scale: 2 }),
  // Set for a carry-forward group: the room its members want to keep (D-117).
  retainRoomId: uuid("retain_room_id").references(() => rooms.id, { onDelete: "set null" }),
  status: text("status").notNull().default("forming"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const groupMembers = pgTable(
  "group_member",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    groupId: uuid("group_id")
      .notNull()
      .references(() => allotmentGroups.id, { onDelete: "cascade" }),
    studentId: uuid("student_id")
      .notNull()
      .references(() => studentProfiles.id, { onDelete: "cascade" }),
  },
  (table) => [
    uniqueIndex("group_member_uq").on(table.groupId, table.studentId),
  ],
);

export const blockPreferences = pgTable(
  "block_preference",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    applicationId: uuid("application_id")
      .notNull()
      .references(() => applications.id, { onDelete: "cascade" }),
    hostelId: uuid("hostel_id")
      .notNull()
      .references(() => hostels.id, { onDelete: "cascade" }),
    rank: integer("rank").notNull(),
  },
  (table) => [
    uniqueIndex("block_preference_application_rank_uq").on(
      table.applicationId,
      table.rank,
    ),
  ],
);

export const ranklistEntries = pgTable(
  "ranklist_entry",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    applicationId: uuid("application_id")
      .notNull()
      .references(() => applications.id, { onDelete: "cascade" }),
    academicYearId: uuid("academic_year_id")
      .notNull()
      .references(() => academicYears.id, { onDelete: "cascade" }),
    rank: integer("rank").notNull(),
    score: numeric("score", { precision: 6, scale: 2 }).notNull(),
    published: boolean("published").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [uniqueIndex("ranklist_application_uq").on(table.applicationId)],
);

export const allotmentOffers = pgTable(
  "allotment_offer",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    studentId: uuid("student_id")
      .notNull()
      .references(() => studentProfiles.id, { onDelete: "cascade" }),
    academicYearId: uuid("academic_year_id")
      .notNull()
      .references(() => academicYears.id, { onDelete: "cascade" }),
    hostelId: uuid("hostel_id")
      .notNull()
      .references(() => hostels.id, { onDelete: "cascade" }),
    roomId: uuid("room_id")
      .notNull()
      .references(() => rooms.id, { onDelete: "cascade" }),
    bedId: uuid("bed_id")
      .notNull()
      .references(() => beds.id, { onDelete: "cascade" }),
    status: offerStatusEnum("status").notNull().default("pending"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [index("allotment_offer_student_idx").on(table.studentId)],
);

export const allocations = pgTable(
  "allocation",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    studentId: uuid("student_id")
      .notNull()
      .references(() => studentProfiles.id, { onDelete: "cascade" }),
    academicYearId: uuid("academic_year_id")
      .notNull()
      .references(() => academicYears.id, { onDelete: "cascade" }),
    hostelId: uuid("hostel_id")
      .notNull()
      .references(() => hostels.id, { onDelete: "cascade" }),
    roomId: uuid("room_id")
      .notNull()
      .references(() => rooms.id, { onDelete: "cascade" }),
    bedId: uuid("bed_id")
      .notNull()
      .references(() => beds.id, { onDelete: "cascade" }),
    startDate: date("start_date").notNull(),
    endDate: date("end_date"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("allocation_bed_active_uq").on(table.bedId, table.startDate),
    index("allocation_student_idx").on(table.studentId),
  ],
);

export const roomHistory = pgTable(
  "room_history",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    studentId: uuid("student_id")
      .notNull()
      .references(() => studentProfiles.id, { onDelete: "cascade" }),
    hostelId: uuid("hostel_id")
      .notNull()
      .references(() => hostels.id, { onDelete: "cascade" }),
    roomId: uuid("room_id")
      .notNull()
      .references(() => rooms.id, { onDelete: "cascade" }),
    fromDate: date("from_date").notNull(),
    toDate: date("to_date"),
    reason: text("reason"),
  },
  (table) => [index("room_history_student_idx").on(table.studentId)],
);
