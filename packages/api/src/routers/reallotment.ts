import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { and, asc, count, eq, inArray, isNull, ne } from "drizzle-orm";
import {
  academicYears,
  allocations,
  allotmentGroups,
  applications,
  groupMembers,
  hostels,
  rooms,
  studentProfiles,
  user,
} from "@hostel/db/schema";
import { protectedProcedure, roleProcedure, router } from "../trpc";
import { audit, getActiveYear, requireStudentProfile } from "../lib/helpers";
import {
  RETENTION_THRESHOLD_KEY,
  averageCgpa,
  denyRetention,
  evaluateRetention,
  getActiveAllocation,
  getRetentionThreshold,
  getVacateOn,
  retainGroup,
  roomOccupants,
  runScheduledVacate,
  saveSetting,
  vacateOnKey,
} from "../lib/reallotment";

const ALLOCATOR_ROLES = ["allocator", "administrator"] as const;
const ACTIVE_APPLICATION = ["applied", "verified", "ranklisted"] as const;

export const reallotmentRouter = router({
  // Student view: am I carried over from last year, and what happens next?
  mine: protectedProcedure.query(async ({ ctx }) => {
    const profile = await requireStudentProfile(ctx.db, ctx.session.user.id);
    const year = await getActiveYear(ctx.db);
    const allocation = await getActiveAllocation(ctx.db, profile.id);
    const [threshold, vacateOn] = await Promise.all([
      getRetentionThreshold(ctx.db),
      getVacateOn(ctx.db, year.id),
    ]);

    if (!allocation) {
      return {
        carriedOver: false as const,
        threshold,
        vacateOn,
        room: null,
        yearLabel: null,
      };
    }

    const [room] = await ctx.db
      .select({
        id: rooms.id,
        number: rooms.number,
        capacity: rooms.capacity,
        hostelCode: hostels.code,
      })
      .from(rooms)
      .innerJoin(hostels, eq(rooms.hostelId, hostels.id))
      .where(eq(rooms.id, allocation.roomId))
      .limit(1);
    const [allocationYear] = await ctx.db
      .select({ label: academicYears.label })
      .from(academicYears)
      .where(eq(academicYears.id, allocation.academicYearId))
      .limit(1);

    return {
      carriedOver: allocation.academicYearId !== year.id,
      threshold,
      vacateOn,
      room: room ?? null,
      yearLabel: allocationYear?.label ?? null,
    };
  }),

  // Leader asks to keep the current room for the whole room group (D-117).
  requestRetention: protectedProcedure.mutation(async ({ ctx }) => {
    const profile = await requireStudentProfile(ctx.db, ctx.session.user.id);
    const year = await getActiveYear(ctx.db);

    const [membership] = await ctx.db
      .select({ group: allotmentGroups })
      .from(groupMembers)
      .innerJoin(allotmentGroups, eq(groupMembers.groupId, allotmentGroups.id))
      .where(
        and(
          eq(groupMembers.studentId, profile.id),
          eq(allotmentGroups.academicYearId, year.id),
        ),
      )
      .limit(1);
    const group = membership?.group;

    if (!group || !group.retainRoomId) {
      throw new TRPCError({
        code: "NOT_FOUND",
        message: "You are not in a carry-forward group",
      });
    }
    if (group.leaderStudentId !== profile.id) {
      throw new TRPCError({
        code: "FORBIDDEN",
        message: "Only the group leader can request",
      });
    }
    if (group.status !== "forming") {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: `This request is already ${group.status}`,
      });
    }

    const members = await ctx.db
      .select({ studentId: groupMembers.studentId })
      .from(groupMembers)
      .where(eq(groupMembers.groupId, group.id));
    const occupants = await roomOccupants(ctx.db, group.retainRoomId);

    const memberIds = new Set(members.map((member) => member.studentId));
    const missing = occupants.filter(
      (occupant) => !memberIds.has(occupant.studentId),
    );
    if (missing.length > 0 || occupants.length !== members.length) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: `All ${occupants.length} current occupants of the room must be in the group (${members.length} added)`,
      });
    }
    if (occupants.some((occupant) => occupant.academicYearId === year.id)) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "This room is already allotted for the current year",
      });
    }

    const memberApplications = await ctx.db
      .select({
        studentId: applications.studentId,
        status: applications.status,
      })
      .from(applications)
      .where(
        and(
          eq(applications.academicYearId, year.id),
          inArray(applications.studentId, [...memberIds]),
        ),
      );
    const active = memberApplications.filter((row) =>
      (ACTIVE_APPLICATION as readonly string[]).includes(row.status),
    );
    if (active.length !== members.length) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "Every member must submit this year's application first",
      });
    }

    await ctx.db
      .update(allotmentGroups)
      .set({ status: "retention_requested" })
      .where(eq(allotmentGroups.id, group.id));
    await audit(
      ctx.db,
      ctx.session.user.id,
      "retention.request",
      "allotment_group",
      group.id,
      {
        roomId: group.retainRoomId,
      },
    );

    return { ok: true };
  }),

  overview: roleProcedure(...ALLOCATOR_ROLES, "rector").query(
    async ({ ctx }) => {
      const year = await getActiveYear(ctx.db);
      // Lazily applies the vacate date the first time the console is opened after it.
      const vacateRun = await runScheduledVacate(
        ctx.db,
        year.id,
        ctx.session.user.id,
      );
      const [threshold, vacateOn] = await Promise.all([
        getRetentionThreshold(ctx.db),
        getVacateOn(ctx.db, year.id),
      ]);

      const [[carried], [renewed]] = await Promise.all([
        ctx.db
          .select({ value: count() })
          .from(allocations)
          .where(
            and(
              isNull(allocations.endDate),
              ne(allocations.academicYearId, year.id),
            ),
          ),
        ctx.db
          .select({ value: count() })
          .from(allocations)
          .where(
            and(
              isNull(allocations.endDate),
              eq(allocations.academicYearId, year.id),
            ),
          ),
      ]);

      const groups = await ctx.db
        .select({
          group: allotmentGroups,
          roomNumber: rooms.number,
          hostelCode: hostels.code,
        })
        .from(allotmentGroups)
        .innerJoin(rooms, eq(allotmentGroups.retainRoomId, rooms.id))
        .innerJoin(hostels, eq(rooms.hostelId, hostels.id))
        .where(eq(allotmentGroups.academicYearId, year.id))
        .orderBy(asc(hostels.code), asc(rooms.number));

      const groupIds = groups.map((row) => row.group.id);
      const memberRows =
        groupIds.length > 0
          ? await ctx.db
              .select({
                groupId: groupMembers.groupId,
                studentId: groupMembers.studentId,
                profile: studentProfiles,
                name: user.name,
                applicationStatus: applications.status,
              })
              .from(groupMembers)
              .innerJoin(
                studentProfiles,
                eq(groupMembers.studentId, studentProfiles.id),
              )
              .innerJoin(user, eq(studentProfiles.userId, user.id))
              .leftJoin(
                applications,
                and(
                  eq(applications.studentId, groupMembers.studentId),
                  eq(applications.academicYearId, year.id),
                ),
              )
              .where(inArray(groupMembers.groupId, groupIds))
          : [];

      return {
        year: { id: year.id, label: year.label },
        threshold,
        vacateOn,
        vacatedNow: vacateRun.vacated,
        carriedOver: carried?.value ?? 0,
        renewed: renewed?.value ?? 0,
        groups: groups.map((row) => {
          const members = memberRows.filter(
            (member) => member.groupId === row.group.id,
          );
          return {
            id: row.group.id,
            status: row.group.status,
            room: `Block ${row.hostelCode} · ${row.roomNumber}`,
            avgCgpa: averageCgpa(members.map((member) => member.profile)),
            members: members.map((member) => ({
              studentId: member.studentId,
              name: member.name,
              rollNumber: member.profile.rollNumber,
              cgpa: member.profile.cgpa,
              applicationStatus: member.applicationStatus ?? "none",
            })),
          };
        }),
      };
    },
  ),

  updateSettings: roleProcedure(...ALLOCATOR_ROLES)
    .input(
      z.object({
        threshold: z.coerce.number().min(0).max(10),
        vacateOn: z.string().date().nullable(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const year = await getActiveYear(ctx.db);
      await saveSetting(ctx.db, RETENTION_THRESHOLD_KEY, input.threshold);
      await saveSetting(ctx.db, vacateOnKey(year.id), input.vacateOn);
      await audit(
        ctx.db,
        ctx.session.user.id,
        "reallotment.settings",
        "setting",
        year.id,
        {
          threshold: input.threshold,
          vacateOn: input.vacateOn,
        },
      );
      return { ok: true };
    }),

  evaluate: roleProcedure(...ALLOCATOR_ROLES).mutation(async ({ ctx }) => {
    const year = await getActiveYear(ctx.db);
    return evaluateRetention(ctx.db, year.id, ctx.session.user.id);
  }),

  // Allocator override of the automatic decision (D-118).
  decide: roleProcedure(...ALLOCATOR_ROLES)
    .input(z.object({ groupId: z.string().uuid(), approve: z.boolean() }))
    .mutation(async ({ ctx, input }) => {
      const year = await getActiveYear(ctx.db);
      const [group] = await ctx.db
        .select()
        .from(allotmentGroups)
        .where(
          and(
            eq(allotmentGroups.id, input.groupId),
            eq(allotmentGroups.academicYearId, year.id),
          ),
        )
        .limit(1);

      if (!group || !group.retainRoomId) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Carry-forward group not found",
        });
      }
      // Approve a pending or auto-denied request; deny only a pending one.
      const allowed = input.approve
        ? ["retention_requested", "retention_denied"]
        : ["retention_requested"];
      if (!allowed.includes(group.status)) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: `Group is ${group.status}`,
        });
      }

      if (input.approve) {
        await retainGroup(
          ctx.db,
          group,
          year.id,
          ctx.session.user.id,
          "override",
        );
      } else {
        const members = await ctx.db
          .select({ profile: studentProfiles })
          .from(groupMembers)
          .innerJoin(
            studentProfiles,
            eq(groupMembers.studentId, studentProfiles.id),
          )
          .where(eq(groupMembers.groupId, group.id));
        await denyRetention(
          ctx.db,
          group,
          ctx.session.user.id,
          "override",
          averageCgpa(members.map((member) => member.profile)),
        );
      }

      return { ok: true };
    }),

  runVacate: roleProcedure(...ALLOCATOR_ROLES).mutation(async ({ ctx }) => {
    const year = await getActiveYear(ctx.db);
    const vacateOn = await getVacateOn(ctx.db, year.id);
    if (!vacateOn) {
      throw new TRPCError({
        code: "PRECONDITION_FAILED",
        message: "Set a vacate date first",
      });
    }
    return runScheduledVacate(ctx.db, year.id, ctx.session.user.id, {
      force: true,
    });
  }),
});
