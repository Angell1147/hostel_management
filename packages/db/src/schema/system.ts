import {
  boolean,
  date,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

export const settings = pgTable("setting", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const academicYears = pgTable("academic_year", {
  id: uuid("id").primaryKey().defaultRandom(),
  label: text("label").notNull().unique(),
  startsOn: date("starts_on").notNull(),
  endsOn: date("ends_on").notNull(),
  isActive: boolean("is_active").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const registrationWindows = pgTable("registration_window", {
  id: uuid("id").primaryKey().defaultRandom(),
  academicYearId: uuid("academic_year_id")
    .notNull()
    .references(() => academicYears.id, { onDelete: "cascade" }),
  registrationOpensAt: timestamp("registration_opens_at", { withTimezone: true }).notNull(),
  registrationClosesAt: timestamp("registration_closes_at", { withTimezone: true }).notNull(),
  feeOpensAt: timestamp("fee_opens_at", { withTimezone: true }).notNull(),
  feeClosesAt: timestamp("fee_closes_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
