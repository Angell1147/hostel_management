import { TRPCError } from "@trpc/server";
import { and, asc, count, eq, inArray } from "drizzle-orm";
import {
  allotmentGroups,
  applications,
  groupMembers,
  ranklistEntries,
  studentProfiles,
  user,
} from "@hostel/db/schema";
import { protectedProcedure, roleProcedure, router } from "../trpc";
import { audit, getActiveYear, priorityScore } from "../lib/helpers";
import { evaluateRetention } from "../lib/reallotment";
import { notify, userIdsForStudents } from "../lib/notify";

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
        message: `Missing scores for: ${missing.map((row) => row.profile.rollNumber).join(", ")}`,
      });
    }

    scored.sort((a, b) => {
      const diff = (b.score ?? 0) - (a.score ?? 0);
      return diff !== 0 ? diff : a.profile.rollNumber.localeCompare(b.profile.rollNumber);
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

  list: roleProcedure().query(async ({ ctx }) => {
    const year = await getActiveYear(ctx.db);

    const rows = await ctx.db
      .select({
        entry: ranklistEntries,
        application: applications,
        profile: studentProfiles,
        name: user.name,
      })
      .from(ranklistEntries)
      .innerJoin(applications, eq(ranklistEntries.applicationId, applications.id))
      .innerJoin(studentProfiles, eq(applications.studentId, studentProfiles.id))
      .innerJoin(user, eq(studentProfiles.userId, user.id))
      .where(eq(ranklistEntries.academicYearId, year.id))
      .orderBy(asc(ranklistEntries.rank));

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

    return rows.map((row) => ({
      applicationId: row.application.id,
      rank: row.entry.rank,
      score: row.entry.score,
      published: row.entry.published,
      name: row.name,
      rollNumber: row.profile.rollNumber,
      branch: row.profile.branch,
      studyYear: row.profile.studyYear,
      isDsy: row.profile.isDsy,
      gender: row.profile.gender,
      status: row.application.status,
    }));
  }),
});
