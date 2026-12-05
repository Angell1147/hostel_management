import { and, asc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { auth, withoutEmails } from "@hostel/auth";
import type { Database } from "@hostel/db";
import {
  allocations,
  applications,
  beds,
  hostels,
  roleAssignments,
  roomHistory,
  rooms,
  studentProfiles,
  user,
} from "@hostel/db/schema";
import { audit, getActiveYear, hostelTypeForGender, todayISO } from "./helpers";

export const residentImportRowSchema = z
  .object({
    name: z.string().optional(),
    email: z.string().optional(),
    rollNumber: z.string().optional(),
    branch: z.string().optional(),
    admissionYear: z.string().optional(),
    studyYear: z.string().optional(),
    isDsy: z.string().optional(),
    gender: z.string().optional(),
    hostelCode: z.string().optional(),
    roomNumber: z.string().optional(),
    bedLabel: z.string().optional(),
    phone: z.string().optional(),
    password: z.string().optional(),
    startDate: z.string().optional(),
  })
  .passthrough();

export type ResidentImportRow = z.infer<typeof residentImportRowSchema>;

export type ResidentImportResult = {
  rowNumber: number;
  name: string;
  email: string;
  status: "allocated" | "skipped" | "error";
  message: string;
  accountCreated?: boolean;
  hostelCode?: string;
  roomNumber?: string;
  bedLabel?: string;
  allocationId?: string;
};

export type ResidentImportResponse = {
  results: ResidentImportResult[];
  summary: {
    processed: number;
    allocated: number;
    skipped: number;
    errors: number;
  };
};

class ImportRowError extends Error {}

const integerFromString = (min: number, max: number) =>
  z.preprocess(
    (value) => (value === "" || value === null || value === undefined ? undefined : Number(value)),
    z.number().int().min(min).max(max),
  );

const booleanFromString = z.preprocess((value) => {
  if (typeof value === "boolean") return value;
  const text = String(value ?? "").trim().toLowerCase();
  if (["true", "1", "yes", "y"].includes(text)) return true;
  if (["false", "0", "no", "n", ""].includes(text)) return false;
  return value;
}, z.boolean());

const genderFromString = z.preprocess((value) => {
  const text = String(value ?? "").trim().toLowerCase();
  if (["male", "m", "boy", "boys"].includes(text)) return "male";
  if (["female", "f", "girl", "girls"].includes(text)) return "female";
  return text;
}, z.enum(["male", "female"]));

const parsedRowSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(200),
  rollNumber: z.string().trim().regex(/^\d{9}$/, "Roll number must be 9 digits"),
  branch: z.string().trim().min(2).max(30),
  admissionYear: integerFromString(2000, 2100),
  studyYear: integerFromString(1, 6),
  isDsy: booleanFromString.default(false),
  gender: genderFromString,
  hostelCode: z.string().trim().min(1).max(10).transform((value) => value.toUpperCase()),
  roomNumber: z.string().trim().max(10).optional().or(z.literal("")),
  bedLabel: z
    .string()
    .trim()
    .max(10)
    .optional()
    .or(z.literal(""))
    .transform((value) => (value ? value.toUpperCase() : value)),
  phone: z.string().trim().max(20).optional().or(z.literal("")),
  password: z.string().min(8).max(72).optional().or(z.literal("")),
  startDate: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Start date must be YYYY-MM-DD")
    .optional()
    .or(z.literal("")),
});

function firstIssue(error: z.ZodError) {
  const issue = error.issues[0];
  const path = issue?.path.join(".");
  return path ? `${path}: ${issue.message}` : (issue?.message ?? "Invalid row");
}

async function ensureStudentRole(db: Database, userId: string) {
  const [existing] = await db
    .select({ id: roleAssignments.id })
    .from(roleAssignments)
    .where(and(eq(roleAssignments.userId, userId), eq(roleAssignments.role, "student")))
    .limit(1);

  if (!existing) {
    await db.insert(roleAssignments).values({ userId, role: "student" });
  }
}

