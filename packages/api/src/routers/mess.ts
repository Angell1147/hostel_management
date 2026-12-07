import { randomUUID } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { and, asc, count, desc, eq, gte, ilike, inArray, isNotNull, isNull, lt, lte, ne, or, sql } from "drizzle-orm";
import { z } from "zod";
import type { Database } from "@hostel/db";
import {
  allocations,
  guestMeals,
  leaveRequests,
  mealScans,
  mealSlots,
  menuItems,
  messBills,
  messMenus,
  messes,
  settings,
  studentProfiles,
  subscriptions,
  user,
} from "@hostel/db/schema";
import { protectedProcedure, roleProcedure, router } from "../trpc";
import { audit, getSetting, requireStudentProfile, todayISO } from "../lib/helpers";
import { notify, usersWithRoles } from "../lib/notify";
import {
  computeBills,
  detectMeal,
  eachDate,
  getAssignedMess,
  getMessSlots,
  getProfileByUserId,
  getSubscription,
  isInSlot,
  istDateOf,
  istMinutesOf,
  istMonthOf,
  isValidMonth,
  istDayRange,
  leaveDaysForMonth,
  listMessRows,
  messForUser,
  monthBounds,
  parseClock,
  requireMessScope,
  signCardToken,
  subscribedUserIds,
  upsertBills,
  verifyCardToken,
  type Meal,
} from "../lib/mess";

const mealSchema = z.enum(["breakfast", "lunch", "dinner"]);
const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD");
const timeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Time must be HH:MM");

const statusMessage: Record<string, string> = {
  ok: "Meal recorded",
  duplicate: "This meal was already scanned today",
  out_of_window: "Outside the meal slot window",
  no_subscription: "No active mess subscription for this month",
  manual: "Meal marked manually",
};

async function scanView(
  db: Database,
  scan: typeof mealScans.$inferSelect,
  extra?: { previousScanAt?: Date | null; message?: string },
) {
  const [person] = await db
    .select({
      name: user.name,
      photoUrl: studentProfiles.photoUrl,
      rollNumber: studentProfiles.rollNumber,
      phone: studentProfiles.phone,
      studentStatus: studentProfiles.status,
    })
    .from(user)
    .leftJoin(studentProfiles, eq(studentProfiles.userId, user.id))
    .where(eq(user.id, scan.userId))
    .limit(1);

  const [mess] = await db
    .select({ id: messes.id, code: messes.code, name: messes.name })
    .from(messes)
    .where(eq(messes.id, scan.messId))
    .limit(1);

  return {
    scanId: scan.scanId,
    status: scan.status,
    counted: scan.counted,
    meal: scan.meal,
    scannedAt: scan.scannedAt,
    mess: mess ?? null,
    user: {
      id: scan.userId,
      name: person?.name ?? "Unknown",
      rollNumber: person?.rollNumber ?? null,
      photoUrl: person?.photoUrl ?? null,
      phone: person?.phone ?? null,
      studentStatus: person?.studentStatus ?? null,
    },
    message: extra?.message ?? statusMessage[scan.status] ?? scan.status,
    previousScanAt: extra?.previousScanAt ?? null,
  };
}

