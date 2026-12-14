import { TRPCError } from "@trpc/server";
import { and, asc, count, desc, eq, isNull, ne, sql } from "drizzle-orm";
import { z } from "zod";
import {
  academicYears,
  allocations,
  beds,
  documents,
  feeAssignments,
  feePayments,
  feeStructures,
  hostels,
  receipts,
  rooms,
  reservationCategories,
  roleAssignments,
  studentProfiles,
  user,
} from "@hostel/db/schema";
import { protectedProcedure, roleProcedure, router } from "../trpc";
import {
  audit,
  getActiveYear,
  getRegistrationWindow,
  getStudentFeeWindow,
  getStudentProfile,
  isFeeWindowOpen,
  requireOpenStudentFeeWindow,
  requireStudentProfile,
  studentLabel,
  type StudentFeeWindow,
  todayISO,
} from "../lib/helpers";
import { notify, userIdsForStudents, usersWithRoles } from "../lib/notify";

const STAFF = ["accountant", "rector", "administrator"] as const;
const MANAGERS = ["accountant", "administrator"] as const;
const STRUCTURE_ADMINS = ["rector", "administrator"] as const;

const dateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD");
const optionalText = (max: number) =>
  z.string().trim().max(max).optional().or(z.literal(""));

function money(value: string | number) {
  return Number(value);
}

function toNull(value: string | undefined) {
  return value && value.length > 0 ? value : null;
}

async function isStaff(
  db: Parameters<typeof getStudentProfile>[0],
  userId: string,
) {
  const rows = await db
    .select({ role: roleAssignments.role })
    .from(roleAssignments)
    .where(eq(roleAssignments.userId, userId));

  return rows.some((row) => STAFF.includes(row.role as (typeof STAFF)[number]));
}

