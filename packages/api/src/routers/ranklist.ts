import { TRPCError } from "@trpc/server";
import { and, asc, count, eq, gt, inArray } from "drizzle-orm";
import { z } from "zod";
import type { Database } from "@hostel/db";
import {
  allotmentGroups,
  allotmentOffers,
  applications,
  beds,
  groupMembers,
  hostels,
  ranklistEntries,
  reservationCategories,
  rooms,
  settings,
  studentProfiles,
  user,
} from "@hostel/db/schema";
import { protectedProcedure, roleProcedure, router } from "../trpc";
import { audit, getActiveYear, priorityScore } from "../lib/helpers";
import {
  assignQuotaBuckets,
  getQuotaConfig,
  prioritySourceLabel,
  QUOTA_CATEGORIES,
  QUOTA_SETTING_KEY,
} from "../lib/quotas";
import { evaluateRetention } from "../lib/reallotment";
import { notify, userIdsForStudents } from "../lib/notify";

async function freeBedCountsByGender(db: Database) {
  const [freeRows, heldRows] = await Promise.all([
    db
      .select({ type: hostels.type, total: count() })
      .from(beds)
      .innerJoin(rooms, eq(beds.roomId, rooms.id))
      .innerJoin(hostels, eq(rooms.hostelId, hostels.id))
      .where(eq(beds.isOccupied, false))
      .groupBy(hostels.type),
    db
      .select({ type: hostels.type, total: count() })
      .from(allotmentOffers)
      .innerJoin(hostels, eq(allotmentOffers.hostelId, hostels.id))
      .where(
        and(
          eq(allotmentOffers.status, "pending"),
          gt(allotmentOffers.expiresAt, new Date()),
        ),
      )
      .groupBy(hostels.type),
  ]);

  const freeMap = new Map(freeRows.map((r) => [r.type, r.total]));
  const heldMap = new Map(heldRows.map((r) => [r.type, r.total]));
  return {
    female: Math.max(0, (freeMap.get("girls") ?? 0) - (heldMap.get("girls") ?? 0)),
    male: Math.max(0, (freeMap.get("boys") ?? 0) - (heldMap.get("boys") ?? 0)),
  };
}

