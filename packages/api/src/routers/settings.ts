import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { eq, sql } from "drizzle-orm";
import { notices, registrationWindows, settings } from "@hostel/db/schema";
import { roleProcedure, router } from "../trpc";
import {
  audit,
  getActiveYear,
  getOfferExpiryHours,
  getRegistrationWindow,
  isWindowOpen,
} from "../lib/helpers";

export const settingsRouter = router({
  get: roleProcedure("administrator", "rector", "allocator").query(async ({ ctx }) => {
    const year = await getActiveYear(ctx.db);
    const window = await getRegistrationWindow(ctx.db, year.id);
    const offerExpiryHours = await getOfferExpiryHours(ctx.db);

    return {
      year,
      window,
      offerExpiryHours,
      registrationOpen: window ? isWindowOpen(window) : false,
    };
  }),

  updateWindow: roleProcedure("administrator")
    .input(
      z.object({
        opensAt: z.coerce.date(),
        closesAt: z.coerce.date(),
        feeOpensAt: z.coerce.date(),
        feeClosesAt: z.coerce.date(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      if (input.opensAt >= input.closesAt) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Registration must close after it opens",
        });
      }

      if (input.feeOpensAt >= input.feeClosesAt) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Fee window must close after it opens",
        });
      }

      const year = await getActiveYear(ctx.db);
      const existing = await getRegistrationWindow(ctx.db, year.id);

      const window = existing
        ? (
            await ctx.db
              .update(registrationWindows)
              .set({
                registrationOpensAt: input.opensAt,
                registrationClosesAt: input.closesAt,
                feeOpensAt: input.feeOpensAt,
                feeClosesAt: input.feeClosesAt,
              })
              .where(eq(registrationWindows.id, existing.id))
              .returning()
          )[0]
        : (
            await ctx.db
              .insert(registrationWindows)
              .values({
                academicYearId: year.id,
                registrationOpensAt: input.opensAt,
                registrationClosesAt: input.closesAt,
                feeOpensAt: input.feeOpensAt,
                feeClosesAt: input.feeClosesAt,
              })
              .returning()
          )[0];

      await audit(ctx.db, ctx.session.user.id, "window.update", "registration_window", window.id);

      return window;
    }),

  getCurfew: roleProcedure("administrator", "rector", "warden").query(async ({ ctx }) => {
    const rows = await ctx.db
      .select()
      .from(settings)
      .where(
        sql`${settings.key} in ('curfew.weekday', 'curfew.weekend')`,
      );
    const values = new Map(rows.map((row) => [row.key, String(row.value)]));
    return {
      weekday: values.get("curfew.weekday") ?? "22:00",
      weekend: values.get("curfew.weekend") ?? "23:00",
    };
  }),

  updateCurfew: roleProcedure("administrator")
    .input(
      z.object({
        weekday: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Weekday must be HH:MM"),
        weekend: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Weekend must be HH:MM"),
        sendNotice: z.boolean().default(true),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      await ctx.db
        .insert(settings)
        .values({ key: "curfew.weekday", value: input.weekday })
        .onConflictDoUpdate({
          target: settings.key,
          set: { value: input.weekday, updatedAt: new Date() },
        });
      await ctx.db
        .insert(settings)
        .values({ key: "curfew.weekend", value: input.weekend })
        .onConflictDoUpdate({
          target: settings.key,
          set: { value: input.weekend, updatedAt: new Date() },
        });

      let noticeId: string | null = null;
      if (input.sendNotice) {
        const [notice] = await ctx.db
          .insert(notices)
          .values({
            scope: "college",
            category: "curfew",
            title: "Curfew timings updated",
            body: `Hostel curfew timings are now ${input.weekday} on weekdays and ${input.weekend} on weekends. Plan your returns accordingly.`,
            publishAt: new Date(),
            authorId: ctx.session.user.id,
          })
          .returning({ id: notices.id });
        noticeId = notice?.id ?? null;
      }

      await audit(ctx.db, ctx.session.user.id, "setting.curfew", "setting", "curfew", {
        weekday: input.weekday,
        weekend: input.weekend,
        noticeId,
      });
      return { weekday: input.weekday, weekend: input.weekend, noticeId };
    }),

  updateOfferExpiry: roleProcedure("administrator")
    .input(z.object({ hours: z.coerce.number().int().min(1).max(720) }))
    .mutation(async ({ ctx, input }) => {
      await ctx.db
        .insert(settings)
        .values({ key: "offer_expiry_hours", value: input.hours })
        .onConflictDoUpdate({
          target: settings.key,
          set: { value: input.hours, updatedAt: new Date() },
        });

      await audit(ctx.db, ctx.session.user.id, "setting.offer_expiry", "setting", "offer_expiry_hours", {
        hours: input.hours,
      });

      return { hours: input.hours };
    }),
});
