import { eq } from "drizzle-orm";
import { z } from "zod";
import { locales } from "@hostel/i18n";
import { roleAssignments, user } from "@hostel/db/schema";
import { protectedProcedure, router } from "../trpc";

export const authRouter = router({
  me: protectedProcedure.query(async ({ ctx }) => {
    const [assignments, [account]] = await Promise.all([
      ctx.db
        .select({
          role: roleAssignments.role,
          hostelId: roleAssignments.hostelId,
          messId: roleAssignments.messId,
        })
        .from(roleAssignments)
        .where(eq(roleAssignments.userId, ctx.session.user.id)),
      ctx.db
        .select({ locale: user.locale })
        .from(user)
        .where(eq(user.id, ctx.session.user.id))
        .limit(1),
    ]);

    return {
      user: {
        id: ctx.session.user.id,
        name: ctx.session.user.name,
        email: ctx.session.user.email,
        image: ctx.session.user.image ?? null,
        // null until the user picks a language at first login (D-02/D-122).
        locale: account?.locale ?? null,
      },
      assignments,
    };
  }),

  setLocale: protectedProcedure
    .input(z.object({ locale: z.enum(locales) }))
    .mutation(async ({ ctx, input }) => {
      await ctx.db
        .update(user)
        .set({ locale: input.locale, updatedAt: new Date() })
        .where(eq(user.id, ctx.session.user.id));
      return { locale: input.locale };
    }),
});
