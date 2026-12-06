import "dotenv/config";
import { eq } from "drizzle-orm";
import { auth } from "@hostel/auth";
import { client, db } from "@hostel/db";
import {
  academicYears,
  beds,
  feeStructures,
  floors,
  hostels,
  mealSlots,
  messHostels,
  messes,
  registrationWindows,
  reservationCategories,
  roleAssignments,
  rooms,
  settings,
  user,
  watchmanAssignments,
  zoneHostels,
  zones,
} from "@hostel/db/schema";

// Set SEED_STAFF_PASSWORD when seeding a real deployment; the default is for local dev only.
const DEFAULT_PASSWORD = process.env.SEED_STAFF_PASSWORD || "ChangeMe123!";
process.env.SEED_STAFF_SIGNUP = "1";

type HostelSeed = {
  code: string;
  name: string;
  type: "girls" | "boys";
  floors: number;
  roomsPerFloor: number;
  bedsPerRoom: number;
};

const HOSTEL_SEEDS: HostelSeed[] = [
  {
    code: "A",
    name: "Block A",
    type: "girls",
    floors: 5,
    roomsPerFloor: 10,
    bedsPerRoom: 4,
  },
  {
    code: "E",
    name: "Block E",
    type: "girls",
    floors: 7,
    roomsPerFloor: 11,
    bedsPerRoom: 3,
  },
  {
    code: "C",
    name: "Block C",
    type: "boys",
    floors: 5,
    roomsPerFloor: 10,
    bedsPerRoom: 4,
  },
  {
    code: "D",
    name: "Block D",
    type: "boys",
    floors: 5,
    roomsPerFloor: 10,
    bedsPerRoom: 4,
  },
  {
    code: "PG",
    name: "PG Block",
    type: "boys",
    floors: 6,
    roomsPerFloor: 32,
    bedsPerRoom: 3,
  },
];

const MESS_SEEDS = [
  {
    code: "M1",
    name: "Mess-1 (Block A + E)",
    hostels: ["A", "E"],
    dailyRate: "95.00",
  },
  {
    code: "M2",
    name: "Mess-2 (Block C + D)",
    hostels: ["C", "D"],
    dailyRate: "90.00",
  },
  { code: "M3", name: "Mess-3 (PG)", hostels: ["PG"], dailyRate: "110.00" },
];

const ZONE_SEEDS = [
  { code: "PG", name: "PG Gate", hostels: ["PG"] },
  { code: "C", name: "Block C Gate", hostels: ["C"] },
  { code: "D", name: "Block D Gate", hostels: ["D"] },
  { code: "GIRLS", name: "Girls Gate (A + E)", hostels: ["A", "E"] },
];

const RESERVATION_CATEGORIES = [
  ["OPEN", "Open"],
  ["OBC", "OBC"],
  ["SCST", "SC/ST"],
  ["EWS", "EWS"],
  ["TFWS", "TFWS"],
  ["JK", "JK"],
  ["GULF", "Gulf"],
  ["NRI", "NRI"],
  ["OCI", "OCI"],
  ["PWD", "PwD"],
  ["ORPHAN", "Orphan"],
] as const;

const SETTINGS: Array<{ key: string; value: unknown }> = [
  { key: "curfew.weekday", value: "22:00" },
  { key: "curfew.weekend", value: "23:00" },
  { key: "offer_expiry_hours", value: 72 },
  { key: "mess.skipCaps", value: { breakfast: 10, lunchDinner: 5 } },
  { key: "mess.rateSplit", value: { breakfast: 20, lunch: 40, dinner: 40 } },
  { key: "platform.defaultLocale", value: "en" },
  { key: "platform.name", value: "VJTI Hostel Management" },
];

async function firstOrNull<T>(rows: T[]): Promise<T | null> {
  return rows.length > 0 ? rows[0]! : null;
}

