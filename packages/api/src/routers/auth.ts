import { eq } from "drizzle-orm";
import { z } from "zod";
import { TRPCError } from "@trpc/server";
import {
  auth,
  isSupabaseMailConfigured,
  resetPasswordWithSupabase,
  sendPasswordResetOtp,
  sendVerificationOtp,
  verifyEmailWithSupabase,
} from "@hostel/auth";
import { locales } from "@hostel/i18n";
import { roleAssignments, user } from "@hostel/db/schema";
import { protectedProcedure, publicProcedure, router } from "../trpc";

const emailInput = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
});

function badRequest(error: unknown): never {
  throw new TRPCError({
    code: "BAD_REQUEST",
    message: error instanceof Error ? error.message : "The code could not be verified.",
  });
}

export const authRouter = router({
  verifyEmailCode: publicProcedure
    .input(emailInput.extend({ token: z.string().trim().regex(/^\d{6,10}$/) }))
    .mutation(async ({ input }) => {
      try {
        if (isSupabaseMailConfigured()) {
          return await verifyEmailWithSupabase(input.email, input.token);
        }
        await auth.api.verifyEmailOTP({
          body: { email: input.email, otp: input.token },
        });
        return { email: input.email };
      } catch (error) {
        badRequest(error);
      }
    }),

  resendEmailCode: publicProcedure.input(emailInput).mutation(async ({ ctx, input }) => {
    const [row] = await ctx.db
      .select({ id: user.id, verified: user.emailVerified })
      .from(user)
      .where(eq(user.email, input.email))
      .limit(1);

    // Report the real outcome so the UI stops claiming a code was sent when
    // none was. A verified account does not need a code; an unknown address
    // can never receive one.
    if (!row) return { sent: false, reason: "no-account" as const };
    if (row.verified) return { sent: false, reason: "already-verified" as const };

    try {
      if (isSupabaseMailConfigured()) {
        await sendVerificationOtp(input.email);
      } else {
        await auth.api.sendVerificationOTP({
          body: { email: input.email, type: "email-verification" },
        });
      }
    } catch (error) {
      console.error(`[auth] could not resend verification code to ${input.email}`, error);
      badRequest(error);
    }
    return { sent: true, reason: "sent" as const };
  }),

  requestPasswordResetCode: publicProcedure.input(emailInput).mutation(async ({ ctx, input }) => {
    try {
      if (isSupabaseMailConfigured()) {
        const [row] = await ctx.db
          .select({ id: user.id, disabledAt: user.disabledAt })
          .from(user)
          .where(eq(user.email, input.email))
          .limit(1);
        // Supabase would mail any address; only real, active accounts get a code.
        if (row && !row.disabledAt) await sendPasswordResetOtp(input.email);
      } else {
        await auth.api.requestPasswordResetEmailOTP({
          body: { email: input.email },
        });
      }
    } catch (error) {
      badRequest(error);
    }
    return { sent: true };
  }),

  resetPasswordWithCode: publicProcedure
    .input(
      emailInput.extend({
        token: z.string().trim().regex(/^\d{6,10}$/),
        password: z.string().min(8).max(128),
      }),
    )
    .mutation(async ({ input }) => {
      try {
        if (isSupabaseMailConfigured()) {
          return await resetPasswordWithSupabase(
            input.email,
            input.token,
            input.password,
          );
        }
        await auth.api.resetPasswordEmailOTP({
          body: {
            email: input.email,
            otp: input.token,
            password: input.password,
          },
        });
        return { email: input.email };
      } catch (error) {
        badRequest(error);
      }
    }),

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
