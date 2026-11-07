import { TRPCError } from "@trpc/server";
import { z } from "zod";
import {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  gte,
  ilike,
  inArray,
  isNull,
  lte,
  ne,
  or,
  sql,
} from "drizzle-orm";
import type { Database } from "@hostel/db";
import {
  academicYears,
  allocations,
  allotmentOffers,
  applications,
  auditLogs,
  hostels,
  messes,
  roleAssignments,
  roleEnum,
  session,
  user,
  watchmanAssignments,
  zones,
} from "@hostel/db/schema";
import { roleProcedure, router } from "../trpc";
import { audit } from "../lib/helpers";

type Role = (typeof roleEnum.enumValues)[number];

// Staff roles the Administrator manages. Student is assigned at signup (D-113).
const MANAGED_ROLES = [
  "allocator",
  "warden",
  "rector",
  "mess_manager",
  "mess_staff",
  "accountant",
  "watchman",
  "administrator",
] as const satisfies readonly Role[];

type ManagedRole = (typeof MANAGED_ROLES)[number];

// Which scope each role needs, matching how the routers read role_assignment.
const ROLE_SCOPE: Record<ManagedRole, "hostel" | "mess" | "zone" | "global"> = {
  allocator: "global",
  warden: "hostel",
  rector: "hostel",
  mess_manager: "mess",
  mess_staff: "mess",
  accountant: "global",
  watchman: "zone",
  administrator: "global",
};

const YEAR_LABEL = /^(\d{4})-(\d{2})$/;

async function activeAdministratorCount(db: Database, excludeUserId?: string) {
  const conditions = [eq(roleAssignments.role, "administrator"), isNull(user.disabledAt)];
  if (excludeUserId) conditions.push(ne(user.id, excludeUserId));

  const [row] = await db
    .select({ value: sql<number>`count(distinct ${user.id})::int` })
    .from(roleAssignments)
    .innerJoin(user, eq(roleAssignments.userId, user.id))
    .where(and(...conditions));

  return row?.value ?? 0;
}

async function loadUserRoles(db: Database, userIds: string[]) {
  if (userIds.length === 0) return new Map<string, AssignmentView[]>();

  const [roleRows, zoneRows] = await Promise.all([
    db
      .select({
        id: roleAssignments.id,
        userId: roleAssignments.userId,
        role: roleAssignments.role,
        hostelId: roleAssignments.hostelId,
        hostelCode: hostels.code,
        messId: roleAssignments.messId,
        messName: messes.name,
      })
      .from(roleAssignments)
      .leftJoin(hostels, eq(roleAssignments.hostelId, hostels.id))
      .leftJoin(messes, eq(roleAssignments.messId, messes.id))
      .where(inArray(roleAssignments.userId, userIds))
      .orderBy(asc(roleAssignments.createdAt)),
    db
      .select({
        id: watchmanAssignments.id,
        userId: watchmanAssignments.userId,
        zoneId: zones.id,
        zoneName: zones.name,
      })
      .from(watchmanAssignments)
      .innerJoin(zones, eq(watchmanAssignments.zoneId, zones.id))
      .where(inArray(watchmanAssignments.userId, userIds)),
  ]);

  const byUser = new Map<string, AssignmentView[]>();
  const push = (userId: string, view: AssignmentView) => {
    const list = byUser.get(userId) ?? [];
    list.push(view);
    byUser.set(userId, list);
  };

  for (const row of roleRows) {
    if (row.role === "watchman") {
      const userZones = zoneRows.filter((zone) => zone.userId === row.userId);
      if (userZones.length === 0) {
        push(row.userId, {
          kind: "role",
          id: row.id,
          role: row.role,
          scopeLabel: "No zone",
        });
      }
      for (const zone of userZones) {
        push(row.userId, {
          kind: "zone",
          id: zone.id,
          role: "watchman",
          scopeLabel: zone.zoneName,
        });
      }
      continue;
    }

    push(row.userId, {
      kind: "role",
      id: row.id,
      role: row.role,
      scopeLabel: row.hostelCode
        ? `Block ${row.hostelCode}`
        : row.messName
          ? row.messName
          : "All hostels",
    });
  }

  return byUser;
}

type AssignmentView = {
  kind: "role" | "zone";
  id: string;
  role: Role;
  scopeLabel: string;
};

