import { TRPCError } from "@trpc/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import type { Database } from "@hostel/db";
import {
  allotmentGroups,
  groupMembers,
  studentProfiles,
  user,
} from "@hostel/db/schema";
import { getActiveAllocation } from "../lib/reallotment";
import { protectedProcedure, router } from "../trpc";
import {
  assertPriorityScore,
  audit,
  getActiveYear,
  getApplication,
  priorityScore,
  requireStudentProfile,
} from "../lib/helpers";

async function findMembership(
  db: Database,
  studentId: string,
  academicYearId: string,
) {
  const [row] = await db
    .select({ group: allotmentGroups })
    .from(groupMembers)
    .innerJoin(allotmentGroups, eq(groupMembers.groupId, allotmentGroups.id))
    .where(
      and(
        eq(groupMembers.studentId, studentId),
        eq(allotmentGroups.academicYearId, academicYearId),
      ),
    )
    .limit(1);

  return row?.group ?? null;
}

async function recomputeGroupScore(db: Database, groupId: string) {
  const rows = await db
    .select({ profile: studentProfiles })
    .from(groupMembers)
    .innerJoin(studentProfiles, eq(groupMembers.studentId, studentProfiles.id))
    .where(eq(groupMembers.groupId, groupId));

  const scores = rows.map((row) => priorityScore(row.profile));

  if (scores.length === 0 || scores.some((score) => score === null)) {
    await db
      .update(allotmentGroups)
      .set({ avgCgpa: null })
      .where(eq(allotmentGroups.id, groupId));
    return;
  }

  const average =
    scores.reduce<number>((sum, score) => sum + (score ?? 0), 0) /
    scores.length;

  await db
    .update(allotmentGroups)
    .set({ avgCgpa: average.toFixed(2) })
    .where(eq(allotmentGroups.id, groupId));
}