async function chooseBed(
  db: Database,
  input: {
    hostelId: string;
    hostelCode: string;
    roomNumber?: string;
    bedLabel?: string;
  },
) {
  if (input.bedLabel && !input.roomNumber) {
    throw new ImportRowError("roomNumber is required when bedLabel is provided");
  }

  if (input.roomNumber) {
    const [room] = await db
      .select({ id: rooms.id })
      .from(rooms)
      .where(
        and(eq(rooms.hostelId, input.hostelId), eq(rooms.number, input.roomNumber)),
      )
      .limit(1);

    if (!room) {
      throw new ImportRowError(
        `Room ${input.roomNumber} was not found in Block ${input.hostelCode}`,
      );
    }
  }

  let candidates = await db
    .select({ bed: beds, room: rooms })
    .from(beds)
    .innerJoin(rooms, eq(beds.roomId, rooms.id))
    .where(
      and(
        eq(rooms.hostelId, input.hostelId),
        input.roomNumber ? eq(rooms.number, input.roomNumber) : undefined,
        input.bedLabel ? eq(beds.label, input.bedLabel) : undefined,
      ),
    )
    .orderBy(asc(rooms.number), asc(beds.label));

  if (input.bedLabel && candidates.length === 0) {
    throw new ImportRowError(
      `Bed ${input.bedLabel} was not found in Block ${input.hostelCode}${
        input.roomNumber ? ` room ${input.roomNumber}` : ""
      }`,
    );
  }

  const activeBedIds = new Set(
    (
      await db
        .select({ bedId: allocations.bedId })
        .from(allocations)
        .where(isNull(allocations.endDate))
    ).map((row) => row.bedId),
  );

  candidates = candidates.filter(
    ({ bed }) => !bed.isOccupied && !activeBedIds.has(bed.id),
  );

  if (input.bedLabel) {
    if (candidates.length === 0) {
      throw new ImportRowError(
        `Bed ${input.bedLabel} in room ${input.roomNumber} is already occupied`,
      );
    }
    return candidates[0]!;
  }

  if (candidates.length === 0) {
    throw new ImportRowError(
      input.roomNumber
        ? `No free bed in Block ${input.hostelCode} room ${input.roomNumber}`
        : `No free bed available in Block ${input.hostelCode}`,
    );
  }

  return candidates[0]!;
}