async function seedStructure(): Promise<Map<string, string>> {
  const hostelIds = new Map<string, string>();

  for (const seed of HOSTEL_SEEDS) {
    let hostelId = await firstOrNull(
      await db
        .select({ id: hostels.id })
        .from(hostels)
        .where(eq(hostels.code, seed.code))
        .limit(1),
    ).then((row) => row?.id);

    if (!hostelId) {
      const [inserted] = await db
        .insert(hostels)
        .values({ code: seed.code, name: seed.name, type: seed.type })
        .returning({ id: hostels.id });
      hostelId = inserted!.id;
      console.log(`  + hostel ${seed.code}`);
    }

    hostelIds.set(seed.code, hostelId);

    const existingFloor = await db
      .select({ id: floors.id })
      .from(floors)
      .where(eq(floors.hostelId, hostelId))
      .limit(1);

    if (existingFloor.length > 0) {
      continue;
    }

    const floorRows = await db
      .insert(floors)
      .values(
        Array.from({ length: seed.floors }, (_, index) => ({
          hostelId: hostelId!,
          number: index + 1,
        })),
      )
      .returning({ id: floors.id, number: floors.number });

    const roomValues = floorRows.flatMap((floor) =>
      Array.from({ length: seed.roomsPerFloor }, (_, index) => ({
        hostelId: hostelId!,
        floorId: floor.id,
        number: String(floor.number * 100 + index + 1),
        capacity: seed.bedsPerRoom,
      })),
    );

    const roomRows = await db
      .insert(rooms)
      .values(roomValues)
      .returning({ id: rooms.id });

    const bedValues = roomRows.flatMap((room) =>
      Array.from({ length: seed.bedsPerRoom }, (_, index) => ({
        roomId: room.id,
        label: String.fromCharCode(65 + index),
      })),
    );

    await db.insert(beds).values(bedValues);
    console.log(
      `  + ${seed.code}: ${floorRows.length} floors, ${roomRows.length} rooms, ${bedValues.length} beds`,
    );
  }

  return hostelIds;
}

async function seedMesses(
  hostelIds: Map<string, string>,
): Promise<Map<string, string>> {
  const messIds = new Map<string, string>();

  for (const seed of MESS_SEEDS) {
    let messId = await firstOrNull(
      await db
        .select({ id: messes.id })
        .from(messes)
        .where(eq(messes.code, seed.code))
        .limit(1),
    ).then((row) => row?.id);

    if (!messId) {
      const [inserted] = await db
        .insert(messes)
        .values({
          code: seed.code,
          name: seed.name,
          dailyRate: seed.dailyRate,
          breakfastShare: 20,
          lunchShare: 40,
          dinnerShare: 40,
        })
        .returning({ id: messes.id });
      messId = inserted!.id;
      console.log(`  + mess ${seed.code}`);
    }

    messIds.set(seed.code, messId);

    const existingSlots = await db
      .select({ id: mealSlots.id })
      .from(mealSlots)
      .where(eq(mealSlots.messId, messId))
      .limit(1);

    if (existingSlots.length === 0) {
      await db.insert(mealSlots).values([
        { messId, meal: "breakfast", startTime: "07:30", endTime: "09:30" },
        { messId, meal: "lunch", startTime: "12:00", endTime: "14:30" },
        { messId, meal: "dinner", startTime: "19:00", endTime: "21:30" },
      ]);
    }

    for (const hostelCode of seed.hostels) {
      const hostelId = hostelIds.get(hostelCode);
      if (!hostelId) continue;
      await db
        .insert(messHostels)
        .values({ messId, hostelId })
        .onConflictDoNothing();
    }
  }

  return messIds;
}

async function seedZones(
  hostelIds: Map<string, string>,
): Promise<Map<string, string>> {
  const zoneIds = new Map<string, string>();

  for (const seed of ZONE_SEEDS) {
    let zoneId = await firstOrNull(
      await db
        .select({ id: zones.id })
        .from(zones)
        .where(eq(zones.code, seed.code))
        .limit(1),
    ).then((row) => row?.id);

    if (!zoneId) {
      const [inserted] = await db
        .insert(zones)
        .values({ code: seed.code, name: seed.name })
        .returning({ id: zones.id });
      zoneId = inserted!.id;
      console.log(`  + zone ${seed.code}`);
    }

    zoneIds.set(seed.code, zoneId);

    for (const hostelCode of seed.hostels) {
      const hostelId = hostelIds.get(hostelCode);
      if (!hostelId) continue;
      await db
        .insert(zoneHostels)
        .values({ zoneId, hostelId })
        .onConflictDoNothing();
    }
  }

  return zoneIds;
}

