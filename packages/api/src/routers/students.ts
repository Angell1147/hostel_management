import { TRPCError } from "@trpc/server";
import { and, asc, desc, eq, gt, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import type { Database } from "@hostel/db";
import {
  BRANCHES,
  PREFERENCE_HOSTEL_CODES,
  STUDY_YEARS,
} from "@hostel/db/constants";
import {
  allotmentGroups,
  allotmentOffers,
  allocations,
  applications,
  beds,
  blockPreferences,
  documentTypeEnum,
  documents,
  genderEnum,
  groupMembers,
  guardians,
  hostels,
  rooms,
  studentProfiles,
  user,
} from "@hostel/db/schema";
import { protectedProcedure, roleProcedure, router } from "../trpc";
import {
  assertPriorityScore,
  audit,
  getActiveYear,
  getApplication,
  getGuardian,
  getRegistrationWindow,
  getStudentProfile,
  hostelTypeForGender,
  isWindowOpen,
  preferenceHostelCodes,
  requireOpenWindow,
  requireStudentProfile,
  studentLabel,
} from "../lib/helpers";
import { notify, userIdsForStudents, usersWithRoles } from "../lib/notify";
import { getActiveAllocation } from "../lib/reallotment";

const optionalScore = z.preprocess(
  (value) =>
    value === "" || value === null || value === undefined
      ? undefined
      : Number(value),
  z.number().min(0).max(100).optional(),
);

const optionalCgpa = z.preprocess(
  (value) =>
    value === "" || value === null || value === undefined
      ? undefined
      : Number(value),
  z.number().min(0).max(10).optional(),
);

const optionalText = (max: number) =>
  z.string().trim().max(max).optional().or(z.literal(""));

const rollNumberSchema = z
  .string()
  .trim()
  .regex(/^\d{9}$/, "Roll number must be 9 digits");

// Blank means "not given yet"; only FY students may leave it blank (D-140).
const optionalRollNumber = z.preprocess(
  (value) =>
    value === null || (typeof value === "string" && value.trim() === "")
      ? undefined
      : value,
  rollNumberSchema.optional(),
);

const profileInput = z
  .object({
    rollNumber: optionalRollNumber,
    branch: z.enum(BRANCHES, {
      errorMap: () => ({ message: "Choose your branch from the list" }),
    }),
    admissionYear: z.coerce.number().int().min(2000).max(2100),
    // FY = 1, SY = 2, TY = 3, LY = 4.
    studyYear: z.coerce
      .number()
      .int()
      .refine(
        (value) => STUDY_YEARS.some((year) => year.value === value),
        "Choose your current academic year (FY, SY, TY or LY)",
      ),
    isDsy: z.boolean().default(false),
    gender: z.enum(genderEnum.enumValues),
    phone: optionalText(15),
    address: optionalText(300),
    bloodGroup: optionalText(5),
    cetPercentile: optionalScore,
    diplomaPercentage: optionalScore,
    cgpa: optionalCgpa,
    photoUrl: z.string().trim().url().optional().or(z.literal("")),
    reservationCategoryId: z.preprocess(
      (value) => (value === "" || value === null ? undefined : value),
      z.string().uuid().optional(),
    ),
  })
  .superRefine((value, issue) => {
    if (!value.rollNumber && value.studyYear !== 1) {
      issue.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["rollNumber"],
        message: "Roll number is required. Only FY students can leave it blank.",
      });
    }
  });

async function assertRollNumberFree(
  db: Database,
  rollNumber: string,
  profileId: string | undefined,
) {
  const [owner] = await db
    .select({ id: studentProfiles.id })
    .from(studentProfiles)
    .where(eq(studentProfiles.rollNumber, rollNumber))
    .limit(1);

  if (owner && owner.id !== profileId) {
    throw new TRPCError({
      code: "CONFLICT",
      message: "That roll number is already linked to another account",
    });
  }
}

function toNull(value: string | undefined) {
  return value && value.length > 0 ? value : null;
}

