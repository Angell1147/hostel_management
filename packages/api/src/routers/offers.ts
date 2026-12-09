import { TRPCError } from "@trpc/server";
import {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNull,
  lt,
  notInArray,
} from "drizzle-orm";
import { z } from "zod";
import type { Database } from "@hostel/db";
import {
  allotmentGroups,
  allotmentOffers,
  allocations,
  applications,
  beds,
  blockPreferences,
  groupMembers,
  hostels,
  ranklistEntries,
  reservationCategories,
  roomHistory,
  rooms,
  studentProfiles,
  user,
} from "@hostel/db/schema";
import { protectedProcedure, roleProcedure, router } from "../trpc";
import {
  audit,
  ensureFeeAssignment,
  getActiveYear,
  getOfferExpiryHours,
  hostelTypeForGender,
  requireStudentProfile,
  todayISO,
} from "../lib/helpers";
import { assignQuotaBuckets, getQuotaConfig, prioritySourceLabel } from "../lib/quotas";
import { endAllocation } from "../lib/reallotment";
import { notify, userIdsForStudents } from "../lib/notify";

const STAFF_ROLES = ["allocator", "warden", "rector", "administrator"] as const;

async function expireStaleOffers(db: Database) {
  const now = new Date();

  const expired = await db
    .update(allotmentOffers)
    .set({ status: "expired" })
    .where(and(eq(allotmentOffers.status, "pending"), lt(allotmentOffers.expiresAt, now)))
    .returning({ studentId: allotmentOffers.studentId });

  if (expired.length === 0) {
    return 0;
  }

  const studentIds = [...new Set(expired.map((row) => row.studentId))];

  await db
    .update(applications)
    .set({ status: "ranklisted" })
    .where(
      and(
        inArray(applications.studentId, studentIds),
        eq(applications.status, "offered"),
      ),
    );

  return expired.length;
}

