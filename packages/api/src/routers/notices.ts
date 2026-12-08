import { TRPCError } from "@trpc/server";
import {
  and,
  count,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  lte,
  or,
  type SQL,
} from "drizzle-orm";
import { z } from "zod";
import type { Database } from "@hostel/db";
import {
  allocations,
  noticeAttachments,
  noticeReads,
  notices,
  notifications,
  studentProfiles,
  subscriptions,
  user,
} from "@hostel/db/schema";
import { protectedProcedure, roleProcedure, router } from "../trpc";
import { audit } from "../lib/helpers";
import { noticeLink, notifyNotice } from "../lib/notify";
import { roleList } from "../lib/security";
import { istMonthOf } from "../lib/mess";

const scopeSchema = z.enum(["college", "hostel", "mess"]);
const categorySchema = z.enum(["general", "urgent", "mess", "fees", "curfew"]);
const attachmentSchema = z.object({
  fileUrl: z.string().url(),
  fileName: z.string().trim().min(1).max(200),
  mimeType: z.string().trim().min(1).max(100),
  sizeBytes: z.number().int().positive().max(5 * 1024 * 1024),
});

const noticeInput = z.object({
  scope: scopeSchema,
  hostelId: z.string().uuid().optional(),
  messId: z.string().uuid().optional(),
  category: categorySchema.default("general"),
  title: z.string().trim().min(3).max(160),
  body: z.string().trim().min(3).max(10000),
  pinned: z.boolean().default(false),
  publishAt: z.coerce.date().nullable().optional(),
  expiresAt: z.coerce.date().nullable().optional(),
  attachments: z.array(attachmentSchema).max(3).default([]),
});

const MANAGEMENT_ROLES = ["administrator", "rector", "warden", "mess_manager"] as const;
const NO_MATCH_ID = "00000000-0000-0000-0000-000000000000";
type DbExecutor = Parameters<Parameters<Database["transaction"]>[0]>[0];

function validateTarget(input: {
  scope: "college" | "hostel" | "mess";
  hostelId?: string | null;
  messId?: string | null;
}) {
  if (input.scope === "college" && (input.hostelId || input.messId)) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "College notices do not take a hostel or mess",
    });
  }
  if (input.scope === "hostel" && !input.hostelId) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Hostel notice needs a hostel" });
  }
  if (input.scope === "mess" && !input.messId) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Mess notice needs a mess" });
  }
}

function validateDates(publishAt?: Date | null, expiresAt?: Date | null) {
  if (publishAt && expiresAt && expiresAt <= publishAt) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Expiry must be after the publish time",
    });
  }
}

async function canAuthor(
  db: Database,
  userId: string,
  scope: "college" | "hostel" | "mess",
  hostelId?: string | null,
  messId?: string | null,
) {
  const roles = await roleList(db, userId);
  if (roles.some((row) => row.role === "administrator")) return;

  if (scope === "college") {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Only the Administrator can post college notices",
    });
  }
  if (scope === "hostel") {
    const allowed = roles.some(
      (row) =>
        (row.role === "warden" || row.role === "rector") &&
        row.hostelId === hostelId,
    );
    if (!allowed) {
      throw new TRPCError({ code: "FORBIDDEN", message: "Not your hostel" });
    }
    return;
  }

  const allowed = roles.some(
    (row) => row.role === "mess_manager" && row.messId === messId,
  );
  if (!allowed) {
    throw new TRPCError({ code: "FORBIDDEN", message: "Not your mess" });
  }
}

