import {
  boolean,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { user } from "./auth";
import { noticeCategoryEnum, noticeScopeEnum } from "./enums";
import { hostels } from "./hostel";
import { messes } from "./mess";

export const notices = pgTable(
  "notice",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    scope: noticeScopeEnum("scope").notNull(),
    hostelId: uuid("hostel_id").references(() => hostels.id, { onDelete: "cascade" }),
    messId: uuid("mess_id").references(() => messes.id, { onDelete: "cascade" }),
    category: noticeCategoryEnum("category").notNull().default("general"),
    title: text("title").notNull(),
    body: text("body").notNull(),
    pinned: boolean("pinned").notNull().default(false),
    publishAt: timestamp("publish_at", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    authorId: text("author_id").references(() => user.id, { onDelete: "set null" }),
    editedAt: timestamp("edited_at", { withTimezone: true }),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    // Set once readers were notified; scheduled notices are notified when they go live.
    notifiedAt: timestamp("notified_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("notice_scope_idx").on(table.scope, table.publishAt)],
);

export const noticeAttachments = pgTable(
  "notice_attachment",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    noticeId: uuid("notice_id")
      .notNull()
      .references(() => notices.id, { onDelete: "cascade" }),
    fileUrl: text("file_url").notNull(),
    fileName: text("file_name").notNull(),
    mimeType: text("mime_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
  },
  (table) => [index("notice_attachment_notice_idx").on(table.noticeId)],
);

export const noticeReads = pgTable(
  "notice_read",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    noticeId: uuid("notice_id")
      .notNull()
      .references(() => notices.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    readAt: timestamp("read_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("notice_read_uq").on(table.noticeId, table.userId)],
);