export async function importResidents(input: {
  db: Database;
  actorId: string;
  defaultPassword: string;
  rows: ResidentImportRow[];
}): Promise<ResidentImportResponse> {
  const { db, actorId, defaultPassword, rows } = input;
  const year = await getActiveYear(db);
  const results: ResidentImportResult[] = [];

  for (const [index, raw] of rows.entries()) {
    const rowNumber = index + 1;
    const rawName = (raw.name ?? "").trim();
    const rawEmail = (raw.email ?? "").trim().toLowerCase();

    try {
      const parsed = parsedRowSchema.parse(raw);
      const email = parsed.email.toLowerCase();
      const roomNumber = parsed.roomNumber || undefined;
      const bedLabel = parsed.bedLabel || undefined;
      const phone = parsed.phone || undefined;
      const password = parsed.password || defaultPassword;
      const startDate = parsed.startDate || todayISO();

      const [existingUser] = await db
        .select({ id: user.id, name: user.name })
        .from(user)
        .where(eq(user.email, email))
        .limit(1);

      const [rollOwner] = await db
        .select({ id: studentProfiles.id, userId: studentProfiles.userId })
        .from(studentProfiles)
        .where(eq(studentProfiles.rollNumber, parsed.rollNumber))
        .limit(1);

      if (rollOwner && rollOwner.userId !== existingUser?.id) {
        throw new ImportRowError(
          `Roll number ${parsed.rollNumber} already belongs to another account`,
        );
      }

      const [hostel] = await db
        .select({ id: hostels.id, code: hostels.code, type: hostels.type })
        .from(hostels)
        .where(eq(hostels.code, parsed.hostelCode))
        .limit(1);

      if (!hostel) {
        throw new ImportRowError(`Hostel block ${parsed.hostelCode} was not found`);
      }

      if (hostel.type !== hostelTypeForGender(parsed.gender)) {
        throw new ImportRowError(
          `Block ${hostel.code} is a ${hostel.type} hostel and cannot take a ${parsed.gender} resident`,
        );
      }

      if (existingUser) {
        const [profile] = await db
          .select({ id: studentProfiles.id })
          .from(studentProfiles)
          .where(eq(studentProfiles.userId, existingUser.id))
          .limit(1);

        if (profile) {
          const [active] = await db
            .select({
              hostelCode: hostels.code,
              roomNumber: rooms.number,
              bedLabel: beds.label,
            })
            .from(allocations)
            .innerJoin(hostels, eq(allocations.hostelId, hostels.id))
            .innerJoin(rooms, eq(allocations.roomId, rooms.id))
            .innerJoin(beds, eq(allocations.bedId, beds.id))
            .where(
              and(eq(allocations.studentId, profile.id), isNull(allocations.endDate)),
            )
            .limit(1);

          if (active) {
            results.push({
              rowNumber,
              name: parsed.name,
              email,
              status: "skipped",
              message: `Already allocated to Block ${active.hostelCode} room ${active.roomNumber} bed ${active.bedLabel}`,
            });
            continue;
          }
        }
      }

      const chosen = await chooseBed(db, {
        hostelId: hostel.id,
        hostelCode: hostel.code,
        roomNumber,
        bedLabel,
      });

      let userId = existingUser?.id;
      let accountCreated = false;

      if (!userId) {
        // Imported residents get a temporary password and are marked verified
        // below, so skip the sign-up verification mail (placeholder addresses
        // bounce). withoutEmails scopes this to this call only.
        const result = await withoutEmails(() =>
          auth.api.signUpEmail({
            body: { email, password, name: parsed.name },
          }),
        );
        if (!result?.user?.id) {
          throw new ImportRowError(`Could not create an account for ${email}`);
        }
        userId = result.user.id;
        accountCreated = true;
        // Imported residents count as verified (D-123).
        await db.update(user).set({ emailVerified: true }).where(eq(user.id, userId));
      }

      await ensureStudentRole(db, userId);

      const allocation = await db.transaction(async (tx) => {
        const [freshBed] = await tx
          .select()
          .from(beds)
          .where(eq(beds.id, chosen.bed.id))
          .limit(1)
          .for("update");

        if (!freshBed || freshBed.isOccupied) {
          throw new ImportRowError("The selected bed was taken during import");
        }

        const [bedAllocation] = await tx
          .select({ id: allocations.id })
          .from(allocations)
          .where(and(eq(allocations.bedId, freshBed.id), isNull(allocations.endDate)))
          .limit(1);

        if (bedAllocation) {
          throw new ImportRowError("The selected bed is already allocated");
        }

        const [profileByUser] = await tx
          .select()
          .from(studentProfiles)
          .where(eq(studentProfiles.userId, userId))
          .limit(1);

        const values = {
          rollNumber: parsed.rollNumber,
          branch: parsed.branch,
          admissionYear: parsed.admissionYear,
          studyYear: parsed.studyYear,
          isDsy: parsed.isDsy,
          gender: parsed.gender,
          phone: phone ?? null,
          status: "resident" as const,
        };

        const profileId = profileByUser
          ? (
              await tx
                .update(studentProfiles)
                .set(values)
                .where(eq(studentProfiles.id, profileByUser.id))
                .returning({ id: studentProfiles.id })
            )[0]!.id
          : (
              await tx
                .insert(studentProfiles)
                .values({ ...values, userId })
                .returning({ id: studentProfiles.id })
            )[0]!.id;

        const [active] = await tx
          .select({ id: allocations.id })
          .from(allocations)
          .where(and(eq(allocations.studentId, profileId), isNull(allocations.endDate)))
          .limit(1);

        if (active) {
          throw new ImportRowError("The student already has an active allocation");
        }

        const [created] = await tx
          .insert(allocations)
          .values({
            studentId: profileId,
            academicYearId: year.id,
            hostelId: hostel.id,
            roomId: chosen.room.id,
            bedId: freshBed.id,
            startDate,
          })
          .returning();

        await tx.update(beds).set({ isOccupied: true }).where(eq(beds.id, freshBed.id));

        await tx.insert(roomHistory).values({
          studentId: profileId,
          hostelId: hostel.id,
          roomId: chosen.room.id,
          fromDate: startDate,
          reason: "resident import",
        });

        const [application] = await tx
          .select({ id: applications.id })
          .from(applications)
          .where(
            and(
              eq(applications.studentId, profileId),
              eq(applications.academicYearId, year.id),
            ),
          )
          .limit(1);

        if (application) {
          await tx
            .update(applications)
            .set({ status: "allotted" })
            .where(eq(applications.id, application.id));
        }

        return created!;
      });

      if (existingUser && existingUser.name !== parsed.name) {
        await db
          .update(user)
          .set({ name: parsed.name, updatedAt: new Date() })
          .where(eq(user.id, userId));
      }

      await audit(db, actorId, "resident.import", "allocation", allocation.id, {
        email,
        accountCreated,
        hostelCode: hostel.code,
        roomNumber: chosen.room.number,
        bedLabel: chosen.bed.label,
      });

      results.push({
        rowNumber,
        name: parsed.name,
        email,
        status: "allocated",
        message: accountCreated ? "Account created and resident allocated" : "Resident allocated",
        accountCreated,
        hostelCode: hostel.code,
        roomNumber: chosen.room.number,
        bedLabel: chosen.bed.label,
        allocationId: allocation.id,
      });
    } catch (error) {
      const message =
        error instanceof z.ZodError
          ? firstIssue(error)
          : error instanceof Error
            ? error.message
            : "Import failed for this row";

      results.push({
        rowNumber,
        name: rawName,
        email: rawEmail,
        status: "error",
        message,
      });
    }
  }

  const summary = {
    processed: results.length,
    allocated: results.filter((row) => row.status === "allocated").length,
    skipped: results.filter((row) => row.status === "skipped").length,
    errors: results.filter((row) => row.status === "error").length,
  };

  return { results, summary };
}
