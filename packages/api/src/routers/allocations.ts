import { TRPCError } from "@trpc/server";
import { and, asc, desc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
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
import { protectedProcedure, roleProcedure, router } from "../trpc";
import { audit, requireStudentProfile, todayISO } from "../lib/helpers";
import {
  importResidents,
  residentImportRowSchema,
} from "../lib/resident-import";

export const allocationsRouter = router({
  mine: protectedProcedure.query(async ({ ctx }) => {
    const profile = await requireStudentProfile(ctx.db, ctx.session.user.id);

    const [activeRow] = await ctx.db
      .select({ allocation: allocations, hostel: hostels, room: rooms, bed: beds })
      .from(allocations)
      .innerJoin(hostels, eq(allocations.hostelId, hostels.id))
      .innerJoin(rooms, eq(allocations.roomId, rooms.id))
      .innerJoin(beds, eq(allocations.bedId, beds.id))
      .where(and(eq(allocations.studentId, profile.id), isNull(allocations.endDate)))
      .limit(1);

    const history = await ctx.db
      .select({ entry: roomHistory, hostel: hostels, room: rooms })
      .from(roomHistory)
      .innerJoin(hostels, eq(roomHistory.hostelId, hostels.id))
      .innerJoin(rooms, eq(roomHistory.roomId, rooms.id))
      .where(eq(roomHistory.studentId, profile.id))
      .orderBy(desc(roomHistory.fromDate));

    return {
      active: activeRow
        ? {
            ...activeRow.allocation,
            hostel: {
              id: activeRow.hostel.id,
              code: activeRow.hostel.code,
              name: activeRow.hostel.name,
            },
            room: { id: activeRow.room.id, number: activeRow.room.number },
            bed: { id: activeRow.bed.id, label: activeRow.bed.label },
          }
        : null,
      history: history.map((row) => ({
        ...row.entry,
        hostel: { id: row.hostel.id, code: row.hostel.code, name: row.hostel.name },
        room: { id: row.room.id, number: row.room.number },
      })),
    };
  }),

  vacate: protectedProcedure
    .input(z.object({ studentId: z.string().uuid().optional() }))
    .mutation(async ({ ctx, input }) => {
      const profile = await requireStudentProfile(ctx.db, ctx.session.user.id);
      let targetStudentId = profile.id;

      if (input.studentId && input.studentId !== profile.id) {
        const roles = await ctx.db
          .select({ role: roleAssignments.role })
          .from(roleAssignments)
          .where(eq(roleAssignments.userId, ctx.session.user.id));

        const allowed = roles.some((row) =>
          ["warden", "rector", "administrator"].includes(row.role),
        );

        if (!allowed) {
          throw new TRPCError({
            code: "FORBIDDEN",
            message: "Only hostel staff can vacate another student",
          });
        }

        targetStudentId = input.studentId;
      }

      const [allocation] = await ctx.db
        .select()
        .from(allocations)
        .where(and(eq(allocations.studentId, targetStudentId), isNull(allocations.endDate)))
        .limit(1);

      if (!allocation) {
        throw new TRPCError({ code: "NOT_FOUND", message: "No active allocation" });
      }

      const endDate = todayISO();

      await ctx.db.transaction(async (tx) => {
        await tx
          .update(allocations)
          .set({ endDate })
          .where(eq(allocations.id, allocation.id));

        await tx.update(beds).set({ isOccupied: false }).where(eq(beds.id, allocation.bedId));

        await tx
          .update(studentProfiles)
          .set({ status: "vacated" })
          .where(eq(studentProfiles.id, targetStudentId));

        await tx
          .update(applications)
          .set({ status: "withdrawn" })
          .where(
            and(
              eq(applications.studentId, targetStudentId),
              eq(applications.academicYearId, allocation.academicYearId),
            ),
          );

        await tx
          .update(roomHistory)
          .set({ toDate: endDate })
          .where(
            and(
              eq(roomHistory.studentId, targetStudentId),
              eq(roomHistory.roomId, allocation.roomId),
              isNull(roomHistory.toDate),
            ),
          );
      });

      await audit(ctx.db, ctx.session.user.id, "allocation.vacate", "allocation", allocation.id, {
        studentId: targetStudentId,
      });

      return { ok: true };
    }),


  importResidents: roleProcedure("allocator", "administrator")
    .input(
      z.object({
        defaultPassword: z.string().min(8).max(72).default("ChangeMe123!"),
        rows: z.array(residentImportRowSchema).min(1).max(500),
      }),
    )
    .mutation(async ({ ctx, input }) =>
      importResidents({
        db: ctx.db,
        actorId: ctx.session.user.id,
        defaultPassword: input.defaultPassword,
        rows: input.rows,
      }),
    ),

  byHostel: roleProcedure("warden", "rector", "administrator", "allocator")
    .input(z.object({ hostelId: z.string().uuid() }))
    .query(async ({ ctx, input }) => {
      const rows = await ctx.db
        .select({
          allocation: allocations,
          name: user.name,
          rollNumber: studentProfiles.rollNumber,
          room: rooms,
          bed: beds,
        })
        .from(allocations)
        .innerJoin(studentProfiles, eq(allocations.studentId, studentProfiles.id))
        .innerJoin(user, eq(studentProfiles.userId, user.id))
        .innerJoin(rooms, eq(allocations.roomId, rooms.id))
        .innerJoin(beds, eq(allocations.bedId, beds.id))
        .where(and(eq(allocations.hostelId, input.hostelId), isNull(allocations.endDate)))
        .orderBy(asc(rooms.number), asc(beds.label));

      return rows.map((row) => ({
        ...row.allocation,
        name: row.name,
        rollNumber: row.rollNumber,
        room: { id: row.room.id, number: row.room.number },
        bed: { id: row.bed.id, label: row.bed.label },
      }));
    }),
});
