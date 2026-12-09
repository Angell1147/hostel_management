import { randomBytes } from "node:crypto";
import { TRPCError } from "@trpc/server";
import {
  and,
  desc,
  eq,
  gte,
  inArray,
  isNull,
  lte,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { z } from "zod";
import type { Database } from "@hostel/db";
import {
  allocations,
  complaintAttachments,
  complaintReplies,
  complaints,
  complaintTrackingCodes,
  feedback,
  hostels,
  messHostels,
  messes,
  rooms,
  studentProfiles,
  user,
} from "@hostel/db/schema";
import { protectedProcedure, publicProcedure, roleProcedure, router } from "../trpc";
import { audit, requireStudentProfile, todayISO } from "../lib/helpers";
import { getAssignedMess } from "../lib/mess";
import { notify, usersWithRoles } from "../lib/notify";
import { roleList } from "../lib/security";

const categorySchema = z.enum([
  "mess",
  "hygiene",
  "discipline",
  "maintenance",
  "other",
]);
const statusSchema = z.enum(["open", "in_progress", "resolved", "closed", "spam"]);
const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD");
const attachmentSchema = z.object({
  fileUrl: z.string().url(),
  fileName: z.string().trim().min(1).max(200),
  mimeType: z.string().trim().min(1).max(100),
  sizeBytes: z.number().int().positive().max(5 * 1024 * 1024),
});

const STAFF_ROLES = ["warden", "rector", "mess_manager", "administrator"] as const;
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

const complaintTimes = new Map<string, number[]>();
const deviceTimes = new Map<string, number[]>();
const recentBodies = new Map<string, { body: string; at: number }>();

function recent(times: number[], now: number, windowMs: number) {
  return times.filter((time) => time > now - windowMs);
}

function checkRateLimits(userId: string, deviceId: string | undefined, body: string) {
  const now = Date.now();
  const events = recent(complaintTimes.get(userId) ?? [], now, 7 * 24 * 3600_000);

  if (events.some((time) => time > now - 60_000)) {
    throw new TRPCError({
      code: "TOO_MANY_REQUESTS",
      message: "Please wait a minute before submitting another complaint",
    });
  }
  if (events.filter((time) => time > now - 24 * 3600_000).length >= 3) {
    throw new TRPCError({
      code: "TOO_MANY_REQUESTS",
      message: "Daily complaint limit reached (3 per day)",
    });
  }
  if (events.length >= 10) {
    throw new TRPCError({
      code: "TOO_MANY_REQUESTS",
      message: "Weekly complaint limit reached (10 per week)",
    });
  }

  if (deviceId) {
    const deviceEvents = recent(deviceTimes.get(deviceId) ?? [], now, 24 * 3600_000);
    if (deviceEvents.length >= 5) {
      throw new TRPCError({
        code: "TOO_MANY_REQUESTS",
        message: "This device has reached its daily complaint limit",
      });
    }
    deviceEvents.push(now);
    deviceTimes.set(deviceId, deviceEvents);
  }

  const normalized = body.toLowerCase().replace(/\s+/g, " ").trim();
  const recentBody = recentBodies.get(userId);
  if (recentBody && recentBody.body === normalized && now - recentBody.at < 24 * 3600_000) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "A similar complaint was recently submitted. Please wait or add more detail.",
    });
  }

  events.push(now);
  complaintTimes.set(userId, events);
  recentBodies.set(userId, { body: normalized, at: now });
}

function trackingCode() {
  const bytes = randomBytes(10);
  return Array.from(bytes)
    .map((byte) => CODE_ALPHABET[byte % CODE_ALPHABET.length])
    .join("");
}

async function complaintAttachmentsFor(db: Database, complaintIds: string[]) {
  if (complaintIds.length === 0) return [];
  return db
    .select()
    .from(complaintAttachments)
    .where(inArray(complaintAttachments.complaintId, complaintIds));
}

