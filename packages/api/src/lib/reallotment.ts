import { TRPCError } from "@trpc/server";
import { and, eq, inArray, isNull, ne } from "drizzle-orm";
import type { Database } from "@hostel/db";
import {
  allocations,
  allotmentGroups,
  applications,
  beds,
  groupMembers,
  roomHistory,
  settings,
  studentProfiles,
} from "@hostel/db/schema";
import { audit, getSetting, numeric, todayISO } from "./helpers";
import { notify, userIdsForStudents } from "./notify";

// Year-end re-allotment (D-116 … D-120).
// A resident is "carried over" while their active allocation (end_date IS NULL)
// still belongs to an earlier academic year. Retaining a room re-stamps that
// allocation to the active year; moving creates a new allocation via an offer;
// everyone still carried over on the vacate date is vacated in bulk.

export const RETENTION_THRESHOLD_KEY = "allotment.retentionCgpaThreshold";
export const DEFAULT_RETENTION_THRESHOLD = 7;

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];

export function vacateOnKey(academicYearId: string) {
  return `allotment.vacateOn.${academicYearId}`;
}

export async function getRetentionThreshold(db: Database) {
  const value = Number(
    await getSetting<number>(
      db,
      RETENTION_THRESHOLD_KEY,
      DEFAULT_RETENTION_THRESHOLD,
    ),
  );
  return Number.isFinite(value) ? value : DEFAULT_RETENTION_THRESHOLD;
}

export async function getVacateOn(db: Database, academicYearId: string) {
  return getSetting<string | null>(db, vacateOnKey(academicYearId), null);
}

export async function saveSetting(db: Database, key: string, value: unknown) {
  await db
    .insert(settings)
    .values({ key, value })
    .onConflictDoUpdate({
      target: settings.key,
      set: { value, updatedAt: new Date() },
    });
}

export async function getActiveAllocation(
  db: Database | Tx,
  studentId: string,
) {
  const [allocation] = await db
    .select()
    .from(allocations)
    .where(
      and(eq(allocations.studentId, studentId), isNull(allocations.endDate)),
    )
    .limit(1);
  return allocation ?? null;
}

// Ends an allocation, frees the bed and closes the room history entry.
export async function endAllocation(
  tx: Database | Tx,
  allocation: typeof allocations.$inferSelect,
  endDate: string,
) {
  await tx
    .update(allocations)
    .set({ endDate })
    .where(eq(allocations.id, allocation.id));
  await tx
    .update(beds)
    .set({ isOccupied: false })
    .where(eq(beds.id, allocation.bedId));
  await tx
    .update(roomHistory)
    .set({ toDate: endDate })
    .where(
      and(
        eq(roomHistory.studentId, allocation.studentId),
        eq(roomHistory.roomId, allocation.roomId),
        isNull(roomHistory.toDate),
      ),
    );
}

export async function roomOccupants(db: Database | Tx, roomId: string) {
  return db
    .select({
      studentId: allocations.studentId,
      academicYearId: allocations.academicYearId,
    })
    .from(allocations)
    .where(and(eq(allocations.roomId, roomId), isNull(allocations.endDate)));
}

async function groupMembersWithProfiles(db: Database | Tx, groupId: string) {
  return db
    .select({ studentId: groupMembers.studentId, profile: studentProfiles })
    .from(groupMembers)
    .innerJoin(studentProfiles, eq(groupMembers.studentId, studentProfiles.id))
    .where(eq(groupMembers.groupId, groupId));
}

export function averageCgpa(
  profiles: Array<typeof studentProfiles.$inferSelect>,
) {
  const values = profiles.map((profile) => numeric(profile.cgpa));
  if (values.length === 0 || values.some((value) => value === null))
    return null;
  return (
    values.reduce<number>((sum, value) => sum + (value ?? 0), 0) / values.length
  );
}

// Keeps the group's room: re-stamps each member's active allocation to the
// active year so their data and room history continue unchanged (D-116).
export async function retainGroup(
  db: Database,
  group: typeof allotmentGroups.$inferSelect,
  academicYearId: string,
  actorId: string | null,
  reason: "auto" | "override",
) {
  const members = await groupMembersWithProfiles(db, group.id);
  const memberIds = members.map((member) => member.studentId);

  await db.transaction(async (tx) => {
    for (const studentId of memberIds) {
      const allocation = await getActiveAllocation(tx, studentId);
      if (!allocation || allocation.roomId !== group.retainRoomId) {
        throw new TRPCError({
          code: "CONFLICT",
          message: "A group member no longer lives in the room being retained",
        });
      }
      await tx
        .update(allocations)
        .set({ academicYearId })
        .where(eq(allocations.id, allocation.id));
    }

    await tx
      .update(applications)
      .set({ status: "allotted" })
      .where(
        and(
          eq(applications.academicYearId, academicYearId),
          inArray(applications.studentId, memberIds),
        ),
      );
    await tx
      .update(allotmentGroups)
      .set({ status: "retained" })
      .where(eq(allotmentGroups.id, group.id));
  });

  await notify(db, await userIdsForStudents(db, memberIds), {
    category: "allotment",
    title: "Carry-forward approved",
    body: "Your group keeps its current room for the new academic year.",
    link: "/apply",
  });
  await audit(db, actorId, "retention.approve", "allotment_group", group.id, {
    reason,
    roomId: group.retainRoomId,
    studentIds: memberIds,
  });
}