export const adminRouter = router({
  scopeOptions: roleProcedure("administrator").query(async ({ ctx }) => {
    const [hostelRows, messRows, zoneRows] = await Promise.all([
      ctx.db
        .select({ id: hostels.id, code: hostels.code, name: hostels.name })
        .from(hostels)
        .orderBy(asc(hostels.code)),
      ctx.db
        .select({ id: messes.id, code: messes.code, name: messes.name })
        .from(messes)
        .orderBy(asc(messes.code)),
      ctx.db
        .select({ id: zones.id, code: zones.code, name: zones.name })
        .from(zones)
        .orderBy(asc(zones.code)),
    ]);

    return {
      roles: MANAGED_ROLES.map((role) => ({ role, scope: ROLE_SCOPE[role] })),
      hostels: hostelRows,
      messes: messRows,
      zones: zoneRows,
    };
  }),

  users: roleProcedure("administrator")
    .input(
      z.object({
        query: z.string().trim().max(100).default(""),
        role: z.enum(roleEnum.enumValues).optional(),
        staffOnly: z.boolean().default(true),
        limit: z.number().int().min(1).max(100).default(30),
      }),
    )
    .query(async ({ ctx, input }) => {
      const conditions = [];

      if (input.query) {
        const pattern = `%${input.query}%`;
        conditions.push(or(ilike(user.name, pattern), ilike(user.email, pattern)));
      }

      if (input.role) {
        conditions.push(
          inArray(
            user.id,
            ctx.db
              .select({ userId: roleAssignments.userId })
              .from(roleAssignments)
              .where(eq(roleAssignments.role, input.role)),
          ),
        );
      } else if (input.staffOnly) {
        conditions.push(
          inArray(
            user.id,
            ctx.db
              .select({ userId: roleAssignments.userId })
              .from(roleAssignments)
              .where(ne(roleAssignments.role, "student")),
          ),
        );
      }

      const rows = await ctx.db
        .select({
          id: user.id,
          name: user.name,
          email: user.email,
          disabledAt: user.disabledAt,
          createdAt: user.createdAt,
        })
        .from(user)
        .where(conditions.length > 0 ? and(...conditions) : undefined)
        .orderBy(asc(user.name))
        .limit(input.limit);

      const roles = await loadUserRoles(
        ctx.db,
        rows.map((row) => row.id),
      );

      return rows.map((row) => ({
        ...row,
        isSelf: row.id === ctx.session.user.id,
        assignments: roles.get(row.id) ?? [],
      }));
    }),

  assignRole: roleProcedure("administrator")
    .input(
      z.object({
        userId: z.string().min(1),
        role: z.enum(MANAGED_ROLES),
        hostelId: z.string().uuid().optional(),
        messId: z.string().uuid().optional(),
        zoneId: z.string().uuid().optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const [target] = await ctx.db
        .select({ id: user.id, email: user.email })
        .from(user)
        .where(eq(user.id, input.userId))
        .limit(1);

      if (!target) {
        throw new TRPCError({ code: "NOT_FOUND", message: "User not found" });
      }

      const scope = ROLE_SCOPE[input.role];
      const hostelId = scope === "hostel" ? input.hostelId : undefined;
      const messId = scope === "mess" ? input.messId : undefined;
      const zoneId = scope === "zone" ? input.zoneId : undefined;

      if (scope === "hostel" && !hostelId) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Pick a hostel block for this role" });
      }
      if (scope === "mess" && !messId) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Pick a mess for this role" });
      }
      if (scope === "zone" && !zoneId) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Pick a security zone for this role" });
      }

      if (hostelId) {
        const [hostel] = await ctx.db
          .select({ id: hostels.id })
          .from(hostels)
          .where(eq(hostels.id, hostelId))
          .limit(1);
        if (!hostel) throw new TRPCError({ code: "NOT_FOUND", message: "Hostel not found" });
      }
      if (messId) {
        const [mess] = await ctx.db
          .select({ id: messes.id })
          .from(messes)
          .where(eq(messes.id, messId))
          .limit(1);
        if (!mess) throw new TRPCError({ code: "NOT_FOUND", message: "Mess not found" });
      }
      if (zoneId) {
        const [zone] = await ctx.db
          .select({ id: zones.id })
          .from(zones)
          .where(eq(zones.id, zoneId))
          .limit(1);
        if (!zone) throw new TRPCError({ code: "NOT_FOUND", message: "Zone not found" });
      }

      // One Rector per hostel (D-18).
      if (input.role === "rector" && hostelId) {
        const [existingRector] = await ctx.db
          .select({ userId: roleAssignments.userId })
          .from(roleAssignments)
          .where(and(eq(roleAssignments.role, "rector"), eq(roleAssignments.hostelId, hostelId)))
          .limit(1);
        if (existingRector && existingRector.userId !== input.userId) {
          throw new TRPCError({
            code: "CONFLICT",
            message: "This hostel already has a Rector. Revoke that assignment first.",
          });
        }
      }

      const existing = await ctx.db
        .select({
          id: roleAssignments.id,
          hostelId: roleAssignments.hostelId,
          messId: roleAssignments.messId,
        })
        .from(roleAssignments)
        .where(and(eq(roleAssignments.userId, input.userId), eq(roleAssignments.role, input.role)));

      if (scope === "zone") {
        const [zoneRow] = await ctx.db
          .select({ id: watchmanAssignments.id })
          .from(watchmanAssignments)
          .where(
            and(
              eq(watchmanAssignments.userId, input.userId),
              eq(watchmanAssignments.zoneId, zoneId!),
            ),
          )
          .limit(1);

        if (zoneRow && existing.length > 0) {
          throw new TRPCError({ code: "CONFLICT", message: "This role is already assigned" });
        }

        await ctx.db.transaction(async (tx) => {
          if (existing.length === 0) {
            await tx.insert(roleAssignments).values({ userId: input.userId, role: "watchman" });
          }
          if (!zoneRow) {
            await tx.insert(watchmanAssignments).values({ userId: input.userId, zoneId: zoneId! });
          }
        });
      } else {
        const duplicate = existing.some(
          (row) =>
            (row.hostelId ?? null) === (hostelId ?? null) &&
            (row.messId ?? null) === (messId ?? null),
        );
        if (duplicate) {
          throw new TRPCError({ code: "CONFLICT", message: "This role is already assigned" });
        }

        await ctx.db.insert(roleAssignments).values({
          userId: input.userId,
          role: input.role,
          hostelId: hostelId ?? null,
          messId: messId ?? null,
        });
      }

      await audit(ctx.db, ctx.session.user.id, "role.assign", "user", input.userId, {
        email: target.email,
        role: input.role,
        hostelId: hostelId ?? null,
        messId: messId ?? null,
        zoneId: zoneId ?? null,
      });

      return { ok: true };
    }),

  revokeRole: roleProcedure("administrator")
    .input(
      z.object({
        kind: z.enum(["role", "zone"]),
        id: z.string().uuid(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      if (input.kind === "zone") {
        const [zoneRow] = await ctx.db
          .select({
            id: watchmanAssignments.id,
            userId: watchmanAssignments.userId,
            zoneId: watchmanAssignments.zoneId,
          })
          .from(watchmanAssignments)
          .where(eq(watchmanAssignments.id, input.id))
          .limit(1);

        if (!zoneRow) {
          throw new TRPCError({ code: "NOT_FOUND", message: "Assignment not found" });
        }

        await ctx.db.transaction(async (tx) => {
          await tx.delete(watchmanAssignments).where(eq(watchmanAssignments.id, zoneRow.id));
          const [remaining] = await tx
            .select({ value: count() })
            .from(watchmanAssignments)
            .where(eq(watchmanAssignments.userId, zoneRow.userId));
          if ((remaining?.value ?? 0) === 0) {
            await tx
              .delete(roleAssignments)
              .where(
                and(
                  eq(roleAssignments.userId, zoneRow.userId),
                  eq(roleAssignments.role, "watchman"),
                ),
              );
          }
        });

        await audit(ctx.db, ctx.session.user.id, "role.revoke", "user", zoneRow.userId, {
          role: "watchman",
          zoneId: zoneRow.zoneId,
        });

        return { ok: true };
      }

      const [assignment] = await ctx.db
        .select()
        .from(roleAssignments)
        .where(eq(roleAssignments.id, input.id))
        .limit(1);

      if (!assignment) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Assignment not found" });
      }

      if (assignment.role === "student") {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "The Student role is managed by signup. Disable the account instead.",
        });
      }

      if (assignment.role === "administrator") {
        if (assignment.userId === ctx.session.user.id) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "You cannot revoke your own Administrator role",
          });
        }
        if ((await activeAdministratorCount(ctx.db, assignment.userId)) === 0) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "At least one active Administrator must remain",
          });
        }
      }

      await ctx.db.transaction(async (tx) => {
        await tx.delete(roleAssignments).where(eq(roleAssignments.id, assignment.id));
        if (assignment.role === "watchman") {
          await tx
            .delete(watchmanAssignments)
            .where(eq(watchmanAssignments.userId, assignment.userId));
        }
      });

      await audit(ctx.db, ctx.session.user.id, "role.revoke", "user", assignment.userId, {
        role: assignment.role,
        hostelId: assignment.hostelId,
        messId: assignment.messId,
      });

      return { ok: true };
    }),

  setDisabled: roleProcedure("administrator")
    .input(z.object({ userId: z.string().min(1), disabled: z.boolean() }))
    .mutation(async ({ ctx, input }) => {
      if (input.userId === ctx.session.user.id) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "You cannot disable your own account" });
      }

      const [target] = await ctx.db
        .select({ id: user.id, email: user.email, disabledAt: user.disabledAt })
        .from(user)
        .where(eq(user.id, input.userId))
        .limit(1);

      if (!target) {
        throw new TRPCError({ code: "NOT_FOUND", message: "User not found" });
      }

      if (input.disabled) {
        const [isAdmin] = await ctx.db
          .select({ id: roleAssignments.id })
          .from(roleAssignments)
          .where(
            and(
              eq(roleAssignments.userId, target.id),
              eq(roleAssignments.role, "administrator"),
            ),
          )
          .limit(1);
        if (isAdmin && (await activeAdministratorCount(ctx.db, target.id)) === 0) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "At least one active Administrator must remain",
          });
        }
      }

      await ctx.db.transaction(async (tx) => {
        await tx
          .update(user)
          .set({ disabledAt: input.disabled ? new Date() : null, updatedAt: new Date() })
          .where(eq(user.id, target.id));
        if (input.disabled) {
          await tx.delete(session).where(eq(session.userId, target.id));
        }
      });

      await audit(
        ctx.db,
        ctx.session.user.id,
        input.disabled ? "user.disable" : "user.enable",
        "user",
        target.id,
        { email: target.email },
      );

      return { ok: true };
    }),

  auditFacets: roleProcedure("administrator").query(async ({ ctx }) => {
    const [entityRows, actionRows] = await Promise.all([
      ctx.db
        .selectDistinct({ value: auditLogs.entity })
        .from(auditLogs)
        .orderBy(asc(auditLogs.entity)),
      ctx.db
        .selectDistinct({ value: auditLogs.action })
        .from(auditLogs)
        .orderBy(asc(auditLogs.action)),
    ]);

    return {
      entities: entityRows.map((row) => row.value),
      actions: actionRows.map((row) => row.value),
    };
  }),

  auditLog: roleProcedure("administrator")
    .input(
      z.object({
        actor: z.string().trim().max(100).default(""),
        entity: z.string().max(100).optional(),
        action: z.string().max(100).optional(),
        entityId: z.string().max(200).optional(),
        from: z.string().date().optional(),
        to: z.string().date().optional(),
        page: z.number().int().min(0).default(0),
        pageSize: z.number().int().min(10).max(100).default(50),
      }),
    )
    .query(async ({ ctx, input }) => {
      const conditions = [];

      if (input.entity) conditions.push(eq(auditLogs.entity, input.entity));
      if (input.action) conditions.push(eq(auditLogs.action, input.action));
      if (input.entityId) conditions.push(eq(auditLogs.entityId, input.entityId));
      if (input.from) {
        conditions.push(gte(auditLogs.createdAt, new Date(`${input.from}T00:00:00+05:30`)));
      }
      if (input.to) {
        conditions.push(lte(auditLogs.createdAt, new Date(`${input.to}T23:59:59.999+05:30`)));
      }
      if (input.actor) {
        const pattern = `%${input.actor}%`;
        conditions.push(or(ilike(user.name, pattern), ilike(user.email, pattern)));
      }

      const where = conditions.length > 0 ? and(...conditions) : undefined;

      const [rows, [total]] = await Promise.all([
        ctx.db
          .select({
            id: auditLogs.id,
            action: auditLogs.action,
            entity: auditLogs.entity,
            entityId: auditLogs.entityId,
            metadata: auditLogs.metadata,
            createdAt: auditLogs.createdAt,
            actorName: user.name,
            actorEmail: user.email,
          })
          .from(auditLogs)
          .leftJoin(user, eq(auditLogs.actorId, user.id))
          .where(where)
          .orderBy(desc(auditLogs.createdAt))
          .limit(input.pageSize)
          .offset(input.page * input.pageSize),
        ctx.db
          .select({ value: count() })
          .from(auditLogs)
          .leftJoin(user, eq(auditLogs.actorId, user.id))
          .where(where),
      ]);

      return {
        rows,
        total: total?.value ?? 0,
        page: input.page,
        pageSize: input.pageSize,
      };
    }),

  years: roleProcedure("administrator").query(async ({ ctx }) => {
    const [yearRows, applicationCounts, allocationCounts] = await Promise.all([
      ctx.db.select().from(academicYears).orderBy(desc(academicYears.startsOn)),
      ctx.db
        .select({ yearId: applications.academicYearId, value: count() })
        .from(applications)
        .groupBy(applications.academicYearId),
      ctx.db
        .select({ yearId: allocations.academicYearId, value: count() })
        .from(allocations)
        .groupBy(allocations.academicYearId),
    ]);

    const applicationsByYear = new Map(applicationCounts.map((row) => [row.yearId, row.value]));
    const allocationsByYear = new Map(allocationCounts.map((row) => [row.yearId, row.value]));

    const [activeResidents] = await ctx.db
      .select({ value: count() })
      .from(allocations)
      .where(isNull(allocations.endDate));

    return {
      activeResidents: activeResidents?.value ?? 0,
      years: yearRows.map((year) => ({
        ...year,
        applications: applicationsByYear.get(year.id) ?? 0,
        allocations: allocationsByYear.get(year.id) ?? 0,
      })),
    };
  }),

  createYear: roleProcedure("administrator")
    .input(
      z.object({
        label: z.string().trim(),
        startsOn: z.string().date(),
        endsOn: z.string().date(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const match = YEAR_LABEL.exec(input.label);
      if (!match || (Number(match[1]) + 1) % 100 !== Number(match[2])) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Use a label like 2027-28",
        });
      }

      if (input.startsOn >= input.endsOn) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "The year must end after it starts",
        });
      }

      const [overlap] = await ctx.db
        .select({ label: academicYears.label })
        .from(academicYears)
        .where(
          or(
            eq(academicYears.label, input.label),
            and(
              lte(academicYears.startsOn, input.endsOn),
              gte(academicYears.endsOn, input.startsOn),
            ),
          ),
        )
        .limit(1);

      if (overlap) {
        throw new TRPCError({
          code: "CONFLICT",
          message: `Overlaps or duplicates academic year ${overlap.label}`,
        });
      }

      const [created] = await ctx.db
        .insert(academicYears)
        .values({
          label: input.label,
          startsOn: input.startsOn,
          endsOn: input.endsOn,
          isActive: false,
        })
        .returning();

      await audit(ctx.db, ctx.session.user.id, "academic_year.create", "academic_year", created!.id, {
        label: created!.label,
      });

      return created!;
    }),

  activateYear: roleProcedure("administrator")
    .input(z.object({ yearId: z.string().uuid() }))
    .mutation(async ({ ctx, input }) => {
      const [target] = await ctx.db
        .select()
        .from(academicYears)
        .where(eq(academicYears.id, input.yearId))
        .limit(1);

      if (!target) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Academic year not found" });
      }
      if (target.isActive) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "This year is already active" });
      }

      const [current] = await ctx.db
        .select()
        .from(academicYears)
        .where(eq(academicYears.isActive, true))
        .limit(1);

      if (current) {
        const [pending] = await ctx.db
          .select({ value: count() })
          .from(allotmentOffers)
          .where(
            and(
              eq(allotmentOffers.academicYearId, current.id),
              eq(allotmentOffers.status, "pending"),
              gt(allotmentOffers.expiresAt, new Date()),
            ),
          );
        if ((pending?.value ?? 0) > 0) {
          throw new TRPCError({
            code: "PRECONDITION_FAILED",
            message: `${pending!.value} bed offer(s) in ${current.label} are still pending. Let them be accepted, declined or expire first.`,
          });
        }
      }

      // Active allocations have no end date and are not year-bound, so residents
      // keep their beds across the switch (D-116). The old year becomes an archive.
      await ctx.db.transaction(async (tx) => {
        await tx
          .update(academicYears)
          .set({ isActive: false })
          .where(eq(academicYears.isActive, true));
        await tx
          .update(academicYears)
          .set({ isActive: true })
          .where(eq(academicYears.id, target.id));
      });

      await audit(ctx.db, ctx.session.user.id, "academic_year.activate", "academic_year", target.id, {
        label: target.label,
        previous: current?.label ?? null,
      });

      return { ok: true, label: target.label, previous: current?.label ?? null };
    }),
});