async function managementCondition(db: Database, userId: string) {
  const roles = await roleList(db, userId);
  if (roles.some((row) => row.role === "administrator")) return undefined;

  const hostelIds = [
    ...new Set(
      roles
        .filter((row) => row.role === "warden" || row.role === "rector")
        .map((row) => row.hostelId)
        .filter((id): id is string => Boolean(id)),
    ),
  ];
  const messIds = [
    ...new Set(
      roles
        .filter((row) => row.role === "mess_manager")
        .map((row) => row.messId)
        .filter((id): id is string => Boolean(id)),
    ),
  ];

  const conditions: SQL[] = [];
  if (hostelIds.length > 0) {
    conditions.push(and(eq(notices.scope, "hostel"), inArray(notices.hostelId, hostelIds))!);
  }
  if (messIds.length > 0) {
    conditions.push(and(eq(notices.scope, "mess"), inArray(notices.messId, messIds))!);
  }
  if (conditions.length === 0) return eq(notices.id, NO_MATCH_ID);
  return or(...conditions)!;
}

async function audienceCondition(db: Database, userId: string) {
  const roles = await roleList(db, userId);
  if (roles.some((row) => row.role === "administrator")) return undefined;

  const conditions: SQL[] = [eq(notices.scope, "college")];
  const hostelIds = new Set(
    roles
      .filter((row) => row.role === "warden" || row.role === "rector")
      .map((row) => row.hostelId)
      .filter((id): id is string => Boolean(id)),
  );
  const messIds = new Set(
    roles
      .filter((row) => row.role === "mess_manager" || row.role === "mess_staff")
      .map((row) => row.messId)
      .filter((id): id is string => Boolean(id)),
  );

  const [allocation] = await db
    .select({ hostelId: allocations.hostelId })
    .from(allocations)
    .innerJoin(studentProfiles, eq(allocations.studentId, studentProfiles.id))
    .where(and(eq(studentProfiles.userId, userId), isNull(allocations.endDate)))
    .limit(1);
  if (allocation) hostelIds.add(allocation.hostelId);

  const month = istMonthOf();
  const subscriptionRows = await db
    .select({ messId: subscriptions.messId })
    .from(subscriptions)
    .where(and(eq(subscriptions.userId, userId), eq(subscriptions.month, month)));
  for (const row of subscriptionRows) messIds.add(row.messId);

  if (hostelIds.size > 0) {
    conditions.push(
      and(eq(notices.scope, "hostel"), inArray(notices.hostelId, [...hostelIds]))!,
    );
  }
  if (messIds.size > 0) {
    conditions.push(and(eq(notices.scope, "mess"), inArray(notices.messId, [...messIds]))!);
  }

  return or(...conditions)!;
}

async function attachmentsFor(db: Database, noticeIds: string[]) {
  if (noticeIds.length === 0) return [];
  return db
    .select()
    .from(noticeAttachments)
    .where(inArray(noticeAttachments.noticeId, noticeIds))
    .orderBy(desc(noticeAttachments.id));
}

async function replaceAttachments(
  db: DbExecutor,
  noticeId: string,
  attachments: Array<z.infer<typeof attachmentSchema>>,
) {
  await db.delete(noticeAttachments).where(eq(noticeAttachments.noticeId, noticeId));
  if (attachments.length > 0) {
    await db.insert(noticeAttachments).values(
      attachments.map((attachment) => ({
        noticeId,
        fileUrl: attachment.fileUrl,
        fileName: attachment.fileName,
        mimeType: attachment.mimeType,
        sizeBytes: attachment.sizeBytes,
      })),
    );
  }
}

async function noticeForManagement(db: Database, userId: string, noticeId: string) {
  const condition = await managementCondition(db, userId);
  const [notice] = await db
    .select()
    .from(notices)
    .where(condition ? and(eq(notices.id, noticeId), condition) : eq(notices.id, noticeId))
    .limit(1);
  if (!notice) throw new TRPCError({ code: "NOT_FOUND" });
  return notice;
}