async function loadGroup(
  db: Database,
  studentId: string,
  academicYearId: string,
) {
  const [membership] = await db
    .select({ groupId: groupMembers.groupId })
    .from(groupMembers)
    .innerJoin(allotmentGroups, eq(groupMembers.groupId, allotmentGroups.id))
    .where(
      and(
        eq(groupMembers.studentId, studentId),
        eq(allotmentGroups.academicYearId, academicYearId),
      ),
    )
    .limit(1);

  if (!membership) {
    return null;
  }

  const [group] = await db
    .select()
    .from(allotmentGroups)
    .where(eq(allotmentGroups.id, membership.groupId))
    .limit(1);

  if (!group) {
    return null;
  }

  const members = await db
    .select({
      studentId: groupMembers.studentId,
      name: user.name,
      rollNumber: studentProfiles.rollNumber,
      branch: studentProfiles.branch,
      studyYear: studentProfiles.studyYear,
      gender: studentProfiles.gender,
    })
    .from(groupMembers)
    .innerJoin(studentProfiles, eq(groupMembers.studentId, studentProfiles.id))
    .innerJoin(user, eq(studentProfiles.userId, user.id))
    .where(eq(groupMembers.groupId, group.id));

  return {
    id: group.id,
    status: group.status,
    avgCgpa: group.avgCgpa,
    retainRoomId: group.retainRoomId,
    leaderStudentId: group.leaderStudentId,
    isLeader: group.leaderStudentId === studentId,
    members,
  };
}

