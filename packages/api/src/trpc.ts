import { initTRPC, TRPCError } from "@trpc/server";
import superjson from "superjson";
import { eq } from "drizzle-orm";
import type { Database } from "@hostel/db";
import { roleAssignments, roleEnum, user } from "@hostel/db/schema";
import type { Session } from "@hostel/auth";

export type Role = (typeof roleEnum.enumValues)[number];

export type Context = {
  db: Database;
  session: Session | null;
  headers: Headers;
  // Set by roleProcedure after the RBAC check.
  roles?: Role[];
};

const t = initTRPC.context<Context>().create({
  transformer: superjson,
  errorFormatter({ shape }) {
    return shape;
  },
});

export const router = t.router;
export const publicProcedure = t.procedure;
export const createCallerFactory = t.createCallerFactory;

export const protectedProcedure = t.procedure.use(async ({ ctx, next }) => {
  if (!ctx.session) {
    throw new TRPCError({ code: "UNAUTHORIZED" });
  }

  const [account] = await ctx.db
    .select({ disabledAt: user.disabledAt })
    .from(user)
    .where(eq(user.id, ctx.session.user.id))
    .limit(1);

  if (!account || account.disabledAt) {
    throw new TRPCError({ code: "UNAUTHORIZED", message: "Account disabled" });
  }

  return next({ ctx: { ...ctx, session: ctx.session } });
});

export function roleProcedure(...allowed: Role[]) {
  return protectedProcedure.use(async ({ ctx, next }) => {
    const rows = await ctx.db
      .select({ role: roleAssignments.role })
      .from(roleAssignments)
      .where(eq(roleAssignments.userId, ctx.session.user.id));

    const roles = rows.map((row) => row.role);

    if (allowed.length > 0 && !allowed.some((role) => roles.includes(role))) {
      throw new TRPCError({ code: "FORBIDDEN", message: "Insufficient role" });
    }

    return next({ ctx: { ...ctx, roles } });
  });
}
