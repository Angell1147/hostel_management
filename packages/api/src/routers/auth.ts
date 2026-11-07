import { eq } from "drizzle-orm";
import { roleAssignments } from "@hostel/db/schema";
import { protectedProcedure, router } from "../trpc";

export const authRouter = router({
  me: protectedProcedure.query(async ({ ctx }) => {
    const assignments = await ctx.db
      .select({
        role: roleAssignments.role,
        hostelId: roleAssignments.hostelId,
        messId: roleAssignments.messId,
      })
      .from(roleAssignments)
      .where(eq(roleAssignments.userId, ctx.session.user.id));

    return {
      user: {
        id: ctx.session.user.id,
        name: ctx.session.user.name,
        email: ctx.session.user.email,
        image: ctx.session.user.image ?? null,
      },
      assignments,
    };
  }),
});