async function complaintScopeCondition(db: Database, userId: string): Promise<SQL | undefined> {
  const roles = await roleList(db, userId);
  if (roles.some((row) => row.role === "administrator")) {
    return undefined;
  }

  const scopes: SQL[] = [];

  const hostelIds = [
    ...new Set(
      roles
        .filter((row) => row.role === "warden" || row.role === "rector")
        .map((row) => row.hostelId)
        .filter((id): id is string => Boolean(id)),
    ),
  ];
  if (hostelIds.length > 0) {
    scopes.push(inArray(complaints.hostelId, hostelIds));
  }

  const messIds = [
    ...new Set(
      roles
        .filter((row) => row.role === "mess_manager")
        .map((row) => row.messId)
        .filter((id): id is string => Boolean(id)),
    ),
  ];
  if (messIds.length > 0) {
    const messHostelRows = await db
      .select({ hostelId: messHostels.hostelId })
      .from(messHostels)
      .where(inArray(messHostels.messId, messIds));
    const messHostelIds = [...new Set(messHostelRows.map((row) => row.hostelId))];
    if (messHostelIds.length > 0) {
      scopes.push(and(eq(complaints.category, "mess"), inArray(complaints.hostelId, messHostelIds))!);
    }
  }

  if (scopes.length === 0) {
    return sql`false`;
  }
  return scopes.length === 1 ? scopes[0] : or(...scopes);
}

async function ensureComplaintInScope(db: Database, userId: string, complaintId: string) {
  const scope = await complaintScopeCondition(db, userId);
  if (!scope) return;
  const [allowed] = await db
    .select({ id: complaints.id })
    .from(complaints)
    .where(and(eq(complaints.id, complaintId), scope))
    .limit(1);
  if (!allowed) {
    throw new TRPCError({ code: "FORBIDDEN", message: "Complaint is outside your scope" });
  }
}