export const feesRouter = router({
  categories: protectedProcedure.query(async ({ ctx }) => {
    return ctx.db
      .select({
        id: reservationCategories.id,
        code: reservationCategories.code,
        name: reservationCategories.name,
      })
      .from(reservationCategories)
      .orderBy(asc(reservationCategories.name));
  }),

  structures: roleProcedure(...STAFF).query(async ({ ctx }) => {
    const year = await getActiveYear(ctx.db);

    return ctx.db
      .select({
        id: feeStructures.id,
        amount: feeStructures.amount,
        createdAt: feeStructures.createdAt,
        yearId: academicYears.id,
        yearLabel: academicYears.label,
        hostelId: hostels.id,
        hostelCode: hostels.code,
        hostelName: hostels.name,
        categoryId: reservationCategories.id,
        categoryCode: reservationCategories.code,
        categoryName: reservationCategories.name,
      })
      .from(feeStructures)
      .innerJoin(
        academicYears,
        eq(feeStructures.academicYearId, academicYears.id),
      )
      .innerJoin(hostels, eq(feeStructures.hostelId, hostels.id))
      .innerJoin(
        reservationCategories,
        eq(feeStructures.categoryId, reservationCategories.id),
      )
      .where(eq(feeStructures.academicYearId, year.id))
      .orderBy(asc(hostels.code), asc(reservationCategories.name));
  }),

  upsertStructure: roleProcedure(...STRUCTURE_ADMINS)
    .input(
      z.object({
        hostelId: z.string().uuid(),
        categoryId: z.string().uuid(),
        amount: z.coerce.number().positive().max(10_000_000),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const year = await getActiveYear(ctx.db);

      const [structure] = await ctx.db
        .insert(feeStructures)
        .values({
          academicYearId: year.id,
          hostelId: input.hostelId,
          categoryId: input.categoryId,
          amount: input.amount.toFixed(2),
        })
        .onConflictDoUpdate({
          target: [
            feeStructures.academicYearId,
            feeStructures.hostelId,
            feeStructures.categoryId,
          ],
          set: { amount: input.amount.toFixed(2) },
        })
        .returning();

      await audit(
        ctx.db,
        ctx.session.user.id,
        "fee_structure.upsert",
        "fee_structure",
        structure.id,
        {
          amount: input.amount,
        },
      );

      return structure;
    }),

  removeStructure: roleProcedure(...STRUCTURE_ADMINS)
    .input(z.object({ structureId: z.string().uuid() }))
    .mutation(async ({ ctx, input }) => {
      const [used] = await ctx.db
        .select({ total: count() })
        .from(feeAssignments)
        .where(eq(feeAssignments.feeStructureId, input.structureId));

      if ((used?.total ?? 0) > 0) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message:
            "Fee assignments already use this structure. Remove or regenerate them first.",
        });
      }

      const [deleted] = await ctx.db
        .delete(feeStructures)
        .where(eq(feeStructures.id, input.structureId))
        .returning({ id: feeStructures.id });

      if (!deleted) {
        throw new TRPCError({ code: "NOT_FOUND" });
      }

      await audit(
        ctx.db,
        ctx.session.user.id,
        "fee_structure.remove",
        "fee_structure",
        deleted.id,
      );
      return { ok: true };
    }),

  assignments: roleProcedure(...STAFF)
    .input(
      z.object({
        status: z
          .enum(["unpaid", "submitted", "verified", "rejected"])
          .optional(),
      }),
    )
    .query(async ({ ctx, input }) => {
      const year = await getActiveYear(ctx.db);
      const conditions = [eq(feeAssignments.academicYearId, year.id)];
      if (input.status)
        conditions.push(eq(feeAssignments.status, input.status));

      return ctx.db
        .select({
          id: feeAssignments.id,
          amount: feeAssignments.amount,
          status: feeAssignments.status,
          createdAt: feeAssignments.createdAt,
          studentId: studentProfiles.id,
          studentName: user.name,
          rollNumber: studentProfiles.rollNumber,
          branch: studentProfiles.branch,
          hostelId: hostels.id,
          hostelCode: hostels.code,
          hostelName: hostels.name,
          categoryId: reservationCategories.id,
          categoryCode: reservationCategories.code,
          categoryName: reservationCategories.name,
        })
        .from(feeAssignments)
        .innerJoin(
          studentProfiles,
          eq(feeAssignments.studentId, studentProfiles.id),
        )
        .innerJoin(user, eq(studentProfiles.userId, user.id))
        .innerJoin(
          feeStructures,
          eq(feeAssignments.feeStructureId, feeStructures.id),
        )
        .innerJoin(hostels, eq(feeStructures.hostelId, hostels.id))
        .innerJoin(
          reservationCategories,
          eq(feeStructures.categoryId, reservationCategories.id),
        )
        .where(and(...conditions))
        .orderBy(asc(hostels.code), asc(studentProfiles.rollNumber));
    }),

  generateAssignments: roleProcedure(...MANAGERS)
    .input(z.object({ hostelId: z.string().uuid().optional() }))
    .mutation(async ({ ctx, input }) => {
      const year = await getActiveYear(ctx.db);
      const conditions = [isNull(allocations.endDate)];
      if (input.hostelId)
        conditions.push(eq(allocations.hostelId, input.hostelId));

      const [people, categories, structures, existingAssignments] =
        await Promise.all([
          ctx.db
            .select({
              studentId: studentProfiles.id,
              studentName: user.name,
              rollNumber: studentProfiles.rollNumber,
              hostelId: allocations.hostelId,
              hostelCode: hostels.code,
              categoryId: studentProfiles.reservationCategoryId,
            })
            .from(allocations)
            .innerJoin(
              studentProfiles,
              eq(allocations.studentId, studentProfiles.id),
            )
            .innerJoin(user, eq(studentProfiles.userId, user.id))
            .innerJoin(hostels, eq(allocations.hostelId, hostels.id))
            .where(and(...conditions)),
          ctx.db
            .select({
              id: reservationCategories.id,
              code: reservationCategories.code,
            })
            .from(reservationCategories),
          ctx.db
            .select()
            .from(feeStructures)
            .where(eq(feeStructures.academicYearId, year.id)),
          ctx.db
            .select()
            .from(feeAssignments)
            .where(eq(feeAssignments.academicYearId, year.id)),
        ]);

      const openCategory = categories.find(
        (category) => category.code === "OPEN",
      );
      const structureMap = new Map(
        structures.map((structure) => [
          `${structure.hostelId}:${structure.categoryId}`,
          structure,
        ]),
      );
      const existingMap = new Map(
        existingAssignments.map((assignment) => [
          assignment.studentId,
          assignment,
        ]),
      );

      let created = 0;
      let updated = 0;
      let skipped = 0;
      const missing: Array<{
        studentName: string;
        rollNumber: string | null;
        hostelCode: string;
      }> = [];

      for (const person of people) {
        const categoryId = person.categoryId ?? openCategory?.id;
        const structure = categoryId
          ? structureMap.get(`${person.hostelId}:${categoryId}`)
          : undefined;

        if (!structure) {
          missing.push({
            studentName: person.studentName,
            rollNumber: person.rollNumber,
            hostelCode: person.hostelCode,
          });
          continue;
        }

        const existing = existingMap.get(person.studentId);

        if (!existing) {
          await ctx.db.insert(feeAssignments).values({
            studentId: person.studentId,
            feeStructureId: structure.id,
            academicYearId: year.id,
            amount: structure.amount,
            status: "unpaid",
          });
          created += 1;
          continue;
        }

        if (existing.status === "unpaid" || existing.status === "rejected") {
          const changed =
            existing.feeStructureId !== structure.id ||
            money(existing.amount) !== money(structure.amount) ||
            existing.status === "rejected";

          if (changed) {
            await ctx.db
              .update(feeAssignments)
              .set({
                feeStructureId: structure.id,
                amount: structure.amount,
                status: "unpaid",
              })
              .where(eq(feeAssignments.id, existing.id));
            updated += 1;
          } else {
            skipped += 1;
          }
        } else {
          skipped += 1;
        }
      }

      await audit(
        ctx.db,
        ctx.session.user.id,
        "fee_assignment.generate",
        "fee_assignment",
        year.id,
        {
          created,
          updated,
          skipped,
          missing: missing.length,
        },
      );

      return { created, updated, skipped, missing };
    }),

  setStudentCategory: roleProcedure(...MANAGERS)
    .input(
      z.object({ studentId: z.string().uuid(), categoryId: z.string().uuid() }),
    )
    .mutation(async ({ ctx, input }) => {
      const [category] = await ctx.db
        .select({ id: reservationCategories.id })
        .from(reservationCategories)
        .where(eq(reservationCategories.id, input.categoryId))
        .limit(1);

      if (!category) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Category not found",
        });
      }

      const [profile] = await ctx.db
        .update(studentProfiles)
        .set({ reservationCategoryId: input.categoryId })
        .where(eq(studentProfiles.id, input.studentId))
        .returning();

      if (!profile) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Student profile not found",
        });
      }

      await audit(
        ctx.db,
        ctx.session.user.id,
        "student.category",
        "student_profile",
        profile.id,
        {
          categoryId: input.categoryId,
        },
      );

      return profile;
    }),

  mine: protectedProcedure.query(async ({ ctx }) => {
    const year = await getActiveYear(ctx.db);
    const profile = await getStudentProfile(ctx.db, ctx.session.user.id);
    let window: StudentFeeWindow | null;
    if (profile) {
      window = await getStudentFeeWindow(ctx.db, profile.id, year.id);
    } else {
      const yearly = await getRegistrationWindow(ctx.db, year.id);
      window = yearly
        ? {
            feeOpensAt: yearly.feeOpensAt,
            feeClosesAt: yearly.feeClosesAt,
            open: isFeeWindowOpen(yearly),
            source: "global",
            awaitingAcceptance: false,
          }
        : null;
    }

    const base = {
      year: {
        id: year.id,
        label: year.label,
        startsOn: year.startsOn,
        endsOn: year.endsOn,
      },
      window,
      profile: profile
        ? {
            id: profile.id,
            rollNumber: profile.rollNumber,
            branch: profile.branch,
            reservationCategoryId: profile.reservationCategoryId,
          }
        : null,
      category: null as { id: string; code: string; name: string } | null,
      allocation: null as {
        hostelCode: string;
        hostelName: string;
        roomNumber: string;
        bedLabel: string;
      } | null,
      assignment: null as {
        id: string;
        amount: string;
        status: "unpaid" | "submitted" | "verified" | "rejected";
        createdAt: Date;
        structure: {
          hostelId: string;
          hostelCode: string;
          hostelName: string;
          categoryCode: string;
          categoryName: string;
        };
      } | null,
      payments: [] as Array<{
        id: string;
        amount: string;
        payerName: string | null;
        paidAt: string;
        mode: string;
        transactionRef: string | null;
        receiptUrl: string | null;
        status: "unpaid" | "submitted" | "verified" | "rejected";
        verifiedAt: Date | null;
        createdAt: Date;
        receiptId: string | null;
        receiptNumber: string | null;
      }>,
    };

    if (!profile) return base;

    const [category, allocation, assignmentRow, paymentRows] =
      await Promise.all([
        profile.reservationCategoryId
          ? ctx.db
              .select({
                id: reservationCategories.id,
                code: reservationCategories.code,
                name: reservationCategories.name,
              })
              .from(reservationCategories)
              .where(
                eq(reservationCategories.id, profile.reservationCategoryId),
              )
              .limit(1)
              .then((rows) => rows[0] ?? null)
          : Promise.resolve(null),
        ctx.db
          .select({
            hostelCode: hostels.code,
            hostelName: hostels.name,
            roomNumber: rooms.number,
            bedLabel: beds.label,
          })
          .from(allocations)
          .innerJoin(hostels, eq(allocations.hostelId, hostels.id))
          .innerJoin(rooms, eq(allocations.roomId, rooms.id))
          .innerJoin(beds, eq(allocations.bedId, beds.id))
          .where(
            and(
              eq(allocations.studentId, profile.id),
              isNull(allocations.endDate),
            ),
          )
          .limit(1)
          .then((rows) => rows[0] ?? null),
        ctx.db
          .select({
            id: feeAssignments.id,
            amount: feeAssignments.amount,
            status: feeAssignments.status,
            createdAt: feeAssignments.createdAt,
            hostelId: hostels.id,
            hostelCode: hostels.code,
            hostelName: hostels.name,
            categoryCode: reservationCategories.code,
            categoryName: reservationCategories.name,
          })
          .from(feeAssignments)
          .innerJoin(
            feeStructures,
            eq(feeAssignments.feeStructureId, feeStructures.id),
          )
          .innerJoin(hostels, eq(feeStructures.hostelId, hostels.id))
          .innerJoin(
            reservationCategories,
            eq(feeStructures.categoryId, reservationCategories.id),
          )
          .where(
            and(
              eq(feeAssignments.studentId, profile.id),
              eq(feeAssignments.academicYearId, year.id),
            ),
          )
          .limit(1)
          .then((rows) => rows[0] ?? null),
        ctx.db
          .select({
            id: feePayments.id,
            amount: feePayments.amount,
            payerName: feePayments.payerName,
            paidAt: feePayments.paidAt,
            mode: feePayments.mode,
            transactionRef: feePayments.transactionRef,
            receiptUrl: feePayments.receiptUrl,
            status: feePayments.status,
            verifiedAt: feePayments.verifiedAt,
            createdAt: feePayments.createdAt,
            receiptId: receipts.id,
            receiptNumber: receipts.number,
          })
          .from(feePayments)
          .leftJoin(receipts, eq(receipts.paymentId, feePayments.id))
          .where(eq(feePayments.studentId, profile.id))
          .orderBy(desc(feePayments.createdAt)),
      ]);

    return {
      ...base,
      category,
      allocation,
      assignment: assignmentRow
        ? {
            id: assignmentRow.id,
            amount: assignmentRow.amount,
            status: assignmentRow.status,
            createdAt: assignmentRow.createdAt,
            structure: {
              hostelId: assignmentRow.hostelId,
              hostelCode: assignmentRow.hostelCode,
              hostelName: assignmentRow.hostelName,
              categoryCode: assignmentRow.categoryCode,
              categoryName: assignmentRow.categoryName,
            },
          }
        : null,
      payments: paymentRows,
    };
  }),

  submitPayment: protectedProcedure
    .input(
      z.object({
        payerName: z.string().trim().min(2).max(120),
        amount: z.coerce.number().positive().max(10_000_000),
        paidAt: dateSchema,
        transactionRef: optionalText(120),
        receiptUrl: z.string().trim().url("Enter a valid receipt URL"),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const profile = await requireStudentProfile(ctx.db, ctx.session.user.id);
      const year = await getActiveYear(ctx.db);
      await requireOpenStudentFeeWindow(ctx.db, profile.id, year.id);

      const [assignment] = await ctx.db
        .select()
        .from(feeAssignments)
        .where(
          and(
            eq(feeAssignments.studentId, profile.id),
            eq(feeAssignments.academicYearId, year.id),
          ),
        )
        .limit(1);

      if (!assignment) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message:
            "No fee assignment exists for this academic year. Contact the Accountant.",
        });
      }

      if (assignment.status === "verified") {
        throw new TRPCError({
          code: "CONFLICT",
          message: "This fee is already verified",
        });
      }

      const [pending] = await ctx.db
        .select({ id: feePayments.id })
        .from(feePayments)
        .where(
          and(
            eq(feePayments.feeAssignmentId, assignment.id),
            eq(feePayments.status, "submitted"),
          ),
        )
        .limit(1);

      if (pending) {
        throw new TRPCError({
          code: "CONFLICT",
          message: "A payment is already awaiting verification",
        });
      }

      if (Math.abs(money(assignment.amount) - input.amount) > 0.009) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: `Amount must match the assigned fee of ₹${money(assignment.amount).toFixed(2)}`,
        });
      }

      if (input.paidAt > todayISO()) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Payment date cannot be in the future",
        });
      }

      const [payment] = await ctx.db
        .insert(feePayments)
        .values({
          feeAssignmentId: assignment.id,
          studentId: profile.id,
          amount: input.amount.toFixed(2),
          payerName: input.payerName,
          paidAt: input.paidAt,
          transactionRef: toNull(input.transactionRef),
          receiptUrl: input.receiptUrl,
          status: "submitted",
        })
        .returning();

      await ctx.db
        .update(feeAssignments)
        .set({ status: "submitted" })
        .where(eq(feeAssignments.id, assignment.id));

      await audit(
        ctx.db,
        ctx.session.user.id,
        "fee_payment.submit",
        "fee_payment",
        payment.id,
        {
          amount: input.amount,
        },
      );
      await notify(ctx.db, await usersWithRoles(ctx.db, ["accountant"]), {
        category: "approval",
        title: "Fee payment awaiting verification",
        body: `${input.payerName} · ₹${input.amount.toFixed(2)} · ${studentLabel(ctx.session.user.name, profile.rollNumber)}`,
        link: "/fees/manage",
      });

      return payment;
    }),

  payments: roleProcedure(...STAFF)
    .input(
      z.object({
        status: z
          .enum(["unpaid", "submitted", "verified", "rejected"])
          .optional(),
      }),
    )
    .query(async ({ ctx, input }) => {
      const year = await getActiveYear(ctx.db);
      const conditions = [eq(feeAssignments.academicYearId, year.id)];
      if (input.status) conditions.push(eq(feePayments.status, input.status));

      return ctx.db
        .select({
          id: feePayments.id,
          assignmentId: feeAssignments.id,
          assignmentStatus: feeAssignments.status,
          amount: feePayments.amount,
          payerName: feePayments.payerName,
          paidAt: feePayments.paidAt,
          mode: feePayments.mode,
          transactionRef: feePayments.transactionRef,
          receiptUrl: feePayments.receiptUrl,
          status: feePayments.status,
          verifiedAt: feePayments.verifiedAt,
          createdAt: feePayments.createdAt,
          studentId: studentProfiles.id,
          studentName: user.name,
          rollNumber: studentProfiles.rollNumber,
          branch: studentProfiles.branch,
          hostelCode: hostels.code,
          hostelName: hostels.name,
          categoryCode: reservationCategories.code,
          categoryName: reservationCategories.name,
          receiptId: receipts.id,
          receiptNumber: receipts.number,
        })
        .from(feePayments)
        .innerJoin(
          feeAssignments,
          eq(feePayments.feeAssignmentId, feeAssignments.id),
        )
        .innerJoin(
          studentProfiles,
          eq(feePayments.studentId, studentProfiles.id),
        )
        .innerJoin(user, eq(studentProfiles.userId, user.id))
        .innerJoin(
          feeStructures,
          eq(feeAssignments.feeStructureId, feeStructures.id),
        )
        .innerJoin(hostels, eq(feeStructures.hostelId, hostels.id))
        .innerJoin(
          reservationCategories,
          eq(feeStructures.categoryId, reservationCategories.id),
        )
        .leftJoin(receipts, eq(receipts.paymentId, feePayments.id))
        .where(and(...conditions))
        .orderBy(desc(feePayments.createdAt))
        .limit(300);
    }),

  verifyPayment: roleProcedure(...MANAGERS)
    .input(
      z.object({
        paymentId: z.string().uuid(),
        approve: z.boolean(),
        reason: optionalText(300),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const [row] = await ctx.db
        .select({
          payment: feePayments,
          assignment: feeAssignments,
          year: academicYears,
          hostel: hostels,
        })
        .from(feePayments)
        .innerJoin(
          feeAssignments,
          eq(feePayments.feeAssignmentId, feeAssignments.id),
        )
        .innerJoin(
          feeStructures,
          eq(feeAssignments.feeStructureId, feeStructures.id),
        )
        .innerJoin(hostels, eq(feeStructures.hostelId, hostels.id))
        .innerJoin(
          academicYears,
          eq(feeAssignments.academicYearId, academicYears.id),
        )
        .where(eq(feePayments.id, input.paymentId))
        .limit(1);

      if (!row) {
        throw new TRPCError({ code: "NOT_FOUND" });
      }

      if (row.payment.status !== "submitted") {
        throw new TRPCError({
          code: "CONFLICT",
          message: "This payment is not awaiting verification",
        });
      }

      if (!input.approve) {
        await ctx.db.transaction(async (tx) => {
          await tx
            .update(feePayments)
            .set({
              status: "rejected",
              verifiedById: ctx.session.user.id,
              verifiedAt: new Date(),
            })
            .where(eq(feePayments.id, row.payment.id));
          await tx
            .update(feeAssignments)
            .set({ status: "rejected" })
            .where(eq(feeAssignments.id, row.assignment.id));
        });

        await audit(
          ctx.db,
          ctx.session.user.id,
          "fee_payment.reject",
          "fee_payment",
          row.payment.id,
          {
            reason: input.reason ?? null,
          },
        );
        await notify(ctx.db, await userIdsForStudents(ctx.db, [row.payment.studentId]), {
          category: "fees",
          title: "Fee payment rejected",
          body: input.reason ?? "Check the amount and proof, then submit again.",
          link: "/fees",
        });

        return { ok: true, receipt: null };
      }

      const receipt = await ctx.db.transaction(async (tx) => {
        const yearNumber = Number(row.year.startsOn.slice(0, 4));
        const lockKey = `receipt:${row.hostel.id}:${yearNumber}`;

        await tx.execute(
          sql`select pg_advisory_xact_lock(hashtext(${lockKey}))`,
        );

        const [total] = await tx
          .select({ total: count() })
          .from(receipts)
          .where(
            and(
              eq(receipts.hostelId, row.hostel.id),
              eq(receipts.year, yearNumber),
            ),
          );

        const sequence = Number(total?.total ?? 0) + 1;
        const number = `${row.hostel.code}-${yearNumber}-${String(sequence).padStart(4, "0")}`;

        await tx
          .update(feePayments)
          .set({
            status: "verified",
            verifiedById: ctx.session.user.id,
            verifiedAt: new Date(),
          })
          .where(eq(feePayments.id, row.payment.id));

        await tx
          .update(feeAssignments)
          .set({ status: "verified" })
          .where(eq(feeAssignments.id, row.assignment.id));

        const [created] = await tx
          .insert(receipts)
          .values({
            paymentId: row.payment.id,
            number,
            hostelId: row.hostel.id,
            year: yearNumber,
          })
          .returning();

        return created!;
      });

      await audit(
        ctx.db,
        ctx.session.user.id,
        "fee_payment.verify",
        "fee_payment",
        row.payment.id,
        {
          receiptId: receipt.id,
          receiptNumber: receipt.number,
        },
      );
      await notify(ctx.db, await userIdsForStudents(ctx.db, [row.payment.studentId]), {
        category: "fees",
        title: "Fee payment verified",
        body: `Receipt ${receipt.number} is ready.`,
        link: `/fees/receipts/${receipt.id}`,
      });

      return { ok: true, receipt };
    }),

  receipts: roleProcedure(...STAFF).query(async ({ ctx }) => {
    const year = await getActiveYear(ctx.db);

    return ctx.db
      .select({
        id: receipts.id,
        number: receipts.number,
        issuedAt: receipts.issuedAt,
        year: receipts.year,
        paymentId: feePayments.id,
        amount: feePayments.amount,
        studentName: user.name,
        rollNumber: studentProfiles.rollNumber,
        hostelCode: hostels.code,
        hostelName: hostels.name,
      })
      .from(receipts)
      .innerJoin(feePayments, eq(receipts.paymentId, feePayments.id))
      .innerJoin(
        feeAssignments,
        eq(feePayments.feeAssignmentId, feeAssignments.id),
      )
      .innerJoin(studentProfiles, eq(feePayments.studentId, studentProfiles.id))
      .innerJoin(user, eq(studentProfiles.userId, user.id))
      .innerJoin(hostels, eq(receipts.hostelId, hostels.id))
      .where(eq(feeAssignments.academicYearId, year.id))
      .orderBy(desc(receipts.issuedAt))
      .limit(300);
  }),

  receiptGet: protectedProcedure
    .input(z.object({ receiptId: z.string().uuid() }))
    .query(async ({ ctx, input }) => {
      const [row] = await ctx.db
        .select({
          receipt: receipts,
          payment: feePayments,
          assignment: feeAssignments,
          year: academicYears,
          hostel: hostels,
          category: reservationCategories,
          studentId: studentProfiles.id,
          studentName: user.name,
          rollNumber: studentProfiles.rollNumber,
          branch: studentProfiles.branch,
        })
        .from(receipts)
        .innerJoin(feePayments, eq(receipts.paymentId, feePayments.id))
        .innerJoin(
          feeAssignments,
          eq(feePayments.feeAssignmentId, feeAssignments.id),
        )
        .innerJoin(
          academicYears,
          eq(feeAssignments.academicYearId, academicYears.id),
        )
        .innerJoin(
          feeStructures,
          eq(feeAssignments.feeStructureId, feeStructures.id),
        )
        .innerJoin(hostels, eq(feeStructures.hostelId, hostels.id))
        .innerJoin(
          reservationCategories,
          eq(feeStructures.categoryId, reservationCategories.id),
        )
        .innerJoin(
          studentProfiles,
          eq(feePayments.studentId, studentProfiles.id),
        )
        .innerJoin(user, eq(studentProfiles.userId, user.id))
        .where(eq(receipts.id, input.receiptId))
        .limit(1);

      if (!row) {
        throw new TRPCError({ code: "NOT_FOUND" });
      }

      const profile = await getStudentProfile(ctx.db, ctx.session.user.id);
      const owner = profile?.id === row.studentId;
      const staff = await isStaff(ctx.db, ctx.session.user.id);

      if (!owner && !staff) {
        throw new TRPCError({ code: "FORBIDDEN" });
      }

      return row;
    }),

  documentsQueue: roleProcedure(...STAFF)
    .input(z.object({ scope: z.enum(["all", "fee", "other"]).default("all") }))
    .query(async ({ ctx, input }) => {
      const condition =
        input.scope === "fee"
          ? eq(documents.type, "fee_proof")
          : input.scope === "other"
            ? ne(documents.type, "fee_proof")
            : undefined;

      return ctx.db
        .select({
          id: documents.id,
          type: documents.type,
          fileUrl: documents.fileUrl,
          verified: documents.verified,
          verifiedById: documents.verifiedById,
          createdAt: documents.createdAt,
          studentId: studentProfiles.id,
          studentName: user.name,
          rollNumber: studentProfiles.rollNumber,
          branch: studentProfiles.branch,
        })
        .from(documents)
        .innerJoin(studentProfiles, eq(documents.studentId, studentProfiles.id))
        .innerJoin(user, eq(studentProfiles.userId, user.id))
        .where(condition)
        .orderBy(asc(documents.verified), desc(documents.createdAt))
        .limit(300);
    }),

  verifyDocument: roleProcedure(...STAFF)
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

      const roles = ctx.roles as string[];
      const allowed =
        roles.includes("administrator") ||
        (document.type === "fee_proof"
          ? roles.includes("accountant")
          : roles.includes("rector"));

      if (!allowed) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message:
            document.type === "fee_proof"
              ? "Only the Accountant verifies fee proofs"
              : "Only the Rector verifies personal documents",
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
          type: document.type,
        },
      );
      await notify(ctx.db, await userIdsForStudents(ctx.db, [document.studentId]), {
        category: "documents",
        title: input.verified ? "Document verified" : "Document needs attention",
        body: `Your ${document.type.replaceAll("_", " ")} was ${input.verified ? "verified" : "marked unverified"}.`,
        link: "/documents",
      });

      return updated;
    }),
});