export const groupsRouter = router({
  create: protectedProcedure
    .input(z.object({ carryForward: z.boolean().default(false) }).optional())
    .mutation(async ({ ctx, input }) => {
      const profile = await requireStudentProfile(ctx.db, ctx.session.user.id);
      const year = await getActiveYear(ctx.db);
      const application = await getApplication(ctx.db, profile.id, year.id);

      if (
        !application ||
        ["withdrawn", "rejected", "allotted"].includes(application.status)
      ) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: "Submit an active application before forming a group",
        });
      }

      const existing = await findMembership(ctx.db, profile.id, year.id);

      if (existing) {
        throw new TRPCError({
          code: "CONFLICT",
          message: "You are already in a group",
        });
      }

      const score = assertPriorityScore(profile);

      // Carry-forward groups keep the leader's current room (D-117).
      let retainRoomId: string | null = null;
      if (input?.carryForward) {
        const allocation = await getActiveAllocation(ctx.db, profile.id);
        if (!allocation || allocation.academicYearId === year.id) {
          throw new TRPCError({
            code: "PRECONDITION_FAILED",
            message:
              "Only residents carried over from last year can keep their room",
          });
        }
        retainRoomId = allocation.roomId;
      }

      const [group] = await ctx.db
        .insert(allotmentGroups)
        .values({
          leaderStudentId: profile.id,
          academicYearId: year.id,
          avgCgpa: score.toFixed(2),
          retainRoomId,
          status: "forming",
        })
        .returning();

      await ctx.db
        .insert(groupMembers)
        .values({ groupId: group.id, studentId: profile.id });
      await audit(
        ctx.db,
        ctx.session.user.id,
        "group.create",
        "allotment_group",
        group.id,
      );

      return group;
    }),

  addMember: protectedProcedure
    .input(
      z.object({
        rollNumber: z
          .string()
          .trim()
          .regex(/^\d{9}$/),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const profile = await requireStudentProfile(ctx.db, ctx.session.user.id);
      const year = await getActiveYear(ctx.db);
      const group = await findMembership(ctx.db, profile.id, year.id);

      if (!group) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "You are not in a group",
        });
      }

      if (group.leaderStudentId !== profile.id) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Only the group leader can add members",
        });
      }

      if (group.status !== "forming") {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: "This group is locked",
        });
      }

      const members = await ctx.db
        .select({ studentId: groupMembers.studentId })
        .from(groupMembers)
        .where(eq(groupMembers.groupId, group.id));

      if (members.length >= 4) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "A group can have at most 4 members",
        });
      }

      const [target] = await ctx.db
        .select()
        .from(studentProfiles)
        .where(eq(studentProfiles.rollNumber, input.rollNumber))
        .limit(1);

      if (!target) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "No student with that roll number",
        });
      }

      if (target.id === profile.id) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "You are already in this group",
        });
      }

      if (target.gender !== profile.gender) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Group members must be of the same gender",
        });
      }

      const targetApplication = await getApplication(
        ctx.db,
        target.id,
        year.id,
      );

      if (
        !targetApplication ||
        ["withdrawn", "rejected", "allotted"].includes(targetApplication.status)
      ) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "That student has no active application",
        });
      }

      if (group.retainRoomId) {
        const targetAllocation = await getActiveAllocation(ctx.db, target.id);
        if (targetAllocation?.roomId !== group.retainRoomId) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Only current roommates can join a carry-forward group",
          });
        }
      }

      const targetMembership = await findMembership(ctx.db, target.id, year.id);

      if (targetMembership) {
        throw new TRPCError({
          code: "CONFLICT",
          message: "That student is already in a group",
        });
      }

      await ctx.db
        .insert(groupMembers)
        .values({ groupId: group.id, studentId: target.id });
      await recomputeGroupScore(ctx.db, group.id);
      await audit(
        ctx.db,
        ctx.session.user.id,
        "group.add_member",
        "allotment_group",
        group.id,
        {
          studentId: target.id,
        },
      );

      return { ok: true };
    }),

  removeMember: protectedProcedure
    .input(z.object({ studentId: z.string().uuid() }))
    .mutation(async ({ ctx, input }) => {
      const profile = await requireStudentProfile(ctx.db, ctx.session.user.id);
      const year = await getActiveYear(ctx.db);
      const group = await findMembership(ctx.db, profile.id, year.id);

      if (!group || group.leaderStudentId !== profile.id) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Only the group leader can remove members",
        });
      }

      if (input.studentId === profile.id) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Use leave group to remove yourself",
        });
      }

      await ctx.db
        .delete(groupMembers)
        .where(
          and(
            eq(groupMembers.groupId, group.id),
            eq(groupMembers.studentId, input.studentId),
          ),
        );

      await recomputeGroupScore(ctx.db, group.id);
      await audit(
        ctx.db,
        ctx.session.user.id,
        "group.remove_member",
        "allotment_group",
        group.id,
        {
          studentId: input.studentId,
        },
      );

      return { ok: true };
    }),

  leave: protectedProcedure.mutation(async ({ ctx }) => {
    const profile = await requireStudentProfile(ctx.db, ctx.session.user.id);
    const year = await getActiveYear(ctx.db);
    const group = await findMembership(ctx.db, profile.id, year.id);

    if (!group) {
      throw new TRPCError({
        code: "NOT_FOUND",
        message: "You are not in a group",
      });
    }

    if (group.leaderStudentId === profile.id) {
      await ctx.db
        .delete(allotmentGroups)
        .where(eq(allotmentGroups.id, group.id));
      await audit(
        ctx.db,
        ctx.session.user.id,
        "group.disband",
        "allotment_group",
        group.id,
      );
      return { ok: true, disbanded: true };
    }

    await ctx.db
      .delete(groupMembers)
      .where(
        and(
          eq(groupMembers.groupId, group.id),
          eq(groupMembers.studentId, profile.id),
        ),
      );

    await recomputeGroupScore(ctx.db, group.id);
    await audit(
      ctx.db,
      ctx.session.user.id,
      "group.leave",
      "allotment_group",
      group.id,
    );

    return { ok: true, disbanded: false };
  }),

  search: protectedProcedure
    .input(
      z.object({
        rollNumber: z
          .string()
          .trim()
          .regex(/^\d{9}$/),
      }),
    )
    .query(async ({ ctx, input }) => {
      const year = await getActiveYear(ctx.db);

      const [profile] = await ctx.db
        .select({
          id: studentProfiles.id,
          rollNumber: studentProfiles.rollNumber,
          branch: studentProfiles.branch,
          studyYear: studentProfiles.studyYear,
          gender: studentProfiles.gender,
          name: user.name,
        })
        .from(studentProfiles)
        .innerJoin(user, eq(studentProfiles.userId, user.id))
        .where(eq(studentProfiles.rollNumber, input.rollNumber))
        .limit(1);

      if (!profile) {
        return null;
      }

      const [application, membership] = await Promise.all([
        getApplication(ctx.db, profile.id, year.id),
        findMembership(ctx.db, profile.id, year.id),
      ]);

      return {
        rollNumber: profile.rollNumber,
        name: profile.name,
        branch: profile.branch,
        studyYear: profile.studyYear,
        gender: profile.gender,
        hasApplication: Boolean(
          application &&
          !["withdrawn", "rejected"].includes(application.status),
        ),
        inGroup: Boolean(membership),
      };
    }),
});
