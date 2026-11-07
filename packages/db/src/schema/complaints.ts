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
  complaintCategoryEnum,
  complaintStatusEnum,
  feedbackTargetEnum,
  mealEnum,
} from "./enums";
import { hostels, rooms } from "./hostel";
import { messes } from "./mess";
import { studentProfiles } from "./student";

export const complaints = pgTable(
  "complaint",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    category: complaintCategoryEnum("category").notNull(),
    body: text("body").notNull(),
    status: complaintStatusEnum("status").notNull().default("open"),
    hostelId: uuid("hostel_id").references(() => hostels.id, { onDelete: "set null" }),
    roomId: uuid("room_id").references(() => rooms.id, { onDelete: "set null" }),
    authorId: text("author_id").references(() => user.id, { onDelete: "set null" }),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    closeReason: text("close_reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("complaint_status_idx").on(table.status, table.createdAt)],
);

export const complaintReplies = pgTable(
  "complaint_reply",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    complaintId: uuid("complaint_id")
      .notNull()
      .references(() => complaints.id, { onDelete: "cascade" }),
    authorId: text("author_id").references(() => user.id, { onDelete: "set null" }),
    body: text("body").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("complaint_reply_complaint_idx").on(table.complaintId)],
);

export const complaintAttachments = pgTable(
  "complaint_attachment",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    complaintId: uuid("complaint_id")
      .notNull()
      .references(() => complaints.id, { onDelete: "cascade" }),
    fileUrl: text("file_url").notNull(),
    fileName: text("file_name").notNull(),
    mimeType: text("mime_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
  },
  (table) => [index("complaint_attachment_complaint_idx").on(table.complaintId)],
);

export const complaintTrackingCodes = pgTable(
  "complaint_tracking_code",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    complaintId: uuid("complaint_id")
      .notNull()
      .references(() => complaints.id, { onDelete: "cascade" }),
    code: text("code").notNull().unique(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("complaint_tracking_complaint_uq").on(table.complaintId)],
);

export const feedback = pgTable(
  "feedback",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    studentId: uuid("student_id")
      .notNull()
      .references(() => studentProfiles.id, { onDelete: "cascade" }),
    target: feedbackTargetEnum("target").notNull(),
    messId: uuid("mess_id").references(() => messes.id, { onDelete: "set null" }),
    meal: mealEnum("meal"),
    rating: integer("rating").notNull(),
    comment: text("comment"),
    date: date("date").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("feedback_student_idx").on(table.studentId, table.date)],
);