async function ensureUser(email: string, name: string): Promise<string> {
  const existing = await firstOrNull(
    await db
      .select({ id: user.id })
      .from(user)
      .where(eq(user.email, email))
      .limit(1),
  );
  if (existing) return existing.id;

  const result = await auth.api.signUpEmail({
    body: { email, password: DEFAULT_PASSWORD, name },
  });

  if (!result?.user?.id) {
    throw new Error(`Could not create user ${email}`);
  }

  console.log(`  + user ${email}`);
  return result.user.id;
}

async function assignRole(
  userId: string,
  role: (typeof roleAssignments.$inferInsert)["role"],
  scope: { hostelId?: string | null; messId?: string | null } = {},
): Promise<void> {
  const existing = await db
    .select({
      role: roleAssignments.role,
      hostelId: roleAssignments.hostelId,
      messId: roleAssignments.messId,
    })
    .from(roleAssignments)
    .where(eq(roleAssignments.userId, userId));

  const alreadyAssigned = existing.some(
    (row) =>
      row.role === role &&
      (row.hostelId ?? null) === (scope.hostelId ?? null) &&
      (row.messId ?? null) === (scope.messId ?? null),
  );

  if (alreadyAssigned) return;

  await db.insert(roleAssignments).values({
    userId,
    role,
    hostelId: scope.hostelId ?? null,
    messId: scope.messId ?? null,
  });
}

async function seedReferenceData(): Promise<void> {
  await db
    .insert(reservationCategories)
    .values(RESERVATION_CATEGORIES.map(([code, name]) => ({ code, name })))
    .onConflictDoNothing();

  await db.insert(settings).values(SETTINGS).onConflictDoNothing();

  let academicYearId = await firstOrNull(
    await db
      .select({ id: academicYears.id })
      .from(academicYears)
      .where(eq(academicYears.label, "2026-27"))
      .limit(1),
  ).then((row) => row?.id);

  if (!academicYearId) {
    const [inserted] = await db
      .insert(academicYears)
      .values({
        label: "2026-27",
        startsOn: "2026-07-01",
        endsOn: "2027-06-30",
        isActive: true,
      })
      .returning({ id: academicYears.id });
    academicYearId = inserted!.id;
    console.log("  + academic year 2026-27");
  }

  const existingWindow = await db
    .select({ id: registrationWindows.id })
    .from(registrationWindows)
    .where(eq(registrationWindows.academicYearId, academicYearId))
    .limit(1);

  if (existingWindow.length === 0) {
    await db.insert(registrationWindows).values({
      academicYearId,
      registrationOpensAt: new Date("2026-06-01T00:00:00+05:30"),
      registrationClosesAt: new Date("2026-06-30T23:59:59+05:30"),
      feeOpensAt: new Date("2026-06-01T00:00:00+05:30"),
      feeClosesAt: new Date("2026-07-15T23:59:59+05:30"),
    });
    console.log("  + registration window");
  }
}