export const noticesRouter = router({
  list: protectedProcedure.query(async ({ ctx }) => {
    const audience = await audienceCondition(ctx.db, ctx.session.user.id);
    const now = new Date();
    const conditions: SQL[] = [
      isNull(notices.archivedAt),
      or(isNull(notices.publishAt), lte(notices.publishAt, now))!,
      or(isNull(notices.expiresAt), gte(notices.expiresAt, now))!,
    ];
    if (audience) conditions.push(audience);

    const rows = await ctx.db
      .select({
        id: notices.id,
        scope: notices.scope,
        hostelId: notices.hostelId,
        messId: notices.messId,
        category: notices.category,
        title: notices.title,
        body: notices.body,
        pinned: notices.pinned,
        publishAt: notices.publishAt,
        expiresAt: notices.expiresAt,
        editedAt: notices.editedAt,
        createdAt: notices.createdAt,
        authorName: user.name,
      })
      .from(notices)
      .leftJoin(user, eq(notices.authorId, user.id))
      .where(and(...conditions))
      .orderBy(desc(notices.pinned), desc(notices.publishAt), desc(notices.createdAt))
      .limit(100);

    const ids = rows.map((row) => row.id);
    const [attachments, reads] = await Promise.all([
      attachmentsFor(ctx.db, ids),
      ids.length
        ? ctx.db
            .select({ noticeId: noticeReads.noticeId, readAt: noticeReads.readAt })
            .from(noticeReads)
            .where(
              and(
                eq(noticeReads.userId, ctx.session.user.id),
                inArray(noticeReads.noticeId, ids),
              ),
            )
        : [],
    ]);
    const readMap = new Map(reads.map((row) => [row.noticeId, row.readAt]));

    return rows.map((row) => ({
      ...row,
      readAt: readMap.get(row.id) ?? null,
      attachments: attachments.filter((attachment) => attachment.noticeId === row.id),
    }));
  }),

  unreadCount: protectedProcedure.query(async ({ ctx }) => {
    const audience = await audienceCondition(ctx.db, ctx.session.user.id);
    const now = new Date();
    const conditions: SQL[] = [
      isNull(notices.archivedAt),
      or(isNull(notices.publishAt), lte(notices.publishAt, now))!,
      or(isNull(notices.expiresAt), gte(notices.expiresAt, now))!,
    ];
    if (audience) conditions.push(audience);
    const rows = await ctx.db
      .select({ id: notices.id })
      .from(notices)
      .where(and(...conditions));
    if (rows.length === 0) return 0;
    const readRows = await ctx.db
      .select({ noticeId: noticeReads.noticeId })
      .from(noticeReads)
      .where(
        and(
          eq(noticeReads.userId, ctx.session.user.id),
          inArray(noticeReads.noticeId, rows.map((row) => row.id)),
        ),
      );
    return rows.length - readRows.length;
  }),

  markRead: protectedProcedure
    .input(z.object({ noticeId: z.string().uuid() }))
    .mutation(async ({ ctx, input }) => {
      const audience = await audienceCondition(ctx.db, ctx.session.user.id);
      const [notice] = await ctx.db
        .select({ id: notices.id, title: notices.title })
        .from(notices)
        .where(
          audience
            ? and(eq(notices.id, input.noticeId), audience)
            : eq(notices.id, input.noticeId),
        )
        .limit(1);
      if (!notice) throw new TRPCError({ code: "NOT_FOUND" });

      await ctx.db
        .insert(noticeReads)
        .values({ noticeId: notice.id, userId: ctx.session.user.id })
        .onConflictDoNothing();
      // Clear the bell for this notice too, so the two read states agree.
      // Notifications sent before links carried the notice id are matched by title.
      await ctx.db
        .update(notifications)
        .set({ readAt: new Date() })
        .where(
          and(
            eq(notifications.userId, ctx.session.user.id),
            eq(notifications.category, "notice"),
            isNull(notifications.readAt),
            or(
              eq(notifications.link, noticeLink(notice.id)),
              and(
                eq(notifications.link, "/notices"),
                inArray(notifications.title, [
                  `New notice: ${notice.title}`,
                  `Notice updated: ${notice.title}`,
                ]),
              ),
            ),
          ),
        );
      return { ok: true };
    }),

  markAllRead: protectedProcedure.mutation(async ({ ctx }) => {
    const audience = await audienceCondition(ctx.db, ctx.session.user.id);
    const now = new Date();
    const conditions: SQL[] = [
      isNull(notices.archivedAt),
      or(isNull(notices.publishAt), lte(notices.publishAt, now))!,
      or(isNull(notices.expiresAt), gte(notices.expiresAt, now))!,
    ];
    if (audience) conditions.push(audience);
    const rows = await ctx.db
      .select({ id: notices.id })
      .from(notices)
      .where(and(...conditions));
    if (rows.length > 0) {
      await ctx.db
        .insert(noticeReads)
        .values(rows.map((row) => ({ noticeId: row.id, userId: ctx.session.user.id })))
        .onConflictDoNothing();
    }
    await ctx.db
      .update(notifications)
      .set({ readAt: now })
      .where(
        and(
          eq(notifications.userId, ctx.session.user.id),
          eq(notifications.category, "notice"),
          isNull(notifications.readAt),
        ),
      );
    return { marked: rows.length };
  }),

  manageList: roleProcedure(...MANAGEMENT_ROLES)
    .input(
      z.object({
        scope: scopeSchema.optional(),
        category: categorySchema.optional(),
        archived: z.boolean().default(false),
      }),
    )
    .query(async ({ ctx, input }) => {
      const scoped = await managementCondition(ctx.db, ctx.session.user.id);
      const conditions: SQL[] = [
        input.archived ? isNotNull(notices.archivedAt) : isNull(notices.archivedAt),
      ];
      if (scoped) conditions.push(scoped);
      if (input.scope) conditions.push(eq(notices.scope, input.scope));
      if (input.category) conditions.push(eq(notices.category, input.category));

      const rows = await ctx.db
        .select({
          id: notices.id,
          scope: notices.scope,
          hostelId: notices.hostelId,
          messId: notices.messId,
          category: notices.category,
          title: notices.title,
          body: notices.body,
          pinned: notices.pinned,
          publishAt: notices.publishAt,
          expiresAt: notices.expiresAt,
          editedAt: notices.editedAt,
          archivedAt: notices.archivedAt,
          createdAt: notices.createdAt,
          authorName: user.name,
        })
        .from(notices)
        .leftJoin(user, eq(notices.authorId, user.id))
        .where(and(...conditions))
        .orderBy(desc(notices.pinned), desc(notices.createdAt))
        .limit(200);

      const ids = rows.map((row) => row.id);
      const [attachments, readCounts] = await Promise.all([
        attachmentsFor(ctx.db, ids),
        ids.length
          ? ctx.db
              .select({ noticeId: noticeReads.noticeId, reads: count() })
              .from(noticeReads)
              .where(inArray(noticeReads.noticeId, ids))
              .groupBy(noticeReads.noticeId)
          : [],
      ]);
      const readMap = new Map(readCounts.map((row) => [row.noticeId, Number(row.reads)]));

      return rows.map((row) => ({
        ...row,
        readCount: readMap.get(row.id) ?? 0,
        attachments: attachments.filter((attachment) => attachment.noticeId === row.id),
      }));
    }),

  create: roleProcedure(...MANAGEMENT_ROLES)
    .input(noticeInput)
    .mutation(async ({ ctx, input }) => {
      validateTarget(input);
      validateDates(input.publishAt, input.expiresAt);
      await canAuthor(ctx.db, ctx.session.user.id, input.scope, input.hostelId, input.messId);

      const notice = await ctx.db.transaction(async (tx) => {
        const [row] = await tx
          .insert(notices)
          .values({
            scope: input.scope,
            hostelId: input.scope === "hostel" ? input.hostelId : null,
            messId: input.scope === "mess" ? input.messId : null,
            category: input.category,
            title: input.title,
            body: input.body,
            pinned: input.pinned,
            publishAt: input.publishAt ?? new Date(),
            expiresAt: input.expiresAt ?? null,
            authorId: ctx.session.user.id,
          })
          .returning();
        await replaceAttachments(tx, row!.id, input.attachments);
        return row!;
      });

      // Live notices are announced now; scheduled ones when they go live (D-125/D-128).
      if (!notice.publishAt || notice.publishAt <= new Date()) {
        await notifyNotice(ctx.db, notice, "new");
      }
      await audit(ctx.db, ctx.session.user.id, "notice.create", "notice", notice.id, {
        scope: notice.scope,
      });
      return notice;
    }),

  update: roleProcedure(...MANAGEMENT_ROLES)
    .input(noticeInput.partial().extend({ noticeId: z.string().uuid() }))
    .mutation(async ({ ctx, input }) => {
      const existing = await noticeForManagement(ctx.db, ctx.session.user.id, input.noticeId);
      const scope = input.scope ?? existing.scope;
      const hostelId =
        scope === "hostel"
          ? input.hostelId ?? (existing.scope === "hostel" ? existing.hostelId : undefined)
          : undefined;
      const messId =
        scope === "mess"
          ? input.messId ?? (existing.scope === "mess" ? existing.messId : undefined)
          : undefined;
      validateTarget({ scope, hostelId, messId });
      await canAuthor(ctx.db, ctx.session.user.id, scope, hostelId, messId);

      const publishAt =
        input.publishAt === undefined ? existing.publishAt : input.publishAt;
      const expiresAt = input.expiresAt === undefined ? existing.expiresAt : input.expiresAt;
      validateDates(publishAt, expiresAt);

      const notice = await ctx.db.transaction(async (tx) => {
        const [row] = await tx
          .update(notices)
          .set({
            scope,
            hostelId: scope === "hostel" ? hostelId : null,
            messId: scope === "mess" ? messId : null,
            category: input.category ?? existing.category,
            title: input.title ?? existing.title,
            body: input.body ?? existing.body,
            pinned: input.pinned ?? existing.pinned,
            publishAt,
            expiresAt,
            editedAt: new Date(),
          })
          .where(eq(notices.id, existing.id))
          .returning();
        if (input.attachments) {
          await replaceAttachments(tx, existing.id, input.attachments);
        }
        if (publishAt && publishAt <= new Date() && !existing.archivedAt) {
          await tx.delete(noticeReads).where(eq(noticeReads.noticeId, existing.id));
        }
        return row!;
      });

      // Edits to an already-announced live notice re-notify readers (D-74).
      if (
        existing.notifiedAt &&
        !existing.archivedAt &&
        (!notice.publishAt || notice.publishAt <= new Date())
      ) {
        await notifyNotice(ctx.db, notice, "edited");
      }
      await audit(ctx.db, ctx.session.user.id, "notice.update", "notice", existing.id);
      return notice;
    }),

  archive: roleProcedure(...MANAGEMENT_ROLES)
    .input(z.object({ noticeId: z.string().uuid() }))
    .mutation(async ({ ctx, input }) => {
      await noticeForManagement(ctx.db, ctx.session.user.id, input.noticeId);
      const [row] = await ctx.db
        .update(notices)
        .set({ archivedAt: new Date() })
        .where(eq(notices.id, input.noticeId))
        .returning();
      await audit(ctx.db, ctx.session.user.id, "notice.archive", "notice", input.noticeId);
      return row!;
    }),

  restore: roleProcedure(...MANAGEMENT_ROLES)
    .input(z.object({ noticeId: z.string().uuid() }))
    .mutation(async ({ ctx, input }) => {
      await noticeForManagement(ctx.db, ctx.session.user.id, input.noticeId);
      const [row] = await ctx.db
        .update(notices)
        .set({ archivedAt: null })
        .where(eq(notices.id, input.noticeId))
        .returning();
      await audit(ctx.db, ctx.session.user.id, "notice.restore", "notice", input.noticeId);
      return row!;
    }),
});
