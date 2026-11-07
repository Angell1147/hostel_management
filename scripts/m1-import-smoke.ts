import "dotenv/config";
import { and, eq, inArray } from "drizzle-orm";
import { createCaller } from "@hostel/api";
import { client, db } from "@hostel/db";
import type { Session } from "@hostel/auth";
import {
  allocations,
  beds,
  hostels,
  roleAssignments,
  roomHistory,
  rooms,
  studentProfiles,
  user,
} from "@hostel/db/schema";

const EMAIL_A = "mimporta_b23@it.vjti.ac.in";
const EMAIL_B = "mimportb_b23@ce.vjti.ac.in";
const EMAILS = [EMAIL_A, EMAIL_B];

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

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`ASSERT: ${message}`);
}

async function cleanup() {
  const users = await db
    .select({ id: user.id })
    .from(user)
    .where(inArray(user.email, EMAILS));

  if (users.length === 0) return;

  const usedBeds = await db
    .select({ bedId: allocations.bedId })
    .from(allocations)
    .innerJoin(studentProfiles, eq(allocations.studentId, studentProfiles.id))
    .where(
      inArray(
        studentProfiles.userId,
        users.map((row) => row.id),
      ),
    );

  if (usedBeds.length > 0) {
    await db
      .update(beds)
      .set({ isOccupied: false })
      .where(inArray(beds.id, usedBeds.map((row) => row.bedId)));
  }

  await db.delete(user).where(inArray(user.id, users.map((row) => row.id)));
}

async function main() {
  await cleanup();

  try {
    const [allocator] = await db
      .select()
      .from(user)
      .where(eq(user.email, "allocator@vjti.ac.in"))
      .limit(1);
    assert(allocator, "seeded allocator exists");

    const [hostelC] = await db
      .select()
      .from(hostels)
      .where(eq(hostels.code, "C"))
      .limit(1);
    assert(hostelC, "Block C exists");

    const [freeBed] = await db
      .select({ bedId: beds.id, roomId: rooms.id, roomNumber: rooms.number, bedLabel: beds.label })
      .from(beds)
      .innerJoin(rooms, eq(beds.roomId, rooms.id))
      .where(and(eq(rooms.hostelId, hostelC.id), eq(beds.isOccupied, false)))
      .limit(1);
    assert(freeBed, "a free Block C bed exists");

    const caller = createCaller({
      db,
      session: sessionFor(allocator.id, allocator.name, allocator.email),
      headers: new Headers(),
    });

    const result = await caller.allocations.importResidents({
      defaultPassword: "ChangeMe123!",
      rows: [
        {
          name: "M1 Import Female",
          email: "mimportfemale_b23@it.vjti.ac.in",
          rollNumber: "241009001",
          branch: "IT",
          admissionYear: "2023",
          studyYear: "2",
          isDsy: "false",
          gender: "female",
          hostelCode: "C",
        },
        {
          name: "M1 Import Invalid",
          email: "mimportinvalid_b23@it.vjti.ac.in",
          rollNumber: "123",
          branch: "IT",
          admissionYear: "2023",
          studyYear: "2",
          gender: "male",
          hostelCode: "C",
        },
        {
          name: "M1 Import A",
          email: EMAIL_A,
          rollNumber: "241009002",
          branch: "IT",
          admissionYear: "2023",
          studyYear: "2",
          isDsy: "false",
          gender: "male",
          hostelCode: "C",
          roomNumber: freeBed.roomNumber,
          bedLabel: freeBed.bedLabel,
        },
        {
          name: "M1 Import A",
          email: EMAIL_A,
          rollNumber: "241009002",
          branch: "IT",
          admissionYear: "2023",
          studyYear: "2",
          isDsy: "false",
          gender: "male",
          hostelCode: "C",
        },
        {
          name: "M1 Import B",
          email: EMAIL_B,
          rollNumber: "241009003",
          branch: "CE",
          admissionYear: "2023",
          studyYear: "2",
          isDsy: "false",
          gender: "male",
          hostelCode: "C",
          roomNumber: freeBed.roomNumber,
          bedLabel: freeBed.bedLabel,
        },
      ],
    });

    if (result.summary.allocated !== 1) {
      console.log(result.results);
    }

    assert(result.summary.processed === 5, "processed five rows");
    assert(result.summary.allocated === 1, "one row allocated");
    assert(result.summary.skipped === 1, "one duplicate skipped");
    assert(result.summary.errors === 3, "three rows rejected");

    const [allocatedUser] = await db
      .select({ id: user.id })
      .from(user)
      .where(eq(user.email, EMAIL_A))
      .limit(1);
    assert(allocatedUser, "account created for allocated row");

    const [profile] = await db
      .select({ id: studentProfiles.id, status: studentProfiles.status })
      .from(studentProfiles)
      .where(eq(studentProfiles.userId, allocatedUser.id))
      .limit(1);
    assert(profile?.status === "resident", "profile marked resident");

    const [allocation] = await db
      .select({ id: allocations.id })
      .from(allocations)
      .where(and(eq(allocations.studentId, profile.id), eq(allocations.bedId, freeBed.bedId)))
      .limit(1);
    assert(allocation, "allocation created");

    const [history] = await db
      .select({ id: roomHistory.id })
      .from(roomHistory)
      .where(and(eq(roomHistory.studentId, profile.id), eq(roomHistory.roomId, freeBed.roomId)))
      .limit(1);
    assert(history, "room history created");

    const [occupied] = await db
      .select({ isOccupied: beds.isOccupied })
      .from(beds)
      .where(eq(beds.id, freeBed.bedId))
      .limit(1);
    assert(occupied?.isOccupied === true, "bed marked occupied");

    const [studentRole] = await db
      .select({ id: roleAssignments.id })
      .from(roleAssignments)
      .where(and(eq(roleAssignments.userId, allocatedUser.id), eq(roleAssignments.role, "student")))
      .limit(1);
    assert(studentRole, "student role assigned");

    console.log({
      summary: result.summary,
      allocation: allocation.id,
      room: freeBed.roomNumber,
      bed: freeBed.bedLabel,
    });
  } finally {
    await cleanup();
  }
}

main()
  .catch((error) => {
    console.error("M1 import smoke failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await client.end({ timeout: 5 });
  });
