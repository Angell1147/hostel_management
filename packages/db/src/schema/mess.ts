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
  billStatusEnum,
  leaveStatusEnum,
  mealEnum,
  scanStatusEnum,
} from "./enums";
import { hostels } from "./hostel";

export const messes = pgTable("mess", {
  id: uuid("id").primaryKey().defaultRandom(),
  code: text("code").notNull().unique(),
  name: text("name").notNull(),
  dailyRate: numeric("daily_rate", { precision: 10, scale: 2 }).notNull().default("0"),
  breakfastShare: integer("breakfast_share").notNull().default(20),
  lunchShare: integer("lunch_share").notNull().default(40),
  dinnerShare: integer("dinner_share").notNull().default(40),
  subscriptionOpen: boolean("subscription_open").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const messHostels = pgTable(
  "mess_hostel",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    messId: uuid("mess_id")
      .notNull()
      .references(() => messes.id, { onDelete: "cascade" }),
    hostelId: uuid("hostel_id")
      .notNull()
      .references(() => hostels.id, { onDelete: "cascade" }),
  },
  (table) => [uniqueIndex("mess_hostel_uq").on(table.messId, table.hostelId)],
);

export const messMenus = pgTable("mess_menu", {
  id: uuid("id").primaryKey().defaultRandom(),
  messId: uuid("mess_id")
    .notNull()
    .references(() => messes.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  weekStart: date("week_start"),
  publishedAt: timestamp("published_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const menuItems = pgTable(
  "menu_item",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    menuId: uuid("menu_id")
      .notNull()
      .references(() => messMenus.id, { onDelete: "cascade" }),
    dayOfWeek: integer("day_of_week").notNull(),
    meal: mealEnum("meal").notNull(),
    name: text("name").notNull(),
    isVeg: boolean("is_veg").notNull().default(true),
  },
  (table) => [index("menu_item_menu_idx").on(table.menuId)],
);

export const mealSlots = pgTable(
  "meal_slot",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    messId: uuid("mess_id")
      .notNull()
      .references(() => messes.id, { onDelete: "cascade" }),
    meal: mealEnum("meal").notNull(),
    startTime: text("start_time").notNull(),
    endTime: text("end_time").notNull(),
  },
  (table) => [uniqueIndex("meal_slot_mess_meal_uq").on(table.messId, table.meal)],
);

export const subscriptions = pgTable(
  "subscription",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    messId: uuid("mess_id")
      .notNull()
      .references(() => messes.id, { onDelete: "cascade" }),
    month: text("month").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("subscription_user_mess_month_uq").on(table.userId, table.messId, table.month),
  ],
);

export const mealScans = pgTable(
  "meal_scan",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    scanId: text("scan_id").notNull().unique(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    messId: uuid("mess_id")
      .notNull()
      .references(() => messes.id, { onDelete: "cascade" }),
    meal: mealEnum("meal").notNull(),
    status: scanStatusEnum("status").notNull(),
    counted: boolean("counted").notNull().default(true),
    deviceId: text("device_id"),
    overrideById: text("override_by_id").references(() => user.id, { onDelete: "set null" }),
    scannedAt: timestamp("scanned_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("meal_scan_user_idx").on(table.userId, table.scannedAt),
    index("meal_scan_mess_idx").on(table.messId, table.scannedAt),
  ],
);

export const leaveRequests = pgTable(
  "leave_request",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    fromDate: date("from_date").notNull(),
    toDate: date("to_date").notNull(),
    reason: text("reason"),
    status: leaveStatusEnum("status").notNull().default("pending"),
    autoApproved: boolean("auto_approved").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("leave_request_user_idx").on(table.userId)],
);

export const mealSkips = pgTable(
  "meal_skip",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    messId: uuid("mess_id")
      .notNull()
      .references(() => messes.id, { onDelete: "cascade" }),
    date: date("date").notNull(),
    meal: mealEnum("meal").notNull(),
    source: text("source").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("meal_skip_uq").on(table.userId, table.date, table.meal)],
);

export const messBills = pgTable(
  "mess_bill",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    messId: uuid("mess_id")
      .notNull()
      .references(() => messes.id, { onDelete: "cascade" }),
    month: text("month").notNull(),
    daysInMonth: integer("days_in_month").notNull(),
    dailyRate: numeric("daily_rate", { precision: 10, scale: 2 }).notNull(),
    refund: numeric("refund", { precision: 10, scale: 2 }).notNull().default("0"),
    payable: numeric("payable", { precision: 10, scale: 2 }).notNull(),
    status: billStatusEnum("status").notNull().default("draft"),
    generatedAt: timestamp("generated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("mess_bill_user_mess_month_uq").on(table.userId, table.messId, table.month)],
);

export const guestMeals = pgTable(
  "guest_meal",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    messId: uuid("mess_id")
      .notNull()
      .references(() => messes.id, { onDelete: "cascade" }),
    meal: mealEnum("meal").notNull(),
    guestName: text("guest_name").notNull(),
    guestPhone: text("guest_phone"),
    payerType: text("payer_type").notNull().default("outside"),
    amount: numeric("amount", { precision: 10, scale: 2 }).notNull(),
    recordedById: text("recorded_by_id").references(() => user.id, { onDelete: "set null" }),
    servedAt: timestamp("served_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("guest_meal_mess_served_idx").on(table.messId, table.servedAt)],
);