export const offersRouter = router({
  issue: roleProcedure(...STAFF_ROLES)
    .input(
      z.object({
        applicationId: z.string().uuid(),
        roomId: z.string().uuid().optional(),
        bedIds: z.array(z.string().uuid()).min(1).optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const year = await getActiveYear(ctx.db);

      const [row] = await ctx.db
        .select({ application: applications, profile: studentProfiles })
        .from(applications)
        .innerJoin(studentProfiles, eq(applications.studentId, studentProfiles.id))
        .where(eq(applications.id, input.applicationId))
        .limit(1);

      if (!row) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Application not found" });
      }

      if (row.application.academicYearId !== year.id) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Application is for a different academic year",
        });
      }

      if (!["verified", "ranklisted", "offered"].includes(row.application.status)) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: "Verify the application before issuing an offer",
        });
      }

      const [published] = await ctx.db
        .select({ total: count() })
        .from(ranklistEntries)
        .where(
          and(
            eq(ranklistEntries.academicYearId, year.id),
            eq(ranklistEntries.published, true),
          ),
        );

      if (!published || published.total === 0) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: "Publish the ranklist before issuing offers",
        });
      }

      const [group] = await ctx.db
        .select()
        .from(allotmentGroups)
        .where(
          and(
            eq(allotmentGroups.leaderStudentId, row.profile.id),
            eq(allotmentGroups.academicYearId, year.id),
          ),
        )
        .limit(1);

      const members: Array<{ studentId: string; profile: typeof studentProfiles.$inferSelect }> =
        group
          ? await ctx.db
              .select({ studentId: groupMembers.studentId, profile: studentProfiles })
              .from(groupMembers)
              .innerJoin(studentProfiles, eq(groupMembers.studentId, studentProfiles.id))
              .where(eq(groupMembers.groupId, group.id))
          : [{ studentId: row.profile.id, profile: row.profile }];

      if (members.length === 0) {
        throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Empty group" });
      }

      if (members.some((member) => member.profile.gender !== row.profile.gender)) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Group members must be of the same gender",
        });
      }

      const memberIds = members.map((member) => member.studentId);

      // Residents carried over from an earlier year may receive an offer to move (D-120).
      const activeAllocations = await ctx.db
        .select({ studentId: allocations.studentId })
        .from(allocations)
        .where(
          and(
            inArray(allocations.studentId, memberIds),
            isNull(allocations.endDate),
            eq(allocations.academicYearId, year.id),
          ),
        );

      if (activeAllocations.length > 0) {
        throw new TRPCError({
          code: "CONFLICT",
          message: "One of the students already has an active allocation",
        });
      }

      const pendingOffers = await ctx.db
        .select({ studentId: allotmentOffers.studentId })
        .from(allotmentOffers)
        .where(
          and(
            inArray(allotmentOffers.studentId, memberIds),
            eq(allotmentOffers.status, "pending"),
            gt(allotmentOffers.expiresAt, new Date()),
          ),
        );

      if (pendingOffers.length > 0) {
        throw new TRPCError({
          code: "CONFLICT",
          message: "One of the students already has a pending offer",
        });
      }

      const preferences = await ctx.db
        .select({ hostelId: blockPreferences.hostelId })
        .from(blockPreferences)
        .where(eq(blockPreferences.applicationId, row.application.id))
        .orderBy(asc(blockPreferences.rank));

      if (preferences.length === 0) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: "The student has not ranked any hostels",
        });
      }

      const preferredHostelIds = preferences.map((preference) => preference.hostelId);

      const held = await ctx.db
        .select({ bedId: allotmentOffers.bedId })
        .from(allotmentOffers)
        .where(
          and(
            eq(allotmentOffers.status, "pending"),
            gt(allotmentOffers.expiresAt, new Date()),
          ),
        );

      const occupied = await ctx.db
        .select({ bedId: allocations.bedId })
        .from(allocations)
        .where(isNull(allocations.endDate));

      const excludedBedIds = [
        ...new Set([...held.map((row) => row.bedId), ...occupied.map((row) => row.bedId)]),
      ];

      let choice:
        | {
            hostel: typeof hostels.$inferSelect;
            room: typeof rooms.$inferSelect;
            freeBeds: Array<{ id: string; label: string }>;
          }
        | null = null;

      if (input.roomId || input.bedIds) {
        if (input.bedIds && input.bedIds.length !== members.length) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: `Select exactly ${members.length} free bed(s) for this group`,
          });
        }

        const expectedType = hostelTypeForGender(row.profile.gender);
        if (input.bedIds) {
          const picked = await ctx.db
            .select({ bed: beds, room: rooms, hostel: hostels })
            .from(beds)
            .innerJoin(rooms, eq(beds.roomId, rooms.id))
            .innerJoin(hostels, eq(rooms.hostelId, hostels.id))
            .where(inArray(beds.id, input.bedIds))
            .orderBy(asc(beds.label));

          if (picked.length !== input.bedIds.length) {
            throw new TRPCError({ code: "NOT_FOUND", message: "Selected bed not found" });
          }

          const roomIds = new Set(picked.map((p) => p.room.id));
          if (roomIds.size !== 1 || (input.roomId && !roomIds.has(input.roomId))) {
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: "All selected beds must be in the same room",
            });
          }

          if (picked[0]!.hostel.type !== expectedType) {
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: `Selected room belongs to a ${picked[0]!.hostel.type} hostel`,
            });
          }

          if (picked.some((p) => p.bed.isOccupied || excludedBedIds.includes(p.bed.id))) {
            throw new TRPCError({
              code: "CONFLICT",
              message: "One or more selected beds are already occupied or held",
            });
          }

          choice = {
            hostel: picked[0]!.hostel,
            room: picked[0]!.room,
            freeBeds: picked.map((p) => ({ id: p.bed.id, label: p.bed.label })),
          };
        } else if (input.roomId) {
          const [targetRoom] = await ctx.db
            .select({ room: rooms, hostel: hostels })
            .from(rooms)
            .innerJoin(hostels, eq(rooms.hostelId, hostels.id))
            .where(eq(rooms.id, input.roomId))
            .limit(1);

          if (!targetRoom) {
            throw new TRPCError({ code: "NOT_FOUND", message: "Selected room not found" });
          }
          if (targetRoom.hostel.type !== expectedType) {
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: `Selected room belongs to a ${targetRoom.hostel.type} hostel`,
            });
          }

          const freeBeds = await ctx.db
            .select({ id: beds.id, label: beds.label })
            .from(beds)
            .where(
              and(
                eq(beds.roomId, targetRoom.room.id),
                eq(beds.isOccupied, false),
                excludedBedIds.length > 0 ? notInArray(beds.id, excludedBedIds) : undefined,
              ),
            )
            .orderBy(asc(beds.label));

          if (freeBeds.length < members.length) {
            throw new TRPCError({
              code: "CONFLICT",
              message: `Room ${targetRoom.room.number} does not have ${members.length} free bed(s)`,
            });
          }

          choice = {
            hostel: targetRoom.hostel,
            room: targetRoom.room,
            freeBeds: freeBeds.slice(0, members.length),
          };
        }
      } else {
        const roomRows = await ctx.db
          .select({ room: rooms, hostel: hostels })
          .from(rooms)
          .innerJoin(hostels, eq(rooms.hostelId, hostels.id))
          .where(
            and(
              inArray(rooms.hostelId, preferredHostelIds),
              eq(hostels.type, hostelTypeForGender(row.profile.gender)),
              gte(rooms.capacity, members.length),
            ),
          );

        roomRows.sort(
          (a, b) =>
            preferredHostelIds.indexOf(a.room.hostelId) -
            preferredHostelIds.indexOf(b.room.hostelId),
        );

        for (const candidate of roomRows) {
          const freeBeds = await ctx.db
            .select({ id: beds.id, label: beds.label })
            .from(beds)
            .where(
              and(
                eq(beds.roomId, candidate.room.id),
                eq(beds.isOccupied, false),
                excludedBedIds.length > 0 ? notInArray(beds.id, excludedBedIds) : undefined,
              ),
            )
            .orderBy(asc(beds.label));

          if (freeBeds.length >= members.length) {
            choice = {
              hostel: candidate.hostel,
              room: candidate.room,
              freeBeds: freeBeds.slice(0, members.length),
            };
            break;
          }
        }
      }

      if (!choice) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: `No room with ${members.length} free bed(s) in the preferred hostels`,
        });
      }

      const hours = await getOfferExpiryHours(ctx.db);
      const expiresAt = new Date(Date.now() + hours * 60 * 60 * 1000);

      const offers = await ctx.db
        .insert(allotmentOffers)
        .values(
          members.map((member, index) => ({
            studentId: member.studentId,
            academicYearId: year.id,
            hostelId: choice!.hostel.id,
            roomId: choice!.room.id,
            bedId: choice!.freeBeds[index]!.id,
            expiresAt,
          })),
        )
        .returning();

      await ctx.db
        .update(applications)
        .set({ status: "offered" })
        .where(
          and(
            eq(applications.academicYearId, year.id),
            inArray(applications.studentId, memberIds),
          ),
        );

      await audit(ctx.db, ctx.session.user.id, "offer.issue", "allotment_offer", offers[0]?.id ?? null, {
        applicationId: row.application.id,
        roomId: choice.room.id,
        studentIds: memberIds,
      });

      await notify(ctx.db, await userIdsForStudents(ctx.db, memberIds), {
        category: "allotment",
        title: "You have a bed offer",
        body: `Block ${choice.hostel.code}, room ${choice.room.number}. Accept it and submit your fee proof within ${hours} hours.`,
        link: "/offers",
      });

      return {
        offers,
        hostel: { id: choice.hostel.id, code: choice.hostel.code, name: choice.hostel.name },
        room: { id: choice.room.id, number: choice.room.number },
        expiresAt,
        expiryHours: hours,
      };
    }),

  mine: protectedProcedure.query(async ({ ctx }) => {
    const profile = await requireStudentProfile(ctx.db, ctx.session.user.id);

    await expireStaleOffers(ctx.db);

    const rows = await ctx.db
      .select({ offer: allotmentOffers, hostel: hostels, room: rooms, bed: beds })
      .from(allotmentOffers)
      .innerJoin(hostels, eq(allotmentOffers.hostelId, hostels.id))
      .innerJoin(rooms, eq(allotmentOffers.roomId, rooms.id))
      .innerJoin(beds, eq(allotmentOffers.bedId, beds.id))
      .where(eq(allotmentOffers.studentId, profile.id))
      .orderBy(desc(allotmentOffers.createdAt));

    return rows.map((row) => ({
      ...row.offer,
      hostel: { id: row.hostel.id, code: row.hostel.code, name: row.hostel.name },
      room: { id: row.room.id, number: row.room.number },
      bed: { id: row.bed.id, label: row.bed.label },
    }));
  }),

  accept: protectedProcedure
    .input(z.object({ offerId: z.string().uuid() }))
    .mutation(async ({ ctx, input }) => {
      const profile = await requireStudentProfile(ctx.db, ctx.session.user.id);

      const [offer] = await ctx.db
        .select()
        .from(allotmentOffers)
        .where(eq(allotmentOffers.id, input.offerId))
        .limit(1);

      if (!offer) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Offer not found" });
      }

      if (offer.studentId !== profile.id) {
        throw new TRPCError({ code: "FORBIDDEN" });
      }

      if (offer.status !== "pending") {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: `This offer is ${offer.status}`,
        });
      }

      if (offer.expiresAt.getTime() < Date.now()) {
        await expireStaleOffers(ctx.db);
        throw new TRPCError({ code: "BAD_REQUEST", message: "This offer has expired" });
      }

      const [activeAllocation] = await ctx.db
        .select()
        .from(allocations)
        .where(
          and(eq(allocations.studentId, profile.id), isNull(allocations.endDate)),
        )
        .limit(1);

      if (activeAllocation && activeAllocation.academicYearId === offer.academicYearId) {
        throw new TRPCError({
          code: "CONFLICT",
          message: "You already have an active allocation",
        });
      }

      const allocation = await ctx.db.transaction(async (tx) => {
        // Moving from last year's bed: release it and close its history (D-120).
        if (activeAllocation) {
          await endAllocation(tx, activeAllocation, todayISO());
        }

        const [bed] = await tx.select().from(beds).where(eq(beds.id, offer.bedId)).limit(1);

        if (!bed) {
          throw new TRPCError({ code: "NOT_FOUND", message: "Bed not found" });
        }

        if (bed.isOccupied) {
          throw new TRPCError({ code: "CONFLICT", message: "Bed is no longer free" });
        }

        const [bedAllocation] = await tx
          .select({ id: allocations.id })
          .from(allocations)
          .where(and(eq(allocations.bedId, bed.id), isNull(allocations.endDate)))
          .limit(1);

        if (bedAllocation) {
          throw new TRPCError({ code: "CONFLICT", message: "Bed is already allocated" });
        }

        const startDate = todayISO();

        const [created] = await tx
          .insert(allocations)
          .values({
            studentId: profile.id,
            academicYearId: offer.academicYearId,
            hostelId: offer.hostelId,
            roomId: offer.roomId,
            bedId: offer.bedId,
            startDate,
          })
          .returning();

        await tx.update(beds).set({ isOccupied: true }).where(eq(beds.id, bed.id));

        await tx
          .update(allotmentOffers)
          .set({ status: "accepted" })
          .where(eq(allotmentOffers.id, offer.id));

        await tx
          .update(applications)
          .set({ status: "allotted" })
          .where(
            and(
              eq(applications.studentId, profile.id),
              eq(applications.academicYearId, offer.academicYearId),
            ),
          );

        await tx
          .update(studentProfiles)
          .set({ status: "resident" })
          .where(eq(studentProfiles.id, profile.id));

        await tx.insert(roomHistory).values({
          studentId: profile.id,
          hostelId: offer.hostelId,
          roomId: offer.roomId,
          fromDate: startDate,
          reason: activeAllocation ? "moved" : "allocation",
        });

        // The fee proof is due inside this offer's window (D-138), so the
        // student gets their fee assignment the moment the bed is allotted.
        const fee = await ensureFeeAssignment(tx, {
          studentId: profile.id,
          hostelId: offer.hostelId,
          academicYearId: offer.academicYearId,
          categoryId: profile.reservationCategoryId,
        });

        return { ...created, feeAssignment: fee };
      });

      await audit(ctx.db, ctx.session.user.id, "offer.accept", "allotment_offer", offer.id, {
        feeAssignment: allocation.feeAssignment,
      });

      await notify(ctx.db, [ctx.session.user.id], {
        category: "allotment",
        title: "Bed allotted: submit your fee proof",
        body: `Pay the hostel fee and submit the proof before your offer deadline (${offer.expiresAt.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })}).`,
        link: "/fees",
      });

      return { ...allocation, feeDueBy: offer.expiresAt };
    }),

  decline: protectedProcedure
    .input(z.object({ offerId: z.string().uuid() }))
    .mutation(async ({ ctx, input }) => {
      const profile = await requireStudentProfile(ctx.db, ctx.session.user.id);

      const [offer] = await ctx.db
        .select()
        .from(allotmentOffers)
        .where(eq(allotmentOffers.id, input.offerId))
        .limit(1);

      if (!offer) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Offer not found" });
      }

      if (offer.studentId !== profile.id) {
        throw new TRPCError({ code: "FORBIDDEN" });
      }

      if (offer.status !== "pending") {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Offer is not pending" });
      }

      await ctx.db
        .update(allotmentOffers)
        .set({ status: "declined" })
        .where(eq(allotmentOffers.id, offer.id));

      await ctx.db
        .update(applications)
        .set({ status: "ranklisted" })
        .where(
          and(
            eq(applications.studentId, profile.id),
            eq(applications.academicYearId, offer.academicYearId),
          ),
        );

      await audit(ctx.db, ctx.session.user.id, "offer.decline", "allotment_offer", offer.id);

      return { ok: true };
    }),

  listAll: roleProcedure(...STAFF_ROLES).query(async ({ ctx }) => {
    await expireStaleOffers(ctx.db);

    const year = await getActiveYear(ctx.db);

    const rows = await ctx.db
      .select({
        offer: allotmentOffers,
        name: user.name,
        rollNumber: studentProfiles.rollNumber,
        hostel: hostels,
        room: rooms,
        bed: beds,
      })
      .from(allotmentOffers)
      .innerJoin(studentProfiles, eq(allotmentOffers.studentId, studentProfiles.id))
      .innerJoin(user, eq(studentProfiles.userId, user.id))
      .innerJoin(hostels, eq(allotmentOffers.hostelId, hostels.id))
      .innerJoin(rooms, eq(allotmentOffers.roomId, rooms.id))
      .innerJoin(beds, eq(allotmentOffers.bedId, beds.id))
      .where(
        and(
          eq(allotmentOffers.academicYearId, year.id),
          eq(allotmentOffers.status, "pending"),
        ),
      )
      .orderBy(asc(allotmentOffers.expiresAt));

    return rows.map((row) => ({
      ...row.offer,
      name: row.name,
      rollNumber: row.rollNumber,
      hostel: { id: row.hostel.id, code: row.hostel.code, name: row.hostel.name },
      room: { id: row.room.id, number: row.room.number },
      bed: { id: row.bed.id, label: row.bed.label },
    }));
  }),

  queue: roleProcedure(...STAFF_ROLES).query(async ({ ctx }) => {
    await expireStaleOffers(ctx.db);

    const year = await getActiveYear(ctx.db);

    const [entries, pending, active, quotaConfig, freeBedCounts, groupCounts] = await Promise.all([
      ctx.db
        .select({
          entry: ranklistEntries,
          application: applications,
          profile: studentProfiles,
          name: user.name,
          categoryCode: reservationCategories.code,
          categoryName: reservationCategories.name,
        })
        .from(ranklistEntries)
        .innerJoin(applications, eq(ranklistEntries.applicationId, applications.id))
        .innerJoin(studentProfiles, eq(applications.studentId, studentProfiles.id))
        .innerJoin(user, eq(studentProfiles.userId, user.id))
        .leftJoin(
          reservationCategories,
          eq(studentProfiles.reservationCategoryId, reservationCategories.id),
        )
        .where(
          and(
            eq(ranklistEntries.academicYearId, year.id),
            eq(ranklistEntries.published, true),
          ),
        )
        .orderBy(asc(ranklistEntries.rank)),
      ctx.db
        .select({ studentId: allotmentOffers.studentId })
        .from(allotmentOffers)
        .where(
          and(
            eq(allotmentOffers.academicYearId, year.id),
            eq(allotmentOffers.status, "pending"),
          ),
        ),
      ctx.db
        .select({ studentId: allocations.studentId })
        .from(allocations)
        .where(and(eq(allocations.academicYearId, year.id), isNull(allocations.endDate))),
      getQuotaConfig(ctx.db),
      ctx.db
        .select({ type: hostels.type, total: count() })
        .from(beds)
        .innerJoin(rooms, eq(beds.roomId, rooms.id))
        .innerJoin(hostels, eq(rooms.hostelId, hostels.id))
        .where(eq(beds.isOccupied, false))
        .groupBy(hostels.type),
      ctx.db
        .select({
          leaderStudentId: allotmentGroups.leaderStudentId,
          members: count(),
        })
        .from(allotmentGroups)
        .innerJoin(groupMembers, eq(groupMembers.groupId, allotmentGroups.id))
        .where(eq(allotmentGroups.academicYearId, year.id))
        .groupBy(allotmentGroups.id, allotmentGroups.leaderStudentId),
    ]);

    const blocked = new Set([
      ...pending.map((row) => row.studentId),
      ...active.map((row) => row.studentId),
    ]);

    const freeGirls = Math.max(0, (freeBedCounts.find((r) => r.type === "girls")?.total ?? 0) - pending.length);
    const freeBoys = Math.max(0, (freeBedCounts.find((r) => r.type === "boys")?.total ?? 0) - pending.length);
    const groupSizeMap = new Map(groupCounts.map((g) => [g.leaderStudentId, g.members]));

    const waiting = entries
      .filter((row) => !blocked.has(row.profile.id))
      .map((row) => ({
        applicationId: row.application.id,
        rank: row.entry.rank,
        score: row.entry.score,
        prioritySource: prioritySourceLabel(row.profile),
        name: row.name,
        rollNumber: row.profile.rollNumber,
        branch: row.profile.branch,
        studyYear: row.profile.studyYear,
        gender: row.profile.gender,
        isDsy: row.profile.isDsy,
        applicationStatus: row.application.status,
        categoryCode: row.categoryCode ?? "OPEN",
        categoryName: row.categoryName ?? "Open",
        groupSize: groupSizeMap.get(row.profile.id) ?? 1,
      }));

    const buckets = assignQuotaBuckets(
      waiting,
      { female: freeGirls, male: freeBoys },
      quotaConfig,
    );

    return waiting.map((row) => {
      const assignment = buckets.get(row.applicationId);
      return {
        ...row,
        quotaBucket: assignment?.quotaBucket ?? row.categoryCode,
        quotaPool: assignment?.quotaPool ?? (row.gender === "female" ? "Ladies" : "General"),
      };
    });
  }),

  expireStale: roleProcedure(...STAFF_ROLES).mutation(async ({ ctx }) => {
    const count = await expireStaleOffers(ctx.db);

    if (count > 0) {
      await audit(ctx.db, ctx.session.user.id, "offer.expire", "allotment_offer", null, {
        count,
      });
    }

    return { count };
  }),
});