async function seedStaff(
  hostelIds: Map<string, string>,
  messIds: Map<string, string>,
  zoneIds: Map<string, string>,
): Promise<void> {
  const admin = await ensureUser("admin@vjti.ac.in", "Administrator");
  await assignRole(admin, "administrator");

  for (const hostel of HOSTEL_SEEDS) {
    const slug = hostel.code.toLowerCase();
    const hostelId = hostelIds.get(hostel.code);
    const rector = await ensureUser(`rector.${slug}@vjti.ac.in`, `Rector ${hostel.name}`);
    await assignRole(rector, "rector", { hostelId });

    const warden = await ensureUser(`warden.${slug}@vjti.ac.in`, `Warden ${hostel.name}`);
    await assignRole(warden, "warden", { hostelId });
  }

  const allocator = await ensureUser("allocator@vjti.ac.in", "Allocator");
  await assignRole(allocator, "allocator");

  const messManagers: Array<[string, string, string | undefined]> = [
    ["mess1@vjti.ac.in", "Mess Manager 1", messIds.get("M1")],
    ["mess2@vjti.ac.in", "Mess Manager 2", messIds.get("M2")],
    ["mess3@vjti.ac.in", "Mess Manager 3", messIds.get("M3")],
  ];

  for (const [email, name, messId] of messManagers) {
    const messManager = await ensureUser(email, name);
    await assignRole(messManager, "mess_manager", { messId });
  }

  const messStaffMembers: Array<[string, string, string | undefined]> = [
    ["messstaff1@vjti.ac.in", "Mess Staff 1", messIds.get("M1")],
    ["messstaff2@vjti.ac.in", "Mess Staff 2", messIds.get("M2")],
    ["messstaff3@vjti.ac.in", "Mess Staff 3", messIds.get("M3")],
  ];

  for (const [email, name, messId] of messStaffMembers) {
    const messStaff = await ensureUser(email, name);
    await assignRole(messStaff, "mess_staff", { messId });
  }

  const accountant = await ensureUser("accounts@vjti.ac.in", "Accountant");
  await assignRole(accountant, "accountant");

  const watchmen: Array<[string, string, string]> = [
    ["watchman.girls@vjti.ac.in", "Watchman Girls", "GIRLS"],
    ["watchman.pg@vjti.ac.in", "Watchman PG", "PG"],
    ["watchman.c@vjti.ac.in", "Watchman C", "C"],
    ["watchman.d@vjti.ac.in", "Watchman D", "D"],
  ];

  for (const [email, name, zoneCode] of watchmen) {
    const userId = await ensureUser(email, name);
    const zoneId = zoneIds.get(zoneCode);
    await assignRole(userId, "watchman");
    if (zoneId) {
      await db
        .insert(watchmanAssignments)
        .values({ zoneId, userId })
        .onConflictDoNothing();
    }
  }
}

async function seedFees(hostelIds: Map<string, string>): Promise<void> {
  const [year] = await db
    .select({ id: academicYears.id })
    .from(academicYears)
    .where(eq(academicYears.isActive, true))
    .limit(1);
  const [open] = await db
    .select({ id: reservationCategories.id })
    .from(reservationCategories)
    .where(eq(reservationCategories.code, "OPEN"))
    .limit(1);

  if (!year || !open) return;

  const amounts: Record<string, string> = {
    A: "25000.00",
    E: "25000.00",
    C: "30000.00",
    D: "30000.00",
    PG: "45000.00",
  };

  for (const [code, amount] of Object.entries(amounts)) {
    const hostelId = hostelIds.get(code);
    if (!hostelId) continue;

    const inserted = await db
      .insert(feeStructures)
      .values({
        academicYearId: year.id,
        hostelId,
        categoryId: open.id,
        amount,
      })
      .onConflictDoNothing()
      .returning({ id: feeStructures.id });

    if (inserted.length > 0) {
      console.log(`  + fee structure ${code} / OPEN / ₹${amount}`);
    }
  }
}

async function main(): Promise<void> {
  console.log("Seeding hostel management database...");

  if (!process.env.DATABASE_URL) {
    console.warn(
      "DATABASE_URL is not set. Set it in .env (see .env.example) before seeding.",
    );
  }

  console.log("Reference data");
  await seedReferenceData();

  console.log("Hostel structure");
  const hostelIds = await seedStructure();

  console.log("Messes");
  const messIds = await seedMesses(hostelIds);

  console.log("Security zones");
  const zoneIds = await seedZones(hostelIds);

  console.log("Staff accounts");
  await seedStaff(hostelIds, messIds, zoneIds);

  console.log("Fee structures");
  await seedFees(hostelIds);

  console.log(
    process.env.SEED_STAFF_PASSWORD
      ? "Done. New staff accounts use SEED_STAFF_PASSWORD."
      : `Done. Seeded staff password: ${DEFAULT_PASSWORD}`,
  );
}

main()
  .catch((error) => {
    console.error("Seed failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await client.end({ timeout: 5 });
  });
