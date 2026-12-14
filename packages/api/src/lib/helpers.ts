import { TRPCError } from "@trpc/server";
import { and, desc, eq, inArray } from "drizzle-orm";
import type { Database } from "@hostel/db";
import { PREFERENCE_HOSTEL_CODES } from "@hostel/db/constants";
import {
  academicYears,
  allotmentOffers,
  applications,
  auditLogs,
  feeAssignments,
  feeStructures,
  guardians,
  registrationWindows,
  reservationCategories,
  settings,
  studentProfiles,
} from "@hostel/db/schema";

export type StudentProfile = typeof studentProfiles.$inferSelect;
export type Application = typeof applications.$inferSelect;
type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];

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

export type StudentFeeWindow = {
  feeOpensAt: Date;
  feeClosesAt: Date;
  open: boolean;
  /** "offer": the bed offer's window; "global": the yearly fee window. */
  source: "offer" | "global";
  /** The offer is still pending, so the bed is not allotted yet. */
  awaitingAcceptance: boolean;
};

// D-138: a student allotted through a bed offer must submit fee proof inside
// that offer's acceptance window (offer issued → offer expiry), and only after
// accepting it. Residents with no offer this year (carried over or imported)
// keep the yearly fee window.
export async function getStudentFeeWindow(
  db: Database,
  studentId: string,
  academicYearId: string,
  now = new Date(),
): Promise<StudentFeeWindow | null> {
  const [offer] = await db
    .select({
      status: allotmentOffers.status,
      createdAt: allotmentOffers.createdAt,
      expiresAt: allotmentOffers.expiresAt,
    })
    .from(allotmentOffers)
    .where(
      and(
        eq(allotmentOffers.studentId, studentId),
        eq(allotmentOffers.academicYearId, academicYearId),
        inArray(allotmentOffers.status, ["pending", "accepted"]),
      ),
    )
    .orderBy(desc(allotmentOffers.createdAt))
    .limit(1);

  if (offer) {
    const awaitingAcceptance = offer.status === "pending";
    return {
      feeOpensAt: offer.createdAt,
      feeClosesAt: offer.expiresAt,
      open: !awaitingAcceptance && now <= offer.expiresAt,
      source: "offer",
      awaitingAcceptance,
    };
  }

  const window = await getRegistrationWindow(db, academicYearId);
  if (!window) return null;

  return {
    feeOpensAt: window.feeOpensAt,
    feeClosesAt: window.feeClosesAt,
    open: isFeeWindowOpen(window, now),
    source: "global",
    awaitingAcceptance: false,
  };
}

export async function requireOpenStudentFeeWindow(
  db: Database,
  studentId: string,
  academicYearId: string,
) {
  const window = await getStudentFeeWindow(db, studentId, academicYearId);

  if (!window) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "Fee window is not configured",
    });
  }

  if (window.awaitingAcceptance) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "Accept your bed offer before submitting fee proof",
    });
  }

  if (!window.open) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message:
        window.source === "offer"
          ? "The fee deadline for your bed allotment has passed. Contact the Accountant."
          : "Fee submission is closed",
    });
  }

  return window;
}

/**
 * Creates (or re-points) one student's fee assignment for their allotted hostel,
 * so a student who accepts an offer can pay straight away instead of waiting
 * for the Accountant to run "Generate assignments". Paid or submitted fees are
 * left alone. Returns "missing_structure" when no fee structure matches.
 */
export async function ensureFeeAssignment(
  db: Database | Tx,
  input: {
    studentId: string;
    hostelId: string;
    academicYearId: string;
    categoryId: string | null;
  },
): Promise<"created" | "updated" | "unchanged" | "missing_structure"> {
  let categoryId = input.categoryId;
  if (!categoryId) {
    const [open] = await db
      .select({ id: reservationCategories.id })
      .from(reservationCategories)
      .where(eq(reservationCategories.code, "OPEN"))
      .limit(1);
    categoryId = open?.id ?? null;
  }
  if (!categoryId) return "missing_structure";

  const [structure] = await db
    .select()
    .from(feeStructures)
    .where(
      and(
        eq(feeStructures.academicYearId, input.academicYearId),
        eq(feeStructures.hostelId, input.hostelId),
        eq(feeStructures.categoryId, categoryId),
      ),
    )
    .limit(1);
  if (!structure) return "missing_structure";

  const [existing] = await db
    .select()
    .from(feeAssignments)
    .where(
      and(
        eq(feeAssignments.studentId, input.studentId),
        eq(feeAssignments.academicYearId, input.academicYearId),
      ),
    )
    .limit(1);

  if (!existing) {
    await db.insert(feeAssignments).values({
      studentId: input.studentId,
      feeStructureId: structure.id,
      academicYearId: input.academicYearId,
      amount: structure.amount,
      status: "unpaid",
    });
    return "created";
  }

  const owed = existing.status === "unpaid" || existing.status === "rejected";
  if (!owed || existing.feeStructureId === structure.id) return "unchanged";

  await db
    .update(feeAssignments)
    .set({ feeStructureId: structure.id, amount: structure.amount, status: "unpaid" })
    .where(eq(feeAssignments.id, existing.id));
  return "updated";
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

/**
 * "Name (roll)" for staff-facing text. FY students may not have a roll
 * number yet (D-140), so fall back to the name alone.
 */
export function studentLabel(name: string, rollNumber: string | null) {
  return rollNumber ? `${name} (${rollNumber})` : name;
}

/** Hostel codes a student may pick as preferences: C, D, PG (boys) or A, E (girls). */
export function preferenceHostelCodes(
  gender: StudentProfile["gender"],
): readonly string[] {
  return PREFERENCE_HOSTEL_CODES[hostelTypeForGender(gender)];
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
