import { TRPCError } from "@trpc/server";
import { and, desc, eq } from "drizzle-orm";
import type { Database } from "@hostel/db";
import {
  academicYears,
  applications,
  auditLogs,
  guardians,
  registrationWindows,
  settings,
  studentProfiles,
} from "@hostel/db/schema";

export type StudentProfile = typeof studentProfiles.$inferSelect;
export type Application = typeof applications.$inferSelect;

export async function getActiveYear(db: Database) {
  const [year] = await db
    .select()
    .from(academicYears)
    .where(eq(academicYears.isActive, true))
    .limit(1);

  if (!year) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "No active academic year",
    });
  }

  return year;
}

export async function getRegistrationWindow(
  db: Database,
  academicYearId: string,
) {
  const [window] = await db
    .select()
    .from(registrationWindows)
    .where(eq(registrationWindows.academicYearId, academicYearId))
    .orderBy(desc(registrationWindows.createdAt))
    .limit(1);

  return window ?? null;
}

export function isWindowOpen(
  window: { registrationOpensAt: Date; registrationClosesAt: Date },
  now = new Date(),
) {
  return (
    now >= window.registrationOpensAt && now <= window.registrationClosesAt
  );
}

export async function requireOpenWindow(db: Database, academicYearId: string) {
  const window = await getRegistrationWindow(db, academicYearId);

  if (!window) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "Registration window is not configured",
    });
  }

  if (!isWindowOpen(window)) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "Registration is closed",
    });
  }

  return window;
}

export function isFeeWindowOpen(
  window: { feeOpensAt: Date; feeClosesAt: Date },
  now = new Date(),
) {
  return now >= window.feeOpensAt && now <= window.feeClosesAt;
}

export async function requireOpenFeeWindow(
  db: Database,
  academicYearId: string,
) {
  const window = await getRegistrationWindow(db, academicYearId);

  if (!window) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "Fee window is not configured",
    });
  }

  if (!isFeeWindowOpen(window)) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "Fee submission is closed",
    });
  }

  return window;
}

export async function getStudentProfile(db: Database, userId: string) {
  const [profile] = await db
    .select()
    .from(studentProfiles)
    .where(eq(studentProfiles.userId, userId))
    .limit(1);

  return profile ?? null;
}

export async function requireStudentProfile(db: Database, userId: string) {
  const profile = await getStudentProfile(db, userId);

  if (!profile) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "Complete your student profile first",
    });
  }

  return profile;
}

export async function getGuardian(db: Database, studentId: string) {
  const [guardian] = await db
    .select()
    .from(guardians)
    .where(eq(guardians.studentId, studentId))
    .limit(1);

  return guardian ?? null;
}

export async function getApplication(
  db: Database,
  studentId: string,
  academicYearId: string,
) {
  const [application] = await db
    .select()
    .from(applications)
    .where(
      and(
        eq(applications.studentId, studentId),
        eq(applications.academicYearId, academicYearId),
      ),
    )
    .limit(1);

  return application ?? null;
}

export function numeric(value: string | null | undefined) {
  if (value === null || value === undefined || value === "") {
    return null;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function priorityScore(profile: StudentProfile) {
  if (profile.isDsy) {
    return numeric(profile.diplomaPercentage);
  }
  if (profile.studyYear === 1) {
    return numeric(profile.cetPercentile);
  }
  return numeric(profile.cgpa);
}

export function assertPriorityScore(profile: StudentProfile) {
  const score = priorityScore(profile);

  if (score === null) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: profile.isDsy
        ? "Diploma percentage is required for DSY students"
        : profile.studyYear === 1
          ? "CET percentile is required for first-year students"
          : "CGPA is required for this application",
    });
  }

  return score;
}

export function hostelTypeForGender(gender: StudentProfile["gender"]) {
  return gender === "female" ? "girls" : "boys";
}

export function todayISO() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

export async function audit(
  db: Database,
  actorId: string | null,
  action: string,
  entity: string,
  entityId: string | null,
  metadata?: Record<string, unknown>,
) {
  await db.insert(auditLogs).values({
    actorId,
    action,
    entity,
    entityId,
    metadata: metadata ?? null,
  });
}

export async function getSetting<T>(db: Database, key: string, fallback: T) {
  const [row] = await db
    .select()
    .from(settings)
    .where(eq(settings.key, key))
    .limit(1);
  return (row?.value as T | undefined) ?? fallback;
}

export async function getOfferExpiryHours(db: Database) {
  const hours = await getSetting<number>(db, "offer_expiry_hours", 72);
  return Number.isFinite(hours) && hours > 0 ? hours : 72;
}
