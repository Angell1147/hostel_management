import "dotenv/config";
import { eq, inArray } from "drizzle-orm";
import { createCaller } from "@hostel/api";
import { client, db } from "@hostel/db";
import type { Session } from "@hostel/auth";
import { allocations, beds, studentProfiles, user } from "@hostel/db/schema";

const DEFAULT_PASSWORD = "ChangeMe123!";

const RESIDENTS = [
  {
    name: "Test Resident A",
    email: "testresidenta_b23@it.vjti.ac.in",
    rollNumber: "240000001",
    gender: "female",
    hostelCode: "A",
  },
  {
    name: "Test Resident E",
    email: "testresidente_b23@ce.vjti.ac.in",
    rollNumber: "240000002",
    gender: "female",
    hostelCode: "E",
  },
  {
    name: "Test Resident C",
    email: "testresidentc_b23@it.vjti.ac.in",
    rollNumber: "240000003",
    gender: "male",
    hostelCode: "C",
  },
  {
    name: "Test Resident D",
    email: "testresidentd_b23@ce.vjti.ac.in",
    rollNumber: "240000004",
    gender: "male",
    hostelCode: "D",
  },
  {
    name: "Test Resident PG",
    email: "testresidentpg_b23@me.vjti.ac.in",
    rollNumber: "240000005",
    gender: "male",
    hostelCode: "PG",
  },
] as const;

function sessionFor(id: string, name: string, email: string) {
  return {
    session: {
      id: `sess-${id}`,
      token: `tok-${id}`,
      userId: id,
      expiresAt: new Date(Date.now() + 3600_000),
      createdAt: new Date(),
      updatedAt: new Date(),
      ipAddress: null,
      userAgent: null,
    },
    user: {
      id,
      name,
      email,
      emailVerified: true,
      image: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
  } as unknown as Session;
}

async function main() {
  const emails = RESIDENTS.map((resident) => resident.email);

  const existingUsers = await db
    .select({ id: user.id })
    .from(user)
    .where(inArray(user.email, emails));

  if (existingUsers.length > 0) {
    const occupied = await db
      .select({ bedId: allocations.bedId })
      .from(allocations)
      .innerJoin(studentProfiles, eq(allocations.studentId, studentProfiles.id))
      .where(
        inArray(
          studentProfiles.userId,
          existingUsers.map((row) => row.id),
        ),
      );

    if (occupied.length > 0) {
      await db
        .update(beds)
        .set({ isOccupied: false })
        .where(inArray(beds.id, occupied.map((row) => row.bedId)));
    }

    await db.delete(user).where(inArray(user.id, existingUsers.map((row) => row.id)));
  }

  const [allocator] = await db
    .select()
    .from(user)
    .where(eq(user.email, "allocator@vjti.ac.in"))
    .limit(1);

  if (!allocator) {
    throw new Error("Seeded allocator account not found. Run pnpm db:seed first.");
  }

  const caller = createCaller({
    db,
    session: sessionFor(allocator.id, allocator.name, allocator.email),
    headers: new Headers(),
  });

  const result = await caller.allocations.importResidents({
    defaultPassword: DEFAULT_PASSWORD,
    rows: RESIDENTS.map((resident) => ({
      name: resident.name,
      email: resident.email,
      rollNumber: resident.rollNumber,
      branch: "IT",
      admissionYear: "2023",
      studyYear: "2",
      isDsy: "false",
      gender: resident.gender,
      hostelCode: resident.hostelCode,
      phone: "9876500000",
    })),
  });

  for (const row of result.results) {
    console.log(`${row.rowNumber}. ${row.status.toUpperCase()} - ${row.email}: ${row.message}`);
  }

  console.log(result.summary);

  if (result.summary.errors > 0) {
    throw new Error("Some test residents could not be imported.");
  }

  console.log(`Done. Temporary resident password: ${DEFAULT_PASSWORD}`);
}

main()
  .catch((error) => {
    console.error("Resident seed failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await client.end({ timeout: 5 });
  });