export const studentsRouter = router({
  hostelOptions: protectedProcedure.query(async ({ ctx }) => {
    const profile = await getStudentProfile(ctx.db, ctx.session.user.id);

    // Boys choose from C, D and PG; girls from A and E. Without a profile
    // (gender unknown) both lists are shown.
    const codes: readonly string[] = profile
      ? preferenceHostelCodes(profile.gender)
      : [...PREFERENCE_HOSTEL_CODES.boys, ...PREFERENCE_HOSTEL_CODES.girls];

    const rows = await ctx.db
      .select({
        id: hostels.id,
        code: hostels.code,
        name: hostels.name,
        type: hostels.type,
      })
      .from(hostels)
      .where(
        profile
          ? and(
              eq(hostels.type, hostelTypeForGender(profile.gender)),
              inArray(hostels.code, [...codes]),
            )
          : inArray(hostels.code, [...codes]),
      )
      .orderBy(asc(hostels.code));

    // Keep the order of the fixed list (C, D, PG / A, E).
    return rows.sort((a, b) => codes.indexOf(a.code) - codes.indexOf(b.code));
  }),

  myProfile: protectedProcedure.query(async ({ ctx }) => {
    const year = await getActiveYear(ctx.db);
    const window = await getRegistrationWindow(ctx.db, year.id);
    const profile = await getStudentProfile(ctx.db, ctx.session.user.id);

    const base = {
      year: { id: year.id, label: year.label },
      window: window
        ? {
            opensAt: window.registrationOpensAt,
            closesAt: window.registrationClosesAt,
            feeOpensAt: window.feeOpensAt,
            feeClosesAt: window.feeClosesAt,
            open: isWindowOpen(window),
          }
        : null,
      profile,
      guardian: null,
      documents: [],
      application: null,
      preferences: [],
      group: null,
      offer: null,
      allocation: null,
    };

    if (!profile) {
      return base;
    }

    const [guardian, documentRows, application] = await Promise.all([
      getGuardian(ctx.db, profile.id),
      ctx.db
        .select()
        .from(documents)
        .where(eq(documents.studentId, profile.id))
        .orderBy(desc(documents.createdAt)),
      getApplication(ctx.db, profile.id, year.id),
    ]);

    const preferences = application
      ? await ctx.db
          .select({
            rank: blockPreferences.rank,
            hostelId: hostels.id,
            code: hostels.code,
            name: hostels.name,
            type: hostels.type,
          })
          .from(blockPreferences)
          .innerJoin(hostels, eq(blockPreferences.hostelId, hostels.id))
          .where(eq(blockPreferences.applicationId, application.id))
          .orderBy(asc(blockPreferences.rank))
      : [];

    const group = await loadGroup(ctx.db, profile.id, year.id);

    const [offerRow] = await ctx.db
      .select({
        offer: allotmentOffers,
        hostel: hostels,
        room: rooms,
        bed: beds,
      })
      .from(allotmentOffers)
      .innerJoin(hostels, eq(allotmentOffers.hostelId, hostels.id))
      .innerJoin(rooms, eq(allotmentOffers.roomId, rooms.id))
      .innerJoin(beds, eq(allotmentOffers.bedId, beds.id))
      .where(
        and(
          eq(allotmentOffers.studentId, profile.id),
          eq(allotmentOffers.status, "pending"),
          gt(allotmentOffers.expiresAt, new Date()),
        ),
      )
      .orderBy(desc(allotmentOffers.createdAt))
      .limit(1);

    const [allocationRow] = await ctx.db
      .select({
        allocation: allocations,
        hostel: hostels,
        room: rooms,
        bed: beds,
      })
      .from(allocations)
      .innerJoin(hostels, eq(allocations.hostelId, hostels.id))
      .innerJoin(rooms, eq(allocations.roomId, rooms.id))
      .innerJoin(beds, eq(allocations.bedId, beds.id))
      .where(
        and(eq(allocations.studentId, profile.id), isNull(allocations.endDate)),
      )
      .limit(1);

    return {
      ...base,
      guardian,
      documents: documentRows,
      application,
      preferences,
      group,
      offer: offerRow
        ? {
            ...offerRow.offer,
            hostel: {
              id: offerRow.hostel.id,
              code: offerRow.hostel.code,
              name: offerRow.hostel.name,
            },
            room: { id: offerRow.room.id, number: offerRow.room.number },
            bed: { id: offerRow.bed.id, label: offerRow.bed.label },
          }
        : null,
      allocation: allocationRow
        ? {
            ...allocationRow.allocation,
            hostel: {
              id: allocationRow.hostel.id,
              code: allocationRow.hostel.code,
              name: allocationRow.hostel.name,
            },
            room: {
              id: allocationRow.room.id,
              number: allocationRow.room.number,
            },
            bed: { id: allocationRow.bed.id, label: allocationRow.bed.label },
          }
        : null,
    };
  }),

  // An FY student who applied without a roll number adds it here once it is
  // issued. Works even after the profile is locked at allocation, but only
  // while the number is still empty; changing a saved one goes to the Rector.
  addRollNumber: protectedProcedure
    .input(z.object({ rollNumber: rollNumberSchema }))
    .mutation(async ({ ctx, input }) => {
      const profile = await requireStudentProfile(ctx.db, ctx.session.user.id);

      if (profile.rollNumber) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message:
            "Your roll number is already saved. Contact the Rector to change it.",
        });
      }

      await assertRollNumberFree(ctx.db, input.rollNumber, profile.id);

      const [updated] = await ctx.db
        .update(studentProfiles)
        .set({ rollNumber: input.rollNumber })
        .where(
          and(
            eq(studentProfiles.id, profile.id),
            isNull(studentProfiles.rollNumber),
          ),
        )
        .returning();

      if (!updated) {
        throw new TRPCError({
          code: "CONFLICT",
          message: "Your roll number was already saved. Reload the page.",
        });
      }

      await audit(
        ctx.db,
        ctx.session.user.id,
        "profile.roll_number",
        "student_profile",
        profile.id,
        { rollNumber: input.rollNumber },
      );

      return updated;
    }),

  saveProfile: protectedProcedure
    .input(profileInput)
    .mutation(async ({ ctx, input }) => {
      const existing = await getStudentProfile(ctx.db, ctx.session.user.id);

      if (
        existing &&
        (existing.status === "resident" || existing.status === "mess_only")
      ) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message:
            "Profile is locked after allocation. Contact the Rector to change details.",
        });
      }

      if (input.rollNumber) {
        await assertRollNumberFree(ctx.db, input.rollNumber, existing?.id);
      }

      const values = {
        rollNumber: input.rollNumber ?? null,
        branch: input.branch,
        admissionYear: input.admissionYear,
        studyYear: input.studyYear,
        isDsy: input.isDsy,
        gender: input.gender,
        phone: toNull(input.phone),
        address: toNull(input.address),
        bloodGroup: toNull(input.bloodGroup),
        cetPercentile:
          input.cetPercentile !== undefined
            ? String(input.cetPercentile)
            : null,
        diplomaPercentage:
          input.diplomaPercentage !== undefined
            ? String(input.diplomaPercentage)
            : null,
        cgpa: input.cgpa !== undefined ? String(input.cgpa) : null,
        photoUrl: toNull(input.photoUrl),
        reservationCategoryId: input.reservationCategoryId ?? null,
      };

      const profile = existing
        ? (
            await ctx.db
              .update(studentProfiles)
              .set(values)
              .where(eq(studentProfiles.id, existing.id))
              .returning()
          )[0]
        : (
            await ctx.db
              .insert(studentProfiles)
              .values({ ...values, userId: ctx.session.user.id })
              .returning()
          )[0];

      await audit(
        ctx.db,
        ctx.session.user.id,
        existing ? "profile.update" : "profile.create",
        "student_profile",
        profile.id,
      );

      return profile;
    }),

  saveGuardian: protectedProcedure
    .input(
      z.object({
        name: z.string().trim().min(2).max(120),
        relation: z.string().trim().min(2).max(40),
        phone1: z.string().trim().min(10).max(15),
        phone2: z.string().trim().max(15).optional().or(z.literal("")),
        address: z.string().trim().max(300).optional().or(z.literal("")),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const profile = await requireStudentProfile(ctx.db, ctx.session.user.id);

      await ctx.db.delete(guardians).where(eq(guardians.studentId, profile.id));

      const [guardian] = await ctx.db
        .insert(guardians)
        .values({
          studentId: profile.id,
          name: input.name,
          relation: input.relation,
          phone1: input.phone1,
          phone2: toNull(input.phone2),
          address: toNull(input.address),
        })
        .returning();

      await audit(
        ctx.db,
        ctx.session.user.id,
        "guardian.save",
        "guardian",
        guardian.id,
      );

      return guardian;
    }),

  addDocument: protectedProcedure
    .input(
      z.object({
        type: z.enum(documentTypeEnum.enumValues),
        fileUrl: z.string().trim().url("Enter a valid document URL"),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const profile = await requireStudentProfile(ctx.db, ctx.session.user.id);

      const [document] = await ctx.db
        .insert(documents)
        .values({
          studentId: profile.id,
          type: input.type,
          fileUrl: input.fileUrl,
        })
        .returning();

      await audit(
        ctx.db,
        ctx.session.user.id,
        "document.add",
        "document",
        document.id,
        {
          type: input.type,
        },
      );

      // Approvals queue (D-126): fee proofs → Accountant, marksheets/admission
      // letters → Allocator, other documents → Rector of the student's block.
      const verifiers =
        input.type === "fee_proof"
          ? await usersWithRoles(ctx.db, ["accountant"])
          : input.type === "marksheet" || input.type === "admission_letter"
            ? await usersWithRoles(ctx.db, ["allocator"])
            : await usersWithRoles(ctx.db, ["rector"], {
                hostelId: (await getActiveAllocation(ctx.db, profile.id))?.hostelId,
              });
      await notify(ctx.db, verifiers, {
        category: "approval",
        title: "Document awaiting verification",
        body: `${input.type.replaceAll("_", " ")} uploaded by ${studentLabel(ctx.session.user.name, profile.rollNumber)}.`,
        link: input.type === "fee_proof" ? "/fees/manage" : "/allocator",
      });

      return document;
    }),

  removeDocument: protectedProcedure
    .input(z.object({ documentId: z.string().uuid() }))
    .mutation(async ({ ctx, input }) => {
      const profile = await requireStudentProfile(ctx.db, ctx.session.user.id);

      const [document] = await ctx.db
        .select()
        .from(documents)
        .where(
          and(
            eq(documents.id, input.documentId),
            eq(documents.studentId, profile.id),
          ),
        )
        .limit(1);

      if (!document) {
        throw new TRPCError({ code: "NOT_FOUND" });
      }

      if (document.verified) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: "Verified documents cannot be removed",
        });
      }

      await ctx.db.delete(documents).where(eq(documents.id, document.id));
      await audit(
        ctx.db,
        ctx.session.user.id,
        "document.remove",
        "document",
        document.id,
      );

      return { ok: true };
    }),

  verifyDocument: roleProcedure("allocator", "administrator")
    .input(z.object({ documentId: z.string().uuid(), verified: z.boolean() }))
    .mutation(async ({ ctx, input }) => {
      const [document] = await ctx.db
        .select()
        .from(documents)
        .where(eq(documents.id, input.documentId))
        .limit(1);

      if (!document) {
        throw new TRPCError({ code: "NOT_FOUND" });
      }

      if (
        document.type === "fee_proof" &&
        !ctx.roles.includes("administrator")
      ) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Fee proofs are verified by the Accountant",
        });
      }

      const [updated] = await ctx.db
        .update(documents)
        .set({
          verified: input.verified,
          verifiedById: input.verified ? ctx.session.user.id : null,
        })
        .where(eq(documents.id, document.id))
        .returning();

      await audit(
        ctx.db,
        ctx.session.user.id,
        "document.verify",
        "document",
        document.id,
        {
          verified: input.verified,
        },
      );

      await notify(ctx.db, await userIdsForStudents(ctx.db, [document.studentId]), {
        category: "documents",
        title: input.verified ? "Document verified" : "Document needs attention",
        body: `Your ${document.type.replaceAll("_", " ")} was ${input.verified ? "verified" : "marked unverified"}.`,
        link: "/apply",
      });

      return updated;
    }),

  submitApplication: protectedProcedure.mutation(async ({ ctx }) => {
    const profile = await requireStudentProfile(ctx.db, ctx.session.user.id);
    const year = await getActiveYear(ctx.db);
    const existing = await getApplication(ctx.db, profile.id, year.id);

    if (existing && !["withdrawn", "rejected"].includes(existing.status)) {
      return existing;
    }

    const guardian = await getGuardian(ctx.db, profile.id);

    if (!guardian) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "Add guardian details before submitting",
      });
    }

    const documentRows = await ctx.db
      .select({ type: documents.type })
      .from(documents)
      .where(eq(documents.studentId, profile.id));

    if (
      !documentRows.some((document) => document.type === "admission_letter")
    ) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "Upload the admission letter before submitting",
      });
    }

    if (!documentRows.some((document) => document.type === "marksheet")) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "Upload the marksheet / score document before submitting",
      });
    }

    assertPriorityScore(profile);
    await requireOpenWindow(ctx.db, year.id);

    const application = existing
      ? (
          await ctx.db
            .update(applications)
            .set({ status: "applied" })
            .where(eq(applications.id, existing.id))
            .returning()
        )[0]
      : (
          await ctx.db
            .insert(applications)
            .values({ studentId: profile.id, academicYearId: year.id })
            .returning()
        )[0];

    await audit(
      ctx.db,
      ctx.session.user.id,
      existing ? "application.resubmit" : "application.submit",
      "application",
      application.id,
    );

    return application;
  }),

  withdrawApplication: protectedProcedure.mutation(async ({ ctx }) => {
    const profile = await requireStudentProfile(ctx.db, ctx.session.user.id);
    const year = await getActiveYear(ctx.db);
    const application = await getApplication(ctx.db, profile.id, year.id);

    if (!application) {
      throw new TRPCError({
        code: "NOT_FOUND",
        message: "No application for this year",
      });
    }

    if (application.status === "allotted") {
      throw new TRPCError({
        code: "PRECONDITION_FAILED",
        message: "Allocated students cannot withdraw. Contact the Rector.",
      });
    }

    const [membership] = await ctx.db
      .select({ id: groupMembers.id })
      .from(groupMembers)
      .innerJoin(allotmentGroups, eq(groupMembers.groupId, allotmentGroups.id))
      .where(
        and(
          eq(groupMembers.studentId, profile.id),
          eq(allotmentGroups.academicYearId, year.id),
        ),
      )
      .limit(1);

    if (membership) {
      throw new TRPCError({
        code: "PRECONDITION_FAILED",
        message: "Leave your allotment group before withdrawing",
      });
    }

    const [updated] = await ctx.db
      .update(applications)
      .set({ status: "withdrawn" })
      .where(eq(applications.id, application.id))
      .returning();

    await audit(
      ctx.db,
      ctx.session.user.id,
      "application.withdraw",
      "application",
      application.id,
    );

    return updated;
  }),

  setPreferences: protectedProcedure
    .input(z.object({ hostelIds: z.array(z.string().uuid()).min(1).max(5) }))
    .mutation(async ({ ctx, input }) => {
      if (new Set(input.hostelIds).size !== input.hostelIds.length) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Duplicate hostel in preferences",
        });
      }

      const profile = await requireStudentProfile(ctx.db, ctx.session.user.id);
      const year = await getActiveYear(ctx.db);
      const application = await getApplication(ctx.db, profile.id, year.id);

      if (!application) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: "Submit your application before choosing preferences",
        });
      }

      if (
        ["allotted", "offered", "withdrawn", "rejected"].includes(
          application.status,
        )
      ) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: "Preferences are locked for this application",
        });
      }

      await requireOpenWindow(ctx.db, year.id);

      const selected = await ctx.db
        .select({ id: hostels.id, code: hostels.code, type: hostels.type })
        .from(hostels)
        .where(inArray(hostels.id, input.hostelIds));

      if (selected.length !== input.hostelIds.length) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Unknown hostel in preferences",
        });
      }

      const expectedType = hostelTypeForGender(profile.gender);
      const allowedCodes = preferenceHostelCodes(profile.gender);

      if (
        selected.some(
          (hostel) =>
            hostel.type !== expectedType || !allowedCodes.includes(hostel.code),
        )
      ) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: `Only hostels ${allowedCodes.join(", ")} can be selected`,
        });
      }

      await ctx.db
        .delete(blockPreferences)
        .where(eq(blockPreferences.applicationId, application.id));

      await ctx.db.insert(blockPreferences).values(
        input.hostelIds.map((hostelId, index) => ({
          applicationId: application.id,
          hostelId,
          rank: index + 1,
        })),
      );

      await audit(
        ctx.db,
        ctx.session.user.id,
        "application.preferences",
        "application",
        application.id,
        {
          hostelIds: input.hostelIds,
        },
      );

      return { ok: true };
    }),

  verificationQueue: roleProcedure("allocator", "administrator").query(
    async ({ ctx }) => {
      const year = await getActiveYear(ctx.db);

      const rows = await ctx.db
        .select({
          application: applications,
          profile: studentProfiles,
          name: user.name,
        })
        .from(applications)
        .innerJoin(
          studentProfiles,
          eq(applications.studentId, studentProfiles.id),
        )
        .innerJoin(user, eq(studentProfiles.userId, user.id))
        .where(
          and(
            eq(applications.academicYearId, year.id),
            inArray(applications.status, ["applied", "verified"]),
          ),
        )
        .orderBy(asc(applications.createdAt));

      const studentIds = rows.map((row) => row.profile.id);

      const documentRows = studentIds.length
        ? await ctx.db
            .select()
            .from(documents)
            .where(inArray(documents.studentId, studentIds))
        : [];

      return rows.map((row) => ({
        ...row.application,
        student: { ...row.profile, name: row.name },
        documents: documentRows.filter(
          (document) => document.studentId === row.profile.id,
        ),
      }));
    },
  ),

  verifyApplication: roleProcedure("allocator", "administrator")
    .input(
      z.object({ applicationId: z.string().uuid(), approved: z.boolean() }),
    )
    .mutation(async ({ ctx, input }) => {
      const [application] = await ctx.db
        .select()
        .from(applications)
        .where(eq(applications.id, input.applicationId))
        .limit(1);

      if (!application) {
        throw new TRPCError({ code: "NOT_FOUND" });
      }

      if (!["applied", "verified", "rejected"].includes(application.status)) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: "This application can no longer be verified",
        });
      }

      if (input.approved) {
        const marksheets = await ctx.db
          .select({ id: documents.id })
          .from(documents)
          .where(
            and(
              eq(documents.studentId, application.studentId),
              eq(documents.type, "marksheet"),
            ),
          );

        if (marksheets.length === 0) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "No marksheet uploaded for this student",
          });
        }

        await ctx.db
          .update(documents)
          .set({ verified: true, verifiedById: ctx.session.user.id })
          .where(
            and(
              eq(documents.studentId, application.studentId),
              eq(documents.type, "marksheet"),
            ),
          );
      }

      const [updated] = await ctx.db
        .update(applications)
        .set({ status: input.approved ? "verified" : "rejected" })
        .where(eq(applications.id, application.id))
        .returning();

      await audit(
        ctx.db,
        ctx.session.user.id,
        input.approved ? "application.verify" : "application.reject",
        "application",
        application.id,
      );

      await notify(ctx.db, await userIdsForStudents(ctx.db, [application.studentId]), {
        category: "allotment",
        title: input.approved ? "Application verified" : "Application rejected",
        body: input.approved
          ? "Your hostel application was verified. Watch for the ranklist."
          : "Your hostel application was rejected. Check your documents and details.",
        link: "/apply",
      });

      return updated;
    }),
});
