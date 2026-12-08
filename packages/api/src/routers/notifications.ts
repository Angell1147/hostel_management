import { z } from "zod";
import { and, count, desc, eq, isNull, lt } from "drizzle-orm";
import { noticeReads, notifications } from "@hostel/db/schema";
import { protectedProcedure, router } from "../trpc";
import { deliverDueNotices } from "../lib/notify";

const NOTICE_LINK = /^\/notices#notice-([0-9a-f-]{36})$/;

const RETENTION_DAYS = 90;

export const notificationsRouter = router({
  unreadCount: protectedProcedure.query(async ({ ctx }) => {
    await deliverDueNotices(ctx.db);
    const [row] = await ctx.db
      .select({ value: count() })
      .from(notifications)
      .where(and(eq(notifications.userId, ctx.session.user.id), isNull(notifications.readAt)));
    return { count: row?.value ?? 0 };
  }),

  list: protectedProcedure
    .input(
      z
        .object({
          page: z.number().int().min(0).default(0),
          pageSize: z.number().int().min(5).max(50).default(20),
          unreadOnly: z.boolean().default(false),
        })
        .default({}),
    )
    .query(async ({ ctx, input }) => {
      // Lazy 90-day retention (D-128).
      await ctx.db
        .delete(notifications)
        .where(
          and(
            eq(notifications.userId, ctx.session.user.id),
            lt(notifications.createdAt, new Date(Date.now() - RETENTION_DAYS * 86_400_000)),
          ),
        );

      const where = and(
        eq(notifications.userId, ctx.session.user.id),
        input.unreadOnly ? isNull(notifications.readAt) : undefined,
      );
      const [rows, [total]] = await Promise.all([
        ctx.db
          .select()
          .from(notifications)
          .where(where)
          .orderBy(desc(notifications.createdAt))
          .limit(input.pageSize)
          .offset(input.page * input.pageSize),
        ctx.db.select({ value: count() }).from(notifications).where(where),
      ]);

      return { rows, total: total?.value ?? 0, page: input.page, pageSize: input.pageSize };
    }),

  markRead: protectedProcedure
    .input(z.object({ id: z.string().uuid() }))
    .mutation(async ({ ctx, input }) => {
      const [updated] = await ctx.db
        .update(notifications)
        .set({ readAt: new Date() })
        .where(
          and(
            eq(notifications.id, input.id),
            eq(notifications.userId, ctx.session.user.id),
            isNull(notifications.readAt),
          ),
        )
        .returning({ link: notifications.link });
      // Reading a notice's notification also marks that notice read on /notices.
      const noticeId = updated?.link?.match(NOTICE_LINK)?.[1];
      if (noticeId) {
        // The notice may have been deleted since; that must not fail the read.
        await ctx.db
          .insert(noticeReads)
          .values({ noticeId, userId: ctx.session.user.id })
          .onConflictDoNothing()
          .catch(() => undefined);
      }
      return { ok: true };
    }),

  markAllRead: protectedProcedure.mutation(async ({ ctx }) => {
    const updated = await ctx.db
      .update(notifications)
      .set({ readAt: new Date() })
      .where(and(eq(notifications.userId, ctx.session.user.id), isNull(notifications.readAt)))
      .returning({ id: notifications.id });
    return { count: updated.length };
  }),
});