export const messRouter = router({
  list: protectedProcedure.query(async ({ ctx }) => {
    return listMessRows(ctx.db);
  }),

  mine: protectedProcedure.query(async ({ ctx }) => {
    const profile = await requireStudentProfile(ctx.db, ctx.session.user.id);
    const month = istMonthOf();
    const assigned = await getAssignedMess(ctx.db, ctx.session.user.id);
    const subscription = await getSubscription(ctx.db, ctx.session.user.id, month);
    const mess = subscription?.mess ?? assigned;
    const slots = mess ? await getMessSlots(ctx.db, mess.id) : [];
    const today = istDateOf();
    const range = istDayRange(today);

    const [todayScans, leaves, bills, allMesses] = await Promise.all([
      ctx.db
        .select()
        .from(mealScans)
        .where(
          and(
            eq(mealScans.userId, ctx.session.user.id),
            gte(mealScans.scannedAt, range.start),
            lt(mealScans.scannedAt, range.end),
          ),
        )
        .orderBy(desc(mealScans.scannedAt)),
      ctx.db
        .select()
        .from(leaveRequests)
        .where(eq(leaveRequests.userId, ctx.session.user.id))
        .orderBy(desc(leaveRequests.fromDate))
        .limit(10),
      ctx.db
        .select({ bill: messBills, messName: messes.name })
        .from(messBills)
        .innerJoin(messes, eq(messes.id, messBills.messId))
        .where(eq(messBills.userId, ctx.session.user.id))
        .orderBy(desc(messBills.month))
        .limit(6),
      listMessRows(ctx.db),
    ]);

    const minutes = istMinutesOf();
    const openSlot = slots.find((slot) => {
      const start = parseClock(slot.startTime);
      const end = parseClock(slot.endTime);
      return start !== null && end !== null && minutes >= start && minutes <= end;
    });

    let nextMeal: {
      meal: Meal;
      startTime: string;
      endTime: string;
      windowOpen: boolean;
      startsInMinutes: number;
    } | null = null;

    if (slots.length > 0) {
      if (openSlot) {
        nextMeal = {
          meal: openSlot.meal,
          startTime: openSlot.startTime,
          endTime: openSlot.endTime,
          windowOpen: true,
          startsInMinutes: 0,
        };
      } else {
        const upcoming = slots
          .map((slot) => ({ ...slot, start: parseClock(slot.startTime) ?? 0 }))
          .filter((slot) => slot.start > minutes)
          .sort((a, b) => a.start - b.start)[0];

        if (upcoming) {
          nextMeal = {
            meal: upcoming.meal,
            startTime: upcoming.startTime,
            endTime: upcoming.endTime,
            windowOpen: false,
            startsInMinutes: upcoming.start - minutes,
          };
        } else {
          const first = slots
            .slice()
            .sort((a, b) => (parseClock(a.startTime) ?? 0) - (parseClock(b.startTime) ?? 0))[0]!;
          nextMeal = {
            meal: first.meal,
            startTime: first.startTime,
            endTime: first.endTime,
            windowOpen: false,
            startsInMinutes: 24 * 60 - minutes + (parseClock(first.startTime) ?? 0),
          };
        }
      }
    }

    const availableMesses = profile.status === "mess_only"
      ? allMesses.filter((row) =>
          profile.gender === "female" ? row.code === "M1" : ["M2", "M3"].includes(row.code),
        )
      : assigned
        ? allMesses.filter((row) => row.id === assigned.id)
        : [];

    return {
      month,
      today,
      profile: {
        id: profile.id,
        name: ctx.session.user.name,
        rollNumber: profile.rollNumber,
        phone: profile.phone,
        photoUrl: profile.photoUrl,
        status: profile.status,
        gender: profile.gender,
      },
      assignedMess: assigned,
      mess,
      subscription: subscription
        ? {
            id: subscription.subscription.id,
            month: subscription.subscription.month,
            createdAt: subscription.subscription.createdAt,
            mess: subscription.mess,
          }
        : null,
      availableMesses,
      slots,
      nextMeal,
      todayScans,
      leaves,
      bills,
      cardToken: signCardToken(ctx.session.user.id),
    };
  }),

  subscribe: protectedProcedure
    .input(z.object({ messId: z.string().uuid().optional(), month: z.string().optional() }))
    .mutation(async ({ ctx, input }) => {
      const profile = await requireStudentProfile(ctx.db, ctx.session.user.id);
      const month = input.month ?? istMonthOf();

      if (!isValidMonth(month) || month < istMonthOf()) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Subscription month has passed" });
      }

      const assigned = await getAssignedMess(ctx.db, ctx.session.user.id);
      const targetId = assigned?.id ?? input.messId;

      if (!targetId) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Choose a mess" });
      }

      if (assigned && input.messId && input.messId !== assigned.id) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: `Your allocated hostel is served by ${assigned.name}`,
        });
      }

      const [target] = await ctx.db.select().from(messes).where(eq(messes.id, targetId)).limit(1);
      if (!target) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Mess not found" });
      }

      if (!assigned) {
        if (profile.status !== "mess_only") {
          throw new TRPCError({
            code: "PRECONDITION_FAILED",
            message: "You need a room allocation or mess-only status to subscribe",
          });
        }
        const allowedCodes = profile.gender === "female" ? ["M1"] : ["M2", "M3"];
        if (!allowedCodes.includes(target.code)) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message:
              profile.gender === "female"
                ? "Girls are assigned to Mess-1"
                : "Boys can choose Mess-2 or Mess-3",
          });
        }
      }

      if (!target.subscriptionOpen) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: "Mess subscriptions are closed",
        });
      }

      await ctx.db
        .delete(subscriptions)
        .where(
          and(
            eq(subscriptions.userId, ctx.session.user.id),
            eq(subscriptions.month, month),
            ne(subscriptions.messId, target.id),
          ),
        );

      await ctx.db
        .insert(subscriptions)
        .values({ userId: ctx.session.user.id, messId: target.id, month })
        .onConflictDoNothing();

      return getSubscription(ctx.db, ctx.session.user.id, month);
    }),

  leaveMine: protectedProcedure.query(async ({ ctx }) => {
    await requireStudentProfile(ctx.db, ctx.session.user.id);
    return ctx.db
      .select()
      .from(leaveRequests)
      .where(eq(leaveRequests.userId, ctx.session.user.id))
      .orderBy(desc(leaveRequests.fromDate));
  }),

  leaveCreate: protectedProcedure
    .input(
      z.object({
        fromDate: dateSchema,
        toDate: dateSchema,
        reason: z.string().trim().max(300).optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      await requireStudentProfile(ctx.db, ctx.session.user.id);

      if (input.fromDate < todayISO()) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Leave cannot start in the past" });
      }
      if (input.toDate < input.fromDate) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "End date must be after start date" });
      }

      const days = eachDate(input.fromDate, input.toDate).length;
      if (days > 30) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Leave cannot exceed 30 days" });
      }

      const [overlap] = await ctx.db
        .select({ id: leaveRequests.id })
        .from(leaveRequests)
        .where(
          and(
            eq(leaveRequests.userId, ctx.session.user.id),
            inArray(leaveRequests.status, ["pending", "approved", "auto"]),
            lte(leaveRequests.fromDate, input.toDate),
            gte(leaveRequests.toDate, input.fromDate),
          ),
        )
        .limit(1);

      if (overlap) {
        throw new TRPCError({ code: "CONFLICT", message: "Leave overlaps an existing request" });
      }

      const month = input.fromDate.slice(0, 7);
      const used = await leaveDaysForMonth(ctx.db, ctx.session.user.id, month);
      const autoApproved = used + days <= 5;

      const [leave] = await ctx.db
        .insert(leaveRequests)
        .values({
          userId: ctx.session.user.id,
          fromDate: input.fromDate,
          toDate: input.toDate,
          reason: input.reason || null,
          status: autoApproved ? "auto" : "pending",
          autoApproved,
        })
        .returning();

      // Leave beyond the cap waits for the student's Mess Manager (D-126).
      if (!autoApproved) {
        const subscription =
          (await getSubscription(ctx.db, ctx.session.user.id, month)) ??
          (await getSubscription(ctx.db, ctx.session.user.id, istMonthOf()));
        if (subscription) {
          await notify(
            ctx.db,
            await usersWithRoles(ctx.db, ["mess_manager"], { messId: subscription.mess.id }),
            {
              category: "approval",
              title: "Mess leave awaiting approval",
              body: `${ctx.session.user.name}: ${input.fromDate} to ${input.toDate}`,
              link: "/mess/manage",
            },
          );
        }
      }

      return {
        leave: leave!,
        autoApproved,
        note: autoApproved
          ? "Leave auto-approved. Meals for these days count as skips within the refund caps."
          : "Leave is beyond the automatic cap and needs Mess Manager approval. No cost return applies beyond the cap.",
      };
    }),

  leaveCancel: protectedProcedure
    .input(z.object({ leaveId: z.string().uuid() }))
    .mutation(async ({ ctx, input }) => {
      const [leave] = await ctx.db
        .select()
        .from(leaveRequests)
        .where(
          and(eq(leaveRequests.id, input.leaveId), eq(leaveRequests.userId, ctx.session.user.id)),
        )
        .limit(1);

      if (!leave) {
        throw new TRPCError({ code: "NOT_FOUND" });
      }

      if (!["pending", "auto"].includes(leave.status)) {
        throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Leave can no longer be cancelled" });
      }

      if (leave.fromDate < todayISO()) {
        throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Leave has already started" });
      }

      const [updated] = await ctx.db
        .update(leaveRequests)
        .set({ status: "rejected" })
        .where(eq(leaveRequests.id, leave.id))
        .returning();

      return updated;
    }),

  menuCurrent: protectedProcedure.query(async ({ ctx }) => {
    await requireStudentProfile(ctx.db, ctx.session.user.id);
    const mess = await messForUser(ctx.db, ctx.session.user.id, istMonthOf());
    if (!mess) {
      return null;
    }

    const [menu] = await ctx.db
      .select()
      .from(messMenus)
      .where(and(eq(messMenus.messId, mess.id), isNotNull(messMenus.publishedAt)))
      .orderBy(desc(messMenus.publishedAt))
      .limit(1);

    if (!menu) {
      return { mess, menu: null, items: [] };
    }

    const items = await ctx.db
      .select()
      .from(menuItems)
      .where(eq(menuItems.menuId, menu.id))
      .orderBy(asc(menuItems.dayOfWeek), asc(menuItems.meal));

    return { mess, menu, items };
  }),

  billsMine: protectedProcedure.query(async ({ ctx }) => {
    return ctx.db
      .select({ bill: messBills, messName: messes.name, messCode: messes.code })
      .from(messBills)
      .innerJoin(messes, eq(messes.id, messBills.messId))
      .where(eq(messBills.userId, ctx.session.user.id))
      .orderBy(desc(messBills.month));
  }),

  managerOverview: roleProcedure("mess_manager", "administrator")
    .input(z.object({ messId: z.string().uuid().optional() }))
    .query(async ({ ctx, input }) => {
      const mess = await requireMessScope(ctx.db, ctx.session.user.id, ctx.roles, input.messId);
      const month = istMonthOf();
      const date = istDateOf();
      const range = istDayRange(date);
      const userIds = await subscribedUserIds(ctx.db, mess.id, month);

      const [subscriberRows, scanRows, pendingLeaveRows, billRows, recent, slots] = await Promise.all([
        ctx.db
          .select({ total: count() })
          .from(subscriptions)
          .where(and(eq(subscriptions.messId, mess.id), eq(subscriptions.month, month))),
        ctx.db
          .select({ meal: mealScans.meal, status: mealScans.status, total: count() })
          .from(mealScans)
          .where(
            and(
              eq(mealScans.messId, mess.id),
              gte(mealScans.scannedAt, range.start),
              lt(mealScans.scannedAt, range.end),
            ),
          )
          .groupBy(mealScans.meal, mealScans.status),
        userIds.length > 0
          ? ctx.db
              .select({ total: count() })
              .from(leaveRequests)
              .where(
                and(
                  inArray(leaveRequests.userId, userIds),
                  eq(leaveRequests.status, "pending"),
                ),
              )
          : Promise.resolve([{ total: 0 }]),
        ctx.db
          .select({ status: messBills.status, total: count() })
          .from(messBills)
          .where(and(eq(messBills.messId, mess.id), eq(messBills.month, month)))
          .groupBy(messBills.status),
        ctx.db
          .select({
            scan: mealScans,
            name: user.name,
            rollNumber: studentProfiles.rollNumber,
          })
          .from(mealScans)
          .innerJoin(user, eq(user.id, mealScans.userId))
          .leftJoin(studentProfiles, eq(studentProfiles.userId, mealScans.userId))
          .where(eq(mealScans.messId, mess.id))
          .orderBy(desc(mealScans.scannedAt))
          .limit(15),
        getMessSlots(ctx.db, mess.id),
      ]);

      return {
        mess,
        slots,
        month,
        today: date,
        subscriberCount: subscriberRows[0]?.total ?? 0,
        scansToday: scanRows,
        pendingLeaves: pendingLeaveRows[0]?.total ?? 0,
        bills: billRows,
        recent,
      };
    }),

  menuList: roleProcedure("mess_manager", "administrator")
    .input(z.object({ messId: z.string().uuid().optional() }))
    .query(async ({ ctx, input }) => {
      const mess = await requireMessScope(ctx.db, ctx.session.user.id, ctx.roles, input.messId);
      const menus = await ctx.db
        .select()
        .from(messMenus)
        .where(eq(messMenus.messId, mess.id))
        .orderBy(desc(messMenus.createdAt));

      if (menus.length === 0) {
        return { mess, menus: [] };
      }

      const items = await ctx.db
        .select()
        .from(menuItems)
        .where(inArray(menuItems.menuId, menus.map((menu) => menu.id)))
        .orderBy(asc(menuItems.dayOfWeek), asc(menuItems.meal));

      return {
        mess,
        menus: menus.map((menu) => ({
          ...menu,
          items: items.filter((item) => item.menuId === menu.id),
        })),
      };
    }),

  menuSave: roleProcedure("mess_manager", "administrator")
    .input(
      z.object({
        messId: z.string().uuid().optional(),
        menuId: z.string().uuid().optional(),
        title: z.string().trim().min(2).max(80),
        weekStart: dateSchema.nullable().optional(),
        items: z
          .array(
            z.object({
              dayOfWeek: z.coerce.number().int().min(0).max(6),
              meal: mealSchema,
              name: z.string().trim().min(1).max(120),
              isVeg: z.boolean().default(true),
            }),
          )
          .min(1)
          .max(21),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const mess = await requireMessScope(ctx.db, ctx.session.user.id, ctx.roles, input.messId);

      const menu = await ctx.db.transaction(async (tx) => {
        if (input.menuId) {
          const [existing] = await tx
            .select()
            .from(messMenus)
            .where(eq(messMenus.id, input.menuId))
            .limit(1);

          if (!existing || existing.messId !== mess.id) {
            throw new TRPCError({ code: "NOT_FOUND", message: "Menu not found" });
          }

          const [updated] = await tx
            .update(messMenus)
            .set({ title: input.title, weekStart: input.weekStart ?? null, publishedAt: null })
            .where(eq(messMenus.id, existing.id))
            .returning();

          await tx.delete(menuItems).where(eq(menuItems.menuId, existing.id));
          await tx.insert(menuItems).values(
            input.items.map((item) => ({
              menuId: existing.id,
              dayOfWeek: item.dayOfWeek,
              meal: item.meal,
              name: item.name,
              isVeg: item.isVeg,
            })),
          );

          return updated!;
        }

        const [created] = await tx
          .insert(messMenus)
          .values({
            messId: mess.id,
            title: input.title,
            weekStart: input.weekStart ?? null,
          })
          .returning();

        await tx.insert(menuItems).values(
          input.items.map((item) => ({
            menuId: created!.id,
            dayOfWeek: item.dayOfWeek,
            meal: item.meal,
            name: item.name,
            isVeg: item.isVeg,
          })),
        );

        return created!;
      });

      await audit(ctx.db, ctx.session.user.id, "mess.menu.save", "mess_menu", menu.id, {
        messId: mess.id,
        items: input.items.length,
      });

      return menu;
    }),

  menuPublish: roleProcedure("mess_manager", "administrator")
    .input(z.object({ menuId: z.string().uuid() }))
    .mutation(async ({ ctx, input }) => {
      const [menu] = await ctx.db
        .select()
        .from(messMenus)
        .where(eq(messMenus.id, input.menuId))
        .limit(1);

      if (!menu) {
        throw new TRPCError({ code: "NOT_FOUND" });
      }

      await requireMessScope(ctx.db, ctx.session.user.id, ctx.roles, menu.messId);

      const [updated] = await ctx.db
        .update(messMenus)
        .set({ publishedAt: new Date() })
        .where(eq(messMenus.id, menu.id))
        .returning();

      await audit(ctx.db, ctx.session.user.id, "mess.menu.publish", "mess_menu", menu.id);
      return updated;
    }),

  settingsGet: roleProcedure("mess_manager", "administrator")
    .input(z.object({ messId: z.string().uuid().optional() }))
    .query(async ({ ctx, input }) => {
      const mess = await requireMessScope(ctx.db, ctx.session.user.id, ctx.roles, input.messId);
      const [slots, allowInterMess] = await Promise.all([
        getMessSlots(ctx.db, mess.id),
        getSetting<boolean>(ctx.db, "mess.allowInterMess", false),
      ]);
      return { mess, slots, allowInterMess: Boolean(allowInterMess) };
    }),

  settingsUpdate: roleProcedure("mess_manager", "administrator")
    .input(
      z
        .object({
          messId: z.string().uuid().optional(),
          dailyRate: z.coerce.number().min(0).max(10000),
          breakfastShare: z.coerce.number().int().min(0).max(100),
          lunchShare: z.coerce.number().int().min(0).max(100),
          dinnerShare: z.coerce.number().int().min(0).max(100),
          subscriptionOpen: z.boolean(),
          allowInterMess: z.boolean().optional(),
        })
        .refine(
          (value) => value.breakfastShare + value.lunchShare + value.dinnerShare === 100,
          { message: "Meal shares must add up to 100" },
        ),
    )
    .mutation(async ({ ctx, input }) => {
      const mess = await requireMessScope(ctx.db, ctx.session.user.id, ctx.roles, input.messId);

      const [updated] = await ctx.db
        .update(messes)
        .set({
          dailyRate: input.dailyRate.toFixed(2),
          breakfastShare: input.breakfastShare,
          lunchShare: input.lunchShare,
          dinnerShare: input.dinnerShare,
          subscriptionOpen: input.subscriptionOpen,
        })
        .where(eq(messes.id, mess.id))
        .returning();

      if (input.allowInterMess !== undefined) {
        await ctx.db
          .insert(settings)
          .values({ key: "mess.allowInterMess", value: input.allowInterMess })
          .onConflictDoUpdate({
            target: settings.key,
            set: { value: input.allowInterMess, updatedAt: new Date() },
          });
      }

      await audit(ctx.db, ctx.session.user.id, "mess.settings.update", "mess", mess.id, {
        dailyRate: input.dailyRate,
        subscriptionOpen: input.subscriptionOpen,
        allowInterMess: input.allowInterMess,
      });

      return updated;
    }),

  slotsUpdate: roleProcedure("mess_manager", "administrator")
    .input(
      z.object({
        messId: z.string().uuid().optional(),
        slots: z
          .array(z.object({ meal: mealSchema, startTime: timeSchema, endTime: timeSchema }))
          .length(3),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const mess = await requireMessScope(ctx.db, ctx.session.user.id, ctx.roles, input.messId);
      const meals = new Set(input.slots.map((slot) => slot.meal));

      if (meals.size !== 3) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Provide one slot per meal" });
      }

      for (const slot of input.slots) {
        const start = parseClock(slot.startTime);
        const end = parseClock(slot.endTime);
        if (start === null || end === null || start >= end) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: `Invalid window for ${slot.meal}`,
          });
        }
      }

      await ctx.db.transaction(async (tx) => {
        await tx.delete(mealSlots).where(eq(mealSlots.messId, mess.id));
        await tx.insert(mealSlots).values(
          input.slots.map((slot) => ({
            messId: mess.id,
            meal: slot.meal,
            startTime: slot.startTime,
            endTime: slot.endTime,
          })),
        );
      });

      await audit(ctx.db, ctx.session.user.id, "mess.slots.update", "mess", mess.id);
      return getMessSlots(ctx.db, mess.id);
    }),

  leavesList: roleProcedure("mess_manager", "administrator")
    .input(
      z.object({
        messId: z.string().uuid().optional(),
        status: z.enum(["pending", "approved", "rejected", "auto"]).optional(),
      }),
    )
    .query(async ({ ctx, input }) => {
      const mess = await requireMessScope(ctx.db, ctx.session.user.id, ctx.roles, input.messId);
      const month = istMonthOf();
      const userIds = await subscribedUserIds(ctx.db, mess.id, month);

      if (userIds.length === 0) {
        return [];
      }

      const conditions = [inArray(leaveRequests.userId, userIds)];
      if (input.status) {
        conditions.push(eq(leaveRequests.status, input.status));
      }

      return ctx.db
        .select({
          leave: leaveRequests,
          name: user.name,
          rollNumber: studentProfiles.rollNumber,
          phone: studentProfiles.phone,
        })
        .from(leaveRequests)
        .innerJoin(user, eq(user.id, leaveRequests.userId))
        .leftJoin(studentProfiles, eq(studentProfiles.userId, leaveRequests.userId))
        .where(and(...conditions))
        .orderBy(asc(leaveRequests.fromDate));
    }),

  leaveDecide: roleProcedure("mess_manager", "administrator")
    .input(z.object({ leaveId: z.string().uuid(), decision: z.enum(["approve", "reject"]) }))
    .mutation(async ({ ctx, input }) => {
      const [leave] = await ctx.db
        .select()
        .from(leaveRequests)
        .where(eq(leaveRequests.id, input.leaveId))
        .limit(1);

      if (!leave) {
        throw new TRPCError({ code: "NOT_FOUND" });
      }

      const month = leave.fromDate.slice(0, 7);
      const subscription = await getSubscription(ctx.db, leave.userId, month);
      const fallback =
        subscription ?? (await getSubscription(ctx.db, leave.userId, istMonthOf()));

      if (!fallback) {
        throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Student is not subscribed" });
      }

      await requireMessScope(ctx.db, ctx.session.user.id, ctx.roles, fallback.subscription.messId);

      const [updated] = await ctx.db
        .update(leaveRequests)
        .set({ status: input.decision === "approve" ? "approved" : "rejected" })
        .where(eq(leaveRequests.id, leave.id))
        .returning();

      await audit(ctx.db, ctx.session.user.id, `mess.leave.${input.decision}`, "leave_request", leave.id);
      await notify(ctx.db, [leave.userId], {
        category: "mess",
        title: input.decision === "approve" ? "Mess leave approved" : "Mess leave rejected",
        body: `${leave.fromDate} to ${leave.toDate}`,
        link: "/mess",
      });
      return updated;
    }),

  billsGenerate: roleProcedure("mess_manager", "administrator")
    .input(z.object({ messId: z.string().uuid().optional(), month: z.string().optional() }))
    .mutation(async ({ ctx, input }) => {
      const mess = await requireMessScope(ctx.db, ctx.session.user.id, ctx.roles, input.messId);
      const month = input.month ?? istMonthOf();

      if (!isValidMonth(month)) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Month must be YYYY-MM" });
      }

      const rows = await computeBills(ctx.db, mess.id, month);
      const written = await upsertBills(ctx.db, rows);

      await audit(ctx.db, ctx.session.user.id, "mess.bills.generate", "mess", mess.id, {
        month,
        subscribers: rows.length,
        written,
      });

      return { month, subscribers: rows.length, written };
    }),

  billsList: roleProcedure("mess_manager", "administrator")
    .input(
      z.object({
        messId: z.string().uuid().optional(),
        month: z.string().optional(),
      }),
    )
    .query(async ({ ctx, input }) => {
      const mess = await requireMessScope(ctx.db, ctx.session.user.id, ctx.roles, input.messId);
      const month = input.month ?? istMonthOf();

      if (!isValidMonth(month)) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Month must be YYYY-MM" });
      }

      return ctx.db
        .select({
          bill: messBills,
          name: user.name,
          rollNumber: studentProfiles.rollNumber,
          phone: studentProfiles.phone,
        })
        .from(messBills)
        .innerJoin(user, eq(user.id, messBills.userId))
        .leftJoin(studentProfiles, eq(studentProfiles.userId, messBills.userId))
        .where(and(eq(messBills.messId, mess.id), eq(messBills.month, month)))
        .orderBy(desc(messBills.payable));
    }),

  billsIssue: roleProcedure("mess_manager", "administrator")
    .input(z.object({ messId: z.string().uuid().optional(), month: z.string() }))
    .mutation(async ({ ctx, input }) => {
      const mess = await requireMessScope(ctx.db, ctx.session.user.id, ctx.roles, input.messId);

      if (!isValidMonth(input.month)) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Month must be YYYY-MM" });
      }

      const updated = await ctx.db
        .update(messBills)
        .set({ status: "issued" })
        .where(
          and(
            eq(messBills.messId, mess.id),
            eq(messBills.month, input.month),
            eq(messBills.status, "draft"),
          ),
        )
        .returning({ id: messBills.id, userId: messBills.userId });

      await audit(ctx.db, ctx.session.user.id, "mess.bills.issue", "mess", mess.id, {
        month: input.month,
        count: updated.length,
      });
      await notify(
        ctx.db,
        updated.map((bill) => bill.userId),
        {
          category: "mess",
          title: `Mess bill for ${input.month} issued`,
          body: mess.name,
          link: "/mess",
        },
      );

      return { issued: updated.length };
    }),

  billsSetStatus: roleProcedure("mess_manager", "administrator")
    .input(
      z.object({
        billId: z.string().uuid(),
        status: z.enum(["issued", "paid"]),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const [bill] = await ctx.db
        .select()
        .from(messBills)
        .where(eq(messBills.id, input.billId))
        .limit(1);

      if (!bill) {
        throw new TRPCError({ code: "NOT_FOUND" });
      }

      await requireMessScope(ctx.db, ctx.session.user.id, ctx.roles, bill.messId);

      const [updated] = await ctx.db
        .update(messBills)
        .set({ status: input.status })
        .where(eq(messBills.id, bill.id))
        .returning();

      await audit(ctx.db, ctx.session.user.id, "mess.bills.status", "mess_bill", bill.id, {
        status: input.status,
      });

      return updated;
    }),

  scan: roleProcedure("mess_staff", "mess_manager", "administrator")
    .input(
      z.object({
        messId: z.string().uuid().optional(),
        scanId: z.string().trim().min(8).max(100),
        cardToken: z.string().trim().min(10),
        meal: mealSchema.optional(),
        scannedAt: z.string().datetime().optional(),
        deviceId: z.string().trim().max(100).optional(),
        override: z.boolean().default(false),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const mess = await requireMessScope(ctx.db, ctx.session.user.id, ctx.roles, input.messId);

      const [existing] = await ctx.db
        .select()
        .from(mealScans)
        .where(eq(mealScans.scanId, input.scanId))
        .limit(1);

      if (existing) {
        return { ...(await scanView(ctx.db, existing)), replayed: true };
      }

      const cardUserId = verifyCardToken(input.cardToken);
      if (!cardUserId) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Invalid mess card QR" });
      }

      const profile = await getProfileByUserId(ctx.db, cardUserId);
      if (!profile) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Student profile not found" });
      }

      const scannedAt = input.scannedAt ? new Date(input.scannedAt) : new Date();
      const time = scannedAt.getTime();
      const now = Date.now();

      if (Number.isNaN(time)) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Invalid scan time" });
      }
      if (time > now + 5 * 60 * 1000 || time < now - 7 * 24 * 60 * 60 * 1000) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Scan time is outside the accepted range" });
      }

      const date = istDateOf(scannedAt);
      const month = date.slice(0, 7);
      const range = istDayRange(date);
      const slots = await getMessSlots(ctx.db, mess.id);
      const minutes = istMinutesOf(scannedAt);
      const meal = input.meal ?? detectMeal(slots, minutes);
      const subscription = await getSubscription(ctx.db, cardUserId, month);
      const allowInterMess = await getSetting<boolean>(ctx.db, "mess.allowInterMess", false);
      const isInterMess = Boolean(subscription && subscription.subscription.messId !== mess.id);

      if (!subscription || (isInterMess && !allowInterMess)) {
        const [created] = await ctx.db
          .insert(mealScans)
          .values({
            scanId: input.scanId,
            userId: cardUserId,
            messId: mess.id,
            meal,
            status: "no_subscription",
            counted: false,
            deviceId: input.deviceId ?? null,
            scannedAt,
          })
          .returning();

        return {
          ...(await scanView(ctx.db, created!, {
            message: isInterMess
              ? `Subscribed to ${subscription!.mess.name} (inter-mess QR is disabled)`
              : undefined,
          })),
          replayed: false,
        };
      }

      const inWindow = isInSlot(slots, meal, minutes);
      const outcome = await ctx.db.transaction(async (tx) => {
        await tx.execute(sql`select id from "user" where id = ${cardUserId} for update`);

        const [previous] = await tx
          .select()
          .from(mealScans)
          .where(
            and(
              eq(mealScans.userId, cardUserId),
              eq(mealScans.meal, meal),
              eq(mealScans.counted, true),
              gte(mealScans.scannedAt, range.start),
              lt(mealScans.scannedAt, range.end),
            ),
          )
          .orderBy(desc(mealScans.scannedAt))
          .limit(1);

        if (previous) {
          const [duplicate] = await tx
            .insert(mealScans)
            .values({
              scanId: input.scanId,
              userId: cardUserId,
              messId: mess.id,
              meal,
              status: "duplicate",
              counted: false,
              deviceId: input.deviceId ?? null,
              overrideById: input.override ? ctx.session.user.id : null,
              scannedAt,
            })
            .returning();
          return { scan: duplicate!, previous };
        }

        if (!inWindow) {
          const [rejected] = await tx
            .insert(mealScans)
            .values({
              scanId: input.scanId,
              userId: cardUserId,
              messId: mess.id,
              meal,
              status: "out_of_window",
              counted: false,
              deviceId: input.deviceId ?? null,
              scannedAt,
            })
            .returning();
          return { scan: rejected!, previous: null };
        }

        const [created] = await tx
          .insert(mealScans)
          .values({
            scanId: input.scanId,
            userId: cardUserId,
            messId: mess.id,
            meal,
            status: "ok",
            counted: true,
            deviceId: input.deviceId ?? null,
            scannedAt,
          })
          .returning();

        return { scan: created!, previous: null };
      });

      if (outcome.scan.status === "duplicate" && input.override) {
        await audit(ctx.db, ctx.session.user.id, "mess.scan.override", "meal_scan", outcome.scan.id, {
          studentId: cardUserId,
          meal,
          date,
          previousScanAt: outcome.previous?.scannedAt ?? null,
        });
      }

      return {
        ...(await scanView(ctx.db, outcome.scan, {
          previousScanAt: outcome.previous?.scannedAt ?? null,
          message:
            outcome.scan.status === "ok" && isInterMess
              ? `Inter-mess meal recorded (home: ${subscription.mess.name})`
              : undefined,
        })),
        replayed: false,
      };
    }),

  lookup: roleProcedure("mess_staff", "mess_manager", "administrator")
    .input(
      z.object({
        messId: z.string().uuid().optional(),
        query: z.string().trim().min(2).max(60),
      }),
    )
    .query(async ({ ctx, input }) => {
      const mess = await requireMessScope(ctx.db, ctx.session.user.id, ctx.roles, input.messId);
      const month = istMonthOf();
      const pattern = `%${input.query}%`;

      const rows = await ctx.db
        .select({
          studentId: studentProfiles.id,
          userId: studentProfiles.userId,
          name: user.name,
          rollNumber: studentProfiles.rollNumber,
          phone: studentProfiles.phone,
          photoUrl: studentProfiles.photoUrl,
          status: studentProfiles.status,
        })
        .from(studentProfiles)
        .innerJoin(user, eq(user.id, studentProfiles.userId))
        .where(
          or(
            ilike(studentProfiles.rollNumber, pattern),
            ilike(user.name, pattern),
            ilike(studentProfiles.phone, pattern),
          ),
        )
        .limit(20);

      const results = [];
      for (const row of rows) {
        const subscription = await getSubscription(ctx.db, row.userId, month);
        if (subscription?.subscription.messId === mess.id) {
          results.push({ ...row, mess: subscription.mess });
        }
      }
      return results;
    }),

  manualMark: roleProcedure("mess_staff", "mess_manager", "administrator")
    .input(
      z.object({
        messId: z.string().uuid().optional(),
        studentId: z.string().uuid(),
        meal: mealSchema,
        date: dateSchema.optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const mess = await requireMessScope(ctx.db, ctx.session.user.id, ctx.roles, input.messId);
      const date = input.date ?? istDateOf();
      const month = date.slice(0, 7);
      const range = istDayRange(date);

      const [profile] = await ctx.db
        .select()
        .from(studentProfiles)
        .where(eq(studentProfiles.id, input.studentId))
        .limit(1);

      if (!profile) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Student not found" });
      }

      const subscription = await getSubscription(ctx.db, profile.userId, month);
      if (!subscription || subscription.subscription.messId !== mess.id) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: "Student is not subscribed to this mess",
        });
      }

      const scan = await ctx.db.transaction(async (tx) => {
        await tx.execute(sql`select id from "user" where id = ${profile.userId} for update`);

        const [previous] = await tx
          .select()
          .from(mealScans)
          .where(
            and(
              eq(mealScans.userId, profile.userId),
              eq(mealScans.messId, mess.id),
              eq(mealScans.meal, input.meal),
              eq(mealScans.counted, true),
              gte(mealScans.scannedAt, range.start),
              lt(mealScans.scannedAt, range.end),
            ),
          )
          .limit(1);

        if (previous) {
          throw new TRPCError({
            code: "CONFLICT",
            message: "This meal is already recorded for that date",
          });
        }

        const [created] = await tx
          .insert(mealScans)
          .values({
            scanId: `manual-${randomUUID()}`,
            userId: profile.userId,
            messId: mess.id,
            meal: input.meal,
            status: "manual",
            counted: true,
            overrideById: ctx.session.user.id,
            scannedAt: new Date(`${date}T12:00:00+05:30`),
          })
          .returning();

        return created!;
      });

      await audit(ctx.db, ctx.session.user.id, "mess.scan.manual", "meal_scan", scan.id, {
        studentId: profile.id,
        meal: input.meal,
        date,
      });

      return scanView(ctx.db, scan);
    }),

  enrollMessOnly: roleProcedure("mess_manager", "administrator")
    .input(z.object({ identifier: z.string().trim().min(2).max(200) }))
    .mutation(async ({ ctx, input }) => {
      const clean = input.identifier.trim().toLowerCase();
      const [row] = await ctx.db
        .select({
          profileId: studentProfiles.id,
          userId: user.id,
          name: user.name,
          email: user.email,
          rollNumber: studentProfiles.rollNumber,
          status: studentProfiles.status,
        })
        .from(studentProfiles)
        .innerJoin(user, eq(studentProfiles.userId, user.id))
        .where(or(eq(user.email, clean), eq(studentProfiles.rollNumber, input.identifier.trim())))
        .limit(1);

      if (!row) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "No student profile found for that email or roll number",
        });
      }

      const [activeAlloc] = await ctx.db
        .select({ id: allocations.id })
        .from(allocations)
        .where(and(eq(allocations.studentId, row.profileId), isNull(allocations.endDate)))
        .limit(1);

      if (activeAlloc) {
        throw new TRPCError({
          code: "CONFLICT",
          message: "This student already has a hostel allocation (mess is assigned automatically)",
        });
      }

      await ctx.db
        .update(studentProfiles)
        .set({ status: "mess_only" })
        .where(eq(studentProfiles.id, row.profileId));

      await audit(ctx.db, ctx.session.user.id, "mess.enroll_mess_only", "student_profile", row.profileId, {
        email: row.email,
      });

      return {
        name: row.name,
        email: row.email,
        rollNumber: row.rollNumber,
        status: "mess_only" as const,
      };
    }),

  guestMealCreate: roleProcedure("mess_staff", "mess_manager", "administrator")
    .input(
      z.object({
        messId: z.string().uuid().optional(),
        meal: mealSchema.optional(),
        guestName: z.string().trim().min(2).max(120),
        guestPhone: z.string().trim().max(20).optional().or(z.literal("")),
        payerType: z.enum(["outside", "student_extra"]).default("outside"),
        amount: z.coerce.number().min(0).max(5000).optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const mess = await requireMessScope(ctx.db, ctx.session.user.id, ctx.roles, input.messId);
      const slots = await getMessSlots(ctx.db, mess.id);
      const meal = input.meal ?? detectMeal(slots, istMinutesOf());
      const share =
        meal === "breakfast"
          ? mess.breakfastShare
          : meal === "lunch"
            ? mess.lunchShare
            : mess.dinnerShare;
      const computedAmount =
        input.amount !== undefined
          ? input.amount
          : Number(((Number(mess.dailyRate) * share) / 100).toFixed(2));

      const [created] = await ctx.db
        .insert(guestMeals)
        .values({
          messId: mess.id,
          meal,
          guestName: input.guestName,
          guestPhone: input.guestPhone || null,
          payerType: input.payerType,
          amount: computedAmount.toFixed(2),
          recordedById: ctx.session.user.id,
        })
        .returning();

      await audit(ctx.db, ctx.session.user.id, "mess.guest_meal", "guest_meal", created!.id, {
        messId: mess.id,
        meal,
        amount: created!.amount,
        payerType: input.payerType,
      });

      return created!;
    }),

  guestMealsList: roleProcedure("mess_staff", "mess_manager", "administrator")
    .input(z.object({ messId: z.string().uuid().optional() }))
    .query(async ({ ctx, input }) => {
      const mess = await requireMessScope(ctx.db, ctx.session.user.id, ctx.roles, input.messId);
      const range = istDayRange(istDateOf());
      return ctx.db
        .select()
        .from(guestMeals)
        .where(
          and(
            eq(guestMeals.messId, mess.id),
            gte(guestMeals.servedAt, range.start),
            lt(guestMeals.servedAt, range.end),
          ),
        )
        .orderBy(desc(guestMeals.servedAt))
        .limit(30);
    }),
});