export async function denyRetention(
  db: Database,
  group: typeof allotmentGroups.$inferSelect,
  actorId: string | null,
  reason: "auto" | "override",
  avgCgpa: number | null,
) {
  await db
    .update(allotmentGroups)
    .set({ status: "retention_denied" })
    .where(eq(allotmentGroups.id, group.id));
  const members = await db
    .select({ studentId: groupMembers.studentId })
    .from(groupMembers)
    .where(eq(groupMembers.groupId, group.id));
  await notify(
    db,
    await userIdsForStudents(
      db,
      members.map((member) => member.studentId),
    ),
    {
      category: "allotment",
      title: "Carry-forward not approved",
      body: "Your group stays in the ranklist for a new room.",
      link: "/apply",
    },
  );
  await audit(db, actorId, "retention.deny", "allotment_group", group.id, {
    reason,
    avgCgpa,
  });
}

// Decides every requested carry-forward whose members are all verified (D-118).
export async function evaluateRetention(
  db: Database,
  academicYearId: string,
  actorId: string | null,
) {
  const threshold = await getRetentionThreshold(db);
  const groups = await db
    .select()
    .from(allotmentGroups)
    .where(
      and(
        eq(allotmentGroups.academicYearId, academicYearId),
        eq(allotmentGroups.status, "retention_requested"),
      ),
    );

  let retained = 0;
  let denied = 0;
  let waiting = 0;

  for (const group of groups) {
    const members = await groupMembersWithProfiles(db, group.id);
    const memberApplications = await db
      .select({ status: applications.status })
      .from(applications)
      .where(
        and(
          eq(applications.academicYearId, academicYearId),
          inArray(
            applications.studentId,
            members.map((member) => member.studentId),
          ),
        ),
      );

    const allVerified =
      memberApplications.length === members.length &&
      memberApplications.every((row) =>
        ["verified", "ranklisted"].includes(row.status),
      );

    if (!allVerified) {
      waiting += 1;
      continue;
    }

    const average = averageCgpa(members.map((member) => member.profile));
    if (average !== null && average >= threshold) {
      await retainGroup(db, group, academicYearId, actorId, "auto");
      retained += 1;
    } else {
      await denyRetention(db, group, actorId, "auto", average);
      denied += 1;
    }
  }

  return { retained, denied, waiting, threshold };
}

// Vacates every resident whose active allocation was not renewed for the
// active year, once the vacate date has arrived (D-119).
export async function runScheduledVacate(
  db: Database,
  academicYearId: string,
  actorId: string | null,
  // onlyStudentIds narrows the run; the smoke test uses it so real residents are never touched.
  options: { force?: boolean; onlyStudentIds?: string[] } = {},
) {
  const vacateOn = await getVacateOn(db, academicYearId);
  if (!vacateOn) return { vacated: 0, ran: false };
  if (!options.force && todayISO() < vacateOn)
    return { vacated: 0, ran: false };
  if (options.force && todayISO() < vacateOn) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: `The vacate date is ${vacateOn}. Residents can be vacated on or after that date.`,
    });
  }

  const carried = await db
    .select()
    .from(allocations)
    .where(
      and(
        isNull(allocations.endDate),
        ne(allocations.academicYearId, academicYearId),
        options.onlyStudentIds
          ? inArray(allocations.studentId, options.onlyStudentIds)
          : undefined,
      ),
    );

  if (carried.length === 0) return { vacated: 0, ran: true };

  const endDate = todayISO();
  await db.transaction(async (tx) => {
    for (const allocation of carried) {
      await endAllocation(tx, allocation, endDate);
    }
    await tx
      .update(studentProfiles)
      .set({ status: "vacated" })
      .where(
        inArray(
          studentProfiles.id,
          carried.map((allocation) => allocation.studentId),
        ),
      );
  });

  await audit(
    db,
    actorId,
    "reallotment.vacate",
    "academic_year",
    academicYearId,
    {
      count: carried.length,
      vacateOn,
      studentIds: carried.map((allocation) => allocation.studentId),
    },
  );

  return { vacated: carried.length, ran: true };
}
