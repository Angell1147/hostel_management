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
import { hostelTypeEnum } from "./enums";

export const hostels = pgTable("hostel", {
  id: uuid("id").primaryKey().defaultRandom(),
  code: text("code").notNull().unique(),
  name: text("name").notNull(),
  type: hostelTypeEnum("type").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const floors = pgTable(
  "floor",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    hostelId: uuid("hostel_id")
      .notNull()
      .references(() => hostels.id, { onDelete: "cascade" }),
    number: integer("number").notNull(),
  },
  (table) => [uniqueIndex("floor_hostel_number_uq").on(table.hostelId, table.number)],
);

export const rooms = pgTable(
  "room",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    hostelId: uuid("hostel_id")
      .notNull()
      .references(() => hostels.id, { onDelete: "cascade" }),
    floorId: uuid("floor_id")
      .notNull()
      .references(() => floors.id, { onDelete: "cascade" }),
    number: text("number").notNull(),
    capacity: integer("capacity").notNull(),
  },
  (table) => [
    uniqueIndex("room_hostel_number_uq").on(table.hostelId, table.number),
    index("room_floor_idx").on(table.floorId),
  ],
);

export const beds = pgTable(
  "bed",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    roomId: uuid("room_id")
      .notNull()
      .references(() => rooms.id, { onDelete: "cascade" }),
    label: text("label").notNull(),
    isOccupied: boolean("is_occupied").notNull().default(false),
  },
  (table) => [uniqueIndex("bed_room_label_uq").on(table.roomId, table.label)],
);

export const zones = pgTable("zone", {
  id: uuid("id").primaryKey().defaultRandom(),
  code: text("code").notNull().unique(),
  name: text("name").notNull(),
});

export const zoneHostels = pgTable(
  "zone_hostel",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    zoneId: uuid("zone_id")
      .notNull()
      .references(() => zones.id, { onDelete: "cascade" }),
    hostelId: uuid("hostel_id")
      .notNull()
      .references(() => hostels.id, { onDelete: "cascade" }),
  },
  (table) => [uniqueIndex("zone_hostel_uq").on(table.zoneId, table.hostelId)],
);

export const watchmanAssignments = pgTable(
  "watchman_assignment",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    zoneId: uuid("zone_id")
      .notNull()
      .references(() => zones.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("watchman_zone_user_uq").on(table.zoneId, table.userId)],
);