export const complaintsRouter = router({
  create: protectedProcedure
    .input(
      z.object({
        category: categorySchema,
        body: z.string().trim().min(20).max(2000),
        deviceId: z.string().trim().max(100).optional(),
        attachments: z.array(attachmentSchema).max(3).default([]),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      checkRateLimits(ctx.session.user.id, input.deviceId, input.body);

      const [profile] = await ctx.db
        .select({ id: studentProfiles.id })
        .from(studentProfiles)
        .where(eq(studentProfiles.userId, ctx.session.user.id))
        .limit(1);

      const allocation = profile
        ? (
            await ctx.db
              .select({
                hostelId: allocations.hostelId,
                roomId: allocations.roomId,
              })
              .from(allocations)
              .where(and(eq(allocations.studentId, profile.id), isNull(allocations.endDate)))
              .limit(1)
          )[0]
        : undefined;

      const identified = input.category === "maintenance";
      if (identified && !allocation) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: "Maintenance requests need an active hostel allocation",
        });
      }

      const code = trackingCode();
      const [complaint] = await ctx.db
        .insert(complaints)
        .values({
          category: input.category,
          body: input.body,
          hostelId: allocation?.hostelId ?? null,
          roomId: identified ? allocation!.roomId : null,
          authorId: identified ? ctx.session.user.id : null,
        })
        .returning();

      try {
        if (input.attachments.length > 0) {
          await ctx.db.insert(complaintAttachments).values(
            input.attachments.map((attachment) => ({
              complaintId: complaint!.id,
              fileUrl: attachment.fileUrl,
              fileName: attachment.fileName,
              mimeType: attachment.mimeType,
              sizeBytes: attachment.sizeBytes,
            })),
          );
        }
        await ctx.db.insert(complaintTrackingCodes).values({
          complaintId: complaint!.id,
          code,
        });
      } catch (err) {
        await ctx.db.delete(complaints).where(eq(complaints.id, complaint!.id)).catch(() => {});
        throw err;
      }

      if (!complaint) {
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Could not save complaint" });
      }

      await audit(ctx.db, null, "complaint.create", "complaint", complaint.id, {
        category: complaint.category,
        identified,
      });

      // Routing decides notifications only (D-77/D-84). The payload never names the author.
      const hostelScope = { hostelId: complaint.hostelId };
      const recipients =
        complaint.category === "mess"
          ? [
              ...(await usersWithRoles(ctx.db, ["mess_manager"], {
                messId: (await getAssignedMess(ctx.db, ctx.session.user.id))?.id,
              })),
              ...(await usersWithRoles(ctx.db, ["rector"], hostelScope)),
            ]
          : await usersWithRoles(ctx.db, ["warden", "rector"], hostelScope);
      await notify(ctx.db, recipients, {
        category: "complaint",
        title: identified ? "New maintenance request" : `New ${complaint.category} complaint`,
        body: complaint.body.slice(0, 140),
        link: "/complaints",
      });

      return {
        code,
        status: complaint.status,
        identified,
        message: identified
          ? "Maintenance request submitted with your room attached."
          : "Anonymous complaint submitted. Save the tracking code.",
      };
    }),

  track: publicProcedure
    .input(z.object({ code: z.string().trim().min(6).max(20) }))
    .query(async ({ ctx, input }) => {
      const code = input.code.toUpperCase();
      const [row] = await ctx.db
        .select({
          id: complaints.id,
          category: complaints.category,
          body: complaints.body,
          status: complaints.status,
          createdAt: complaints.createdAt,
          closedAt: complaints.closedAt,
          closeReason: complaints.closeReason,
          roomNumber: rooms.number,
          hostelCode: hostels.code,
          roomId: complaints.roomId,
        })
        .from(complaintTrackingCodes)
        .innerJoin(complaints, eq(complaintTrackingCodes.complaintId, complaints.id))
        .leftJoin(rooms, eq(complaints.roomId, rooms.id))
        .leftJoin(hostels, eq(complaints.hostelId, hostels.id))
        .where(eq(complaintTrackingCodes.code, code))
        .limit(1);

      if (!row) throw new TRPCError({ code: "NOT_FOUND", message: "Tracking code not found" });

      const [replies, attachments] = await Promise.all([
        ctx.db
          .select({
            id: complaintReplies.id,
            body: complaintReplies.body,
            createdAt: complaintReplies.createdAt,
          })
          .from(complaintReplies)
          .where(eq(complaintReplies.complaintId, row.id))
          .orderBy(complaintReplies.createdAt),
        complaintAttachmentsFor(ctx.db, [row.id]),
      ]);

      const { id: _id, ...view } = row;
      return { ...view, replies, attachments };
    }),

  list: roleProcedure(...STAFF_ROLES)
    .input(
      z.object({
        category: categorySchema.optional(),
        status: statusSchema.optional(),
        fromDate: dateSchema.optional(),
        toDate: dateSchema.optional(),
      }),
    )
    .query(async ({ ctx, input }) => {
      const conditions: SQL[] = [];
      const scope = await complaintScopeCondition(ctx.db, ctx.session.user.id);
      if (scope) conditions.push(scope);
      if (input.category) conditions.push(eq(complaints.category, input.category));
      if (input.status) conditions.push(eq(complaints.status, input.status));
      if (input.fromDate) {
        conditions.push(gte(complaints.createdAt, new Date(`${input.fromDate}T00:00:00+05:30`)));
      }
      if (input.toDate) {
        conditions.push(
          lte(complaints.createdAt, new Date(`${input.toDate}T23:59:59.999+05:30`)),
        );
      }

      const rows = await ctx.db
        .select({
          id: complaints.id,
          category: complaints.category,
          body: complaints.body,
          status: complaints.status,
          hostelCode: hostels.code,
          roomNumber: rooms.number,
          authorName: user.name,
          createdAt: complaints.createdAt,
          closedAt: complaints.closedAt,
          closeReason: complaints.closeReason,
        })
        .from(complaints)
        .leftJoin(hostels, eq(complaints.hostelId, hostels.id))
        .leftJoin(rooms, eq(complaints.roomId, rooms.id))
        .leftJoin(user, eq(complaints.authorId, user.id))
        .where(conditions.length ? and(...conditions) : undefined)
        .orderBy(desc(complaints.createdAt))
        .limit(300);

      const attachments = await complaintAttachmentsFor(
        ctx.db,
        rows.map((row) => row.id),
      );
      return rows.map((row) => ({
        ...row,
        identified: Boolean(row.authorName),
        attachments: attachments.filter((attachment) => attachment.complaintId === row.id),
      }));
    }),

  detail: roleProcedure(...STAFF_ROLES)
    .input(z.object({ complaintId: z.string().uuid() }))
    .query(async ({ ctx, input }) => {
      const [row] = await ctx.db
        .select({
          id: complaints.id,
          category: complaints.category,
          body: complaints.body,
          status: complaints.status,
          hostelCode: hostels.code,
          roomNumber: rooms.number,
          authorName: user.name,
          createdAt: complaints.createdAt,
          closedAt: complaints.closedAt,
          closeReason: complaints.closeReason,
        })
        .from(complaints)
        .leftJoin(hostels, eq(complaints.hostelId, hostels.id))
        .leftJoin(rooms, eq(complaints.roomId, rooms.id))
        .leftJoin(user, eq(complaints.authorId, user.id))
        .where(eq(complaints.id, input.complaintId))
        .limit(1);
      if (!row) throw new TRPCError({ code: "NOT_FOUND" });
      await ensureComplaintInScope(ctx.db, ctx.session.user.id, row.id);

      const [replies, attachments] = await Promise.all([
        ctx.db
          .select({
            id: complaintReplies.id,
            body: complaintReplies.body,
            createdAt: complaintReplies.createdAt,
            authorName: user.name,
          })
          .from(complaintReplies)
          .leftJoin(user, eq(complaintReplies.authorId, user.id))
          .where(eq(complaintReplies.complaintId, row.id))
          .orderBy(complaintReplies.createdAt),
        complaintAttachmentsFor(ctx.db, [row.id]),
      ]);

      return {
        ...row,
        identified: Boolean(row.authorName),
        replies,
        attachments,
      };
    }),

  reply: roleProcedure(...STAFF_ROLES)
    .input(z.object({ complaintId: z.string().uuid(), body: z.string().trim().min(2).max(2000) }))
    .mutation(async ({ ctx, input }) => {
      const [complaint] = await ctx.db
        .select()
        .from(complaints)
        .where(eq(complaints.id, input.complaintId))
        .limit(1);
      if (!complaint) throw new TRPCError({ code: "NOT_FOUND" });
      await ensureComplaintInScope(ctx.db, ctx.session.user.id, complaint.id);
      if (complaint.status === "closed") {
        throw new TRPCError({ code: "CONFLICT", message: "Complaint is closed" });
      }

      const [reply] = await ctx.db
        .insert(complaintReplies)
        .values({
          complaintId: complaint.id,
          authorId: ctx.session.user.id,
          body: input.body,
        })
        .returning();

      if (complaint.status === "open") {
        await ctx.db
          .update(complaints)
          .set({ status: "in_progress" })
          .where(eq(complaints.id, complaint.id));
      }
      await audit(ctx.db, ctx.session.user.id, "complaint.reply", "complaint", complaint.id);
      // Only identified maintenance requests have an author to tell (D-80).
      if (complaint.authorId) {
        await notify(ctx.db, [complaint.authorId], {
          category: "complaint",
          title: "Reply on your maintenance request",
          body: input.body.slice(0, 140),
          link: "/complaints",
        });
      }
      return reply;
    }),

  updateStatus: roleProcedure(...STAFF_ROLES)
    .input(
      z.object({
        complaintId: z.string().uuid(),
        status: statusSchema,
        closeReason: z.string().trim().max(500).optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const [complaint] = await ctx.db
        .select()
        .from(complaints)
        .where(eq(complaints.id, input.complaintId))
        .limit(1);
      if (!complaint) throw new TRPCError({ code: "NOT_FOUND" });
      await ensureComplaintInScope(ctx.db, ctx.session.user.id, complaint.id);

      const [row] = await ctx.db
        .update(complaints)
        .set({
          status: input.status,
          closedAt: input.status === "closed" ? new Date() : null,
          closeReason: input.status === "closed" ? input.closeReason ?? null : null,
        })
        .where(eq(complaints.id, complaint.id))
        .returning();
      await audit(ctx.db, ctx.session.user.id, "complaint.status", "complaint", complaint.id, {
        status: input.status,
      });
      return row!;
    }),

  feedbackCreate: protectedProcedure
    .input(
      z.object({
        target: z.enum(["mess", "hostel_service"]),
        messId: z.string().uuid().optional(),
        meal: z.enum(["breakfast", "lunch", "dinner"]).optional(),
        rating: z.number().int().min(1).max(5),
        comment: z.string().trim().max(1000).optional().or(z.literal("")),
        date: dateSchema.optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const profile = await requireStudentProfile(ctx.db, ctx.session.user.id);
      const date = input.date ?? todayISO();
      if (date > todayISO()) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Future feedback is not allowed" });
      }

      let messId: string | null = null;
      let meal: "breakfast" | "lunch" | "dinner" | null = null;
      if (input.target === "mess") {
        if (!input.meal) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "Choose a meal" });
        }
        const assigned = await getAssignedMess(ctx.db, ctx.session.user.id);
        if (!assigned) {
          throw new TRPCError({
            code: "PRECONDITION_FAILED",
            message: "You do not have an assigned mess",
          });
        }
        if (input.messId && input.messId !== assigned.id) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "That is not your mess" });
        }
        messId = assigned.id;
        meal = input.meal;
      } else if (input.meal || input.messId) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Hostel service feedback does not take a mess or meal",
        });
      }

      const conditions = [
        eq(feedback.studentId, profile.id),
        eq(feedback.target, input.target),
        eq(feedback.date, date),
      ];
      if (messId) conditions.push(eq(feedback.messId, messId));
      if (meal) conditions.push(eq(feedback.meal, meal));
      if (!meal) conditions.push(isNull(feedback.meal));

      const [existing] = await ctx.db
        .select({ id: feedback.id })
        .from(feedback)
        .where(and(...conditions))
        .limit(1);
      if (existing) {
        throw new TRPCError({
          code: "CONFLICT",
          message: "Feedback for this meal/day already exists",
        });
      }

      const [row] = await ctx.db
        .insert(feedback)
        .values({
          studentId: profile.id,
          target: input.target,
          messId,
          meal,
          rating: input.rating,
          comment: input.comment ? input.comment : null,
          date,
        })
        .returning();

      await audit(ctx.db, ctx.session.user.id, "feedback.create", "feedback", row!.id, {
        target: input.target,
        rating: input.rating,
      });
      return row!;
    }),

  feedbackMine: protectedProcedure.query(async ({ ctx }) => {
    const profile = await requireStudentProfile(ctx.db, ctx.session.user.id);
    return ctx.db
      .select({
        id: feedback.id,
        target: feedback.target,
        meal: feedback.meal,
        rating: feedback.rating,
        comment: feedback.comment,
        date: feedback.date,
        createdAt: feedback.createdAt,
        messName: messes.name,
      })
      .from(feedback)
      .leftJoin(messes, eq(feedback.messId, messes.id))
      .where(eq(feedback.studentId, profile.id))
      .orderBy(desc(feedback.date), desc(feedback.createdAt))
      .limit(100);
  }),

  feedbackList: roleProcedure("mess_manager", "rector", "administrator")
    .input(z.object({ target: z.enum(["mess", "hostel_service"]).optional() }))
    .query(async ({ ctx, input }) => {
      const roles = await roleList(ctx.db, ctx.session.user.id);
      const isMessManager = roles.some((row) => row.role === "mess_manager");
      const isAdmin = roles.some((row) => row.role === "administrator");
      const messIds = roles
        .filter((row) => row.role === "mess_manager")
        .map((row) => row.messId)
        .filter((id): id is string => Boolean(id));

      const conditions: SQL[] = [];
      if (input.target) conditions.push(eq(feedback.target, input.target));
      if (isMessManager && !isAdmin && messIds.length > 0) {
        conditions.push(inArray(feedback.messId, messIds));
      }

      return ctx.db
        .select({
          id: feedback.id,
          target: feedback.target,
          meal: feedback.meal,
          rating: feedback.rating,
          comment: feedback.comment,
          date: feedback.date,
          messName: messes.name,
        })
        .from(feedback)
        .leftJoin(messes, eq(feedback.messId, messes.id))
        .where(conditions.length ? and(...conditions) : undefined)
        .orderBy(desc(feedback.date), desc(feedback.createdAt))
        .limit(200);
    }),
});