export const ranklistRouter = router({
  generate: roleProcedure("allocator", "administrator").mutation(async ({ ctx }) => {
    const year = await getActiveYear(ctx.db);

    // Carry-forward requests are decided before ranking (D-118). Retained members
    // become allotted; members of still-undecided requests stay out of the list.
    const retention = await evaluateRetention(ctx.db, year.id, ctx.session.user.id);
    const pendingRetention = await ctx.db
      .select({ studentId: groupMembers.studentId })
      .from(groupMembers)
      .innerJoin(allotmentGroups, eq(groupMembers.groupId, allotmentGroups.id))
      .where(
        and(
          eq(allotmentGroups.academicYearId, year.id),
          eq(allotmentGroups.status, "retention_requested"),
        ),
      );
    const pendingIds = new Set(pendingRetention.map((row) => row.studentId));

    const allRows = await ctx.db
      .select({ application: applications, profile: studentProfiles, name: user.name })
      .from(applications)
      .innerJoin(studentProfiles, eq(applications.studentId, studentProfiles.id))
      .innerJoin(user, eq(studentProfiles.userId, user.id))
      .where(
        and(
          eq(applications.academicYearId, year.id),
          inArray(applications.status, ["verified", "ranklisted"]),
        ),
      );

    const rows = allRows.filter((row) => !pendingIds.has(row.profile.id));

    if (rows.length === 0) {
      throw new TRPCError({
        code: "PRECONDITION_FAILED",
        message: "Verify applications before generating the ranklist",
      });
    }

    const scored = rows.map((row) => ({ ...row, score: priorityScore(row.profile) }));
    const missing = scored.filter((row) => row.score === null);

    if (missing.length > 0) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: `Missing scores for: ${missing.map((row) => row.profile.rollNumber ?? row.name).join(", ")}`,
      });
    }

    scored.sort((a, b) => {
      const diff = (b.score ?? 0) - (a.score ?? 0);
      if (diff !== 0) return diff;
      // Equal scores: by roll number, with FY students who have none yet last.
      const aRoll = a.profile.rollNumber;
      const bRoll = b.profile.rollNumber;
      if (aRoll && bRoll) return aRoll.localeCompare(bRoll);
      if (aRoll) return -1;
      if (bRoll) return 1;
      return a.name.localeCompare(b.name);
    });

    await ctx.db.delete(ranklistEntries).where(eq(ranklistEntries.academicYearId, year.id));

    await ctx.db.insert(ranklistEntries).values(
      scored.map((row, index) => ({
        applicationId: row.application.id,
        academicYearId: year.id,
        rank: index + 1,
        score: (row.score ?? 0).toFixed(2),
        published: false,
      })),
    );

    await ctx.db
      .update(applications)
      .set({ status: "ranklisted" })
      .where(
        inArray(
          applications.id,
          rows.map((row) => row.application.id),
        ),
      );

    await audit(ctx.db, ctx.session.user.id, "ranklist.generate", "ranklist_entry", year.id, {
      count: scored.length,
      retention,
    });

    return { count: scored.length, retention };
  }),

  publish: roleProcedure("allocator", "administrator").mutation(async ({ ctx }) => {
    const year = await getActiveYear(ctx.db);

    const updated = await ctx.db
      .update(ranklistEntries)
      .set({ published: true })
      .where(eq(ranklistEntries.academicYearId, year.id))
      .returning({ id: ranklistEntries.id });

    if (updated.length === 0) {
      throw new TRPCError({
        code: "PRECONDITION_FAILED",
        message: "Generate the ranklist before publishing",
      });
    }

    await audit(ctx.db, ctx.session.user.id, "ranklist.publish", "ranklist_entry", year.id, {
      count: updated.length,
    });

    const ranked = await ctx.db
      .select({ studentId: applications.studentId })
      .from(ranklistEntries)
      .innerJoin(applications, eq(ranklistEntries.applicationId, applications.id))
      .where(eq(ranklistEntries.academicYearId, year.id));
    await notify(
      ctx.db,
      await userIdsForStudents(
        ctx.db,
        ranked.map((row) => row.studentId),
      ),
      {
        category: "allotment",
        title: `Ranklist published for ${year.label}`,
        body: "Check your rank and wait for a bed offer.",
        link: "/apply",
      },
    );

    return { count: updated.length };
  }),

  status: protectedProcedure.query(async ({ ctx }) => {
    const year = await getActiveYear(ctx.db);

    const [entries] = await ctx.db
      .select({ total: count() })
      .from(ranklistEntries)
      .where(eq(ranklistEntries.academicYearId, year.id));

    const [published] = await ctx.db
      .select({ total: count() })
      .from(ranklistEntries)
      .where(
        and(
          eq(ranklistEntries.academicYearId, year.id),
          eq(ranklistEntries.published, true),
        ),
      );

    const [verified] = await ctx.db
      .select({ total: count() })
      .from(applications)
      .where(
        and(
          eq(applications.academicYearId, year.id),
          inArray(applications.status, ["verified", "ranklisted"]),
        ),
      );

    return {
      year: { id: year.id, label: year.label },
      generated: entries?.total ?? 0,
      published: published?.total ?? 0,
      verified: verified?.total ?? 0,
    };
  }),

  getQuotas: roleProcedure("allocator", "administrator", "rector", "warden").query(
    async ({ ctx }) => {
      const [config, categories] = await Promise.all([
        getQuotaConfig(ctx.db),
        ctx.db
          .select({
            id: reservationCategories.id,
            code: reservationCategories.code,
            name: reservationCategories.name,
          })
          .from(reservationCategories)
          .where(inArray(reservationCategories.code, [...QUOTA_CATEGORIES]))
          .orderBy(asc(reservationCategories.name)),
      ]);
      const order = new Map(QUOTA_CATEGORIES.map((c, i) => [c, i]));
      categories.sort((a, b) => (order.get(a.code as (typeof QUOTA_CATEGORIES)[number]) ?? 99) - (order.get(b.code as (typeof QUOTA_CATEGORIES)[number]) ?? 99));
      return {
        ...config,
        categories: categories.map((cat) => ({
          ...cat,
          hasLadiesSplit: cat.code !== "ORPHAN",
        })),
      };
    },
  ),

  setQuotas: roleProcedure("allocator", "administrator")
    .input(
      z.object({
        enabled: z.boolean(),
        percentages: z.record(z.string(), z.coerce.number().min(0).max(100)),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const total = Object.values(input.percentages).reduce((sum, v) => sum + v, 0);
      if (total > 100) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: `Quota percentages add up to ${total}% (must be 100% or less)`,
        });
      }

      const value = { enabled: input.enabled, percentages: input.percentages };
      await ctx.db
        .insert(settings)
        .values({ key: QUOTA_SETTING_KEY, value })
        .onConflictDoUpdate({
          target: settings.key,
          set: { value, updatedAt: new Date() },
        });

      await audit(ctx.db, ctx.session.user.id, "allotment.quotas.update", "setting", QUOTA_SETTING_KEY, value);
      return value;
    }),

  list: roleProcedure().query(async ({ ctx }) => {
    const year = await getActiveYear(ctx.db);

    const [rows, quotaConfig, freeBeds] = await Promise.all([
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
        .where(eq(ranklistEntries.academicYearId, year.id))
        .orderBy(asc(ranklistEntries.rank)),
      getQuotaConfig(ctx.db),
      freeBedCountsByGender(ctx.db),
    ]);

    const canPreview = ctx.roles.some((role) =>
      ["allocator", "administrator", "rector"].includes(role),
    );

    if (rows.length === 0) {
      return [];
    }

    if (!rows.some((row) => row.entry.published) && !canPreview) {
      throw new TRPCError({
        code: "FORBIDDEN",
        message: "The ranklist has not been published yet",
      });
    }

    const mapped = rows.map((row) => ({
      applicationId: row.application.id,
      rank: row.entry.rank,
      score: row.entry.score,
      prioritySource: prioritySourceLabel(row.profile),
      published: row.entry.published,
      name: row.name,
      rollNumber: row.profile.rollNumber,
      branch: row.profile.branch,
      studyYear: row.profile.studyYear,
      isDsy: row.profile.isDsy,
      gender: row.profile.gender,
      status: row.application.status,
      categoryCode: row.categoryCode ?? "OPEN",
      categoryName: row.categoryName ?? "Open",
    }));

    const buckets = assignQuotaBuckets(mapped, freeBeds, quotaConfig);

    return mapped.map((row) => {
      const assignment = buckets.get(row.applicationId);
      return {
        ...row,
        quotaBucket: assignment?.quotaBucket ?? row.categoryCode,
        quotaPool: assignment?.quotaPool ?? (row.gender === "female" ? "Ladies" : "General"),
      };
    });
  }),
});
