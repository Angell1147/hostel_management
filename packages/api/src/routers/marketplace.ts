import { TRPCError } from "@trpc/server";
import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  isNull,
  lte,
  ne,
  or,
  type SQL,
} from "drizzle-orm";
import { z } from "zod";
import type { Database } from "@hostel/db";
import {
  allocations,
  chatMessages,
  chatThreads,
  hostels,
  listingImages,
  listings,
  notifications,
  studentProfiles,
  user,
} from "@hostel/db/schema";
import { protectedProcedure, roleProcedure, router } from "../trpc";
import { audit, hostelTypeForGender, requireStudentProfile, todayISO } from "../lib/helpers";
import { notify } from "../lib/notify";

const categorySchema = z.enum(["furniture", "electronics", "books", "other"]);
const ownerStatusSchema = z.enum(["available", "reserved", "sold"]);
const imageSchema = z.string().trim().url().max(1000);
const titleSchema = z.string().trim().min(3).max(120);
const descriptionSchema = z.string().trim().min(3).max(2000);
const priceSchema = z.coerce.number().finite().min(0).max(10_000_000);

const LISTING_DAYS = 30;

async function activeAllocationFor(db: Database, userId: string) {
  const [row] = await db
    .select({
      hostelId: allocations.hostelId,
      hostelCode: hostels.code,
      hostelName: hostels.name,
      hostelType: hostels.type,
    })
    .from(studentProfiles)
    .innerJoin(allocations, eq(allocations.studentId, studentProfiles.id))
    .innerJoin(hostels, eq(allocations.hostelId, hostels.id))
    .where(
      and(
        eq(studentProfiles.userId, userId),
        or(isNull(allocations.endDate), gte(allocations.endDate, todayISO())),
      ),
    )
    .orderBy(desc(allocations.startDate))
    .limit(1);
  return row ?? null;
}

async function listingWithHostel(db: Database, listingId: string) {
  const [row] = await db
    .select({
      id: listings.id,
      sellerId: listings.sellerId,
      title: listings.title,
      category: listings.category,
      description: listings.description,
      price: listings.price,
      status: listings.status,
      hostelId: listings.hostelId,
      expiresAt: listings.expiresAt,
      createdAt: listings.createdAt,
      hostelCode: hostels.code,
      hostelName: hostels.name,
      hostelType: hostels.type,
      sellerName: user.name,
    })
    .from(listings)
    .innerJoin(hostels, eq(listings.hostelId, hostels.id))
    .leftJoin(user, eq(listings.sellerId, user.id))
    .where(eq(listings.id, listingId))
    .limit(1);
  return row ?? null;
}

async function imagesFor(db: Database, listingIds: string[]) {
  if (listingIds.length === 0) return [];
  return db
    .select()
    .from(listingImages)
    .where(inArray(listingImages.listingId, listingIds))
    .orderBy(asc(listingImages.position), asc(listingImages.id));
}

function firstImageMap(
  images: Array<typeof listingImages.$inferSelect>,
) {
  const map = new Map<string, { url: string; count: number }>();
  for (const image of images) {
    const current = map.get(image.listingId);
    if (current) {
      current.count += 1;
    } else {
      map.set(image.listingId, { url: image.url, count: 1 });
    }
  }
  return map;
}

function expired(expiresAt: Date, now = new Date()) {
  return expiresAt <= now;
}

async function threadForUser(db: Database, userId: string, threadId: string) {
  const [row] = await db
    .select({
      id: chatThreads.id,
      listingId: chatThreads.listingId,
      buyerId: chatThreads.buyerId,
      sellerId: chatThreads.sellerId,
      createdAt: chatThreads.createdAt,
      listingTitle: listings.title,
      listingStatus: listings.status,
      listingExpiresAt: listings.expiresAt,
      hostelCode: hostels.code,
    })
    .from(chatThreads)
    .innerJoin(listings, eq(chatThreads.listingId, listings.id))
    .innerJoin(hostels, eq(listings.hostelId, hostels.id))
    .where(
      and(
        eq(chatThreads.id, threadId),
        or(eq(chatThreads.buyerId, userId), eq(chatThreads.sellerId, userId)),
      ),
    )
    .limit(1);
  if (!row) throw new TRPCError({ code: "NOT_FOUND", message: "Chat thread not found" });
  return row;
}

export const marketplaceRouter = router({
  list: roleProcedure("student")
    .input(
      z.object({
        category: categorySchema.optional(),
        hostelId: z.string().uuid().optional(),
        minPrice: z.coerce.number().finite().min(0).optional(),
        maxPrice: z.coerce.number().finite().min(0).optional(),
        q: z.string().trim().max(100).optional(),
      }),
    )
    .query(async ({ ctx, input }) => {
      const profile = await requireStudentProfile(ctx.db, ctx.session.user.id);
      if (
        input.minPrice !== undefined &&
        input.maxPrice !== undefined &&
        input.minPrice > input.maxPrice
      ) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Minimum price cannot exceed maximum price",
        });
      }

      const conditions: SQL[] = [
        eq(hostels.type, hostelTypeForGender(profile.gender)),
        inArray(listings.status, ["available", "reserved"]),
        gte(listings.expiresAt, new Date()),
      ];
      if (input.category) conditions.push(eq(listings.category, input.category));
      if (input.hostelId) conditions.push(eq(listings.hostelId, input.hostelId));
      if (input.minPrice !== undefined) {
        conditions.push(gte(listings.price, String(input.minPrice)));
      }
      if (input.maxPrice !== undefined) {
        conditions.push(lte(listings.price, String(input.maxPrice)));
      }
      if (input.q) {
        conditions.push(
          or(
            ilike(listings.title, `%${input.q}%`),
            ilike(listings.description, `%${input.q}%`),
          )!,
        );
      }

      const rows = await ctx.db
        .select({
          id: listings.id,
          sellerId: listings.sellerId,
          title: listings.title,
          category: listings.category,
          description: listings.description,
          price: listings.price,
          status: listings.status,
          hostelId: listings.hostelId,
          expiresAt: listings.expiresAt,
          createdAt: listings.createdAt,
          hostelCode: hostels.code,
          hostelName: hostels.name,
          sellerName: user.name,
        })
        .from(listings)
        .innerJoin(hostels, eq(listings.hostelId, hostels.id))
        .leftJoin(user, eq(listings.sellerId, user.id))
        .where(and(...conditions))
        .orderBy(desc(listings.createdAt))
        .limit(200);

      const images = firstImageMap(await imagesFor(ctx.db, rows.map((row) => row.id)));
      return rows.map((row) => ({
        ...row,
        isMine: row.sellerId === ctx.session.user.id,
        imageUrl: images.get(row.id)?.url ?? null,
        imageCount: images.get(row.id)?.count ?? 0,
      }));
    }),

  mine: roleProcedure("student").query(async ({ ctx }) => {
    const rows = await ctx.db
      .select({
        id: listings.id,
        title: listings.title,
        category: listings.category,
        description: listings.description,
        price: listings.price,
        status: listings.status,
        hostelId: listings.hostelId,
        expiresAt: listings.expiresAt,
        createdAt: listings.createdAt,
        hostelCode: hostels.code,
        hostelName: hostels.name,
      })
      .from(listings)
      .innerJoin(hostels, eq(listings.hostelId, hostels.id))
      .where(eq(listings.sellerId, ctx.session.user.id))
      .orderBy(desc(listings.createdAt))
      .limit(200);

    const images = firstImageMap(await imagesFor(ctx.db, rows.map((row) => row.id)));
    return rows.map((row) => ({
      ...row,
      expired: expired(row.expiresAt),
      imageUrl: images.get(row.id)?.url ?? null,
      imageCount: images.get(row.id)?.count ?? 0,
    }));
  }),

  detail: roleProcedure("student")
    .input(z.object({ listingId: z.string().uuid() }))
    .query(async ({ ctx, input }) => {
      const profile = await requireStudentProfile(ctx.db, ctx.session.user.id);
      const listing = await listingWithHostel(ctx.db, input.listingId);
      if (!listing) throw new TRPCError({ code: "NOT_FOUND" });

      const isMine = listing.sellerId === ctx.session.user.id;
      if (listing.hostelType !== hostelTypeForGender(profile.gender)) {
        throw new TRPCError({ code: "NOT_FOUND" });
      }
      if (listing.status === "removed" && !isMine) {
        throw new TRPCError({ code: "NOT_FOUND" });
      }

      const [images, thread] = await Promise.all([
        imagesFor(ctx.db, [listing.id]),
        isMine
          ? Promise.resolve([])
          : ctx.db
              .select({ id: chatThreads.id })
              .from(chatThreads)
              .where(
                and(
                  eq(chatThreads.listingId, listing.id),
                  eq(chatThreads.buyerId, ctx.session.user.id),
                  eq(chatThreads.sellerId, listing.sellerId),
                ),
              )
              .limit(1),
      ]);

      return {
        ...listing,
        isMine,
        expired: expired(listing.expiresAt),
        images,
        threadId: thread[0]?.id ?? null,
      };
    }),

  create: roleProcedure("student")
    .input(
      z.object({
        title: titleSchema,
        category: categorySchema,
        description: descriptionSchema,
        price: priceSchema,
        images: z.array(imageSchema).min(1).max(6),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      await requireStudentProfile(ctx.db, ctx.session.user.id);
      const allocation = await activeAllocationFor(ctx.db, ctx.session.user.id);
      if (!allocation) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: "An active hostel allocation is required to post a listing",
        });
      }

      const listing = await ctx.db.transaction(async (tx) => {
        const [row] = await tx
          .insert(listings)
          .values({
            sellerId: ctx.session.user.id,
            title: input.title,
            category: input.category,
            description: input.description,
            price: input.price.toFixed(2),
            hostelId: allocation.hostelId,
            expiresAt: new Date(Date.now() + LISTING_DAYS * 24 * 3600_000),
          })
          .returning();
        await tx.insert(listingImages).values(
          input.images.map((url, position) => ({
            listingId: row!.id,
            url,
            position,
          })),
        );
        return row!;
      });

      await audit(ctx.db, ctx.session.user.id, "listing.create", "listing", listing.id, {
        category: listing.category,
        price: listing.price,
      });
      return listing;
    }),

  updateMine: roleProcedure("student")
    .input(
      z.object({
        listingId: z.string().uuid(),
        title: titleSchema.optional(),
        category: categorySchema.optional(),
        description: descriptionSchema.optional(),
        price: priceSchema.optional(),
        status: ownerStatusSchema.optional(),
        images: z.array(imageSchema).min(1).max(6).optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const [existing] = await ctx.db
        .select()
        .from(listings)
        .where(
          and(
            eq(listings.id, input.listingId),
            eq(listings.sellerId, ctx.session.user.id),
          ),
        )
        .limit(1);
      if (!existing) throw new TRPCError({ code: "NOT_FOUND" });
      if (existing.status === "removed") {
        throw new TRPCError({ code: "CONFLICT", message: "Removed listings cannot be edited" });
      }

      const updated = await ctx.db.transaction(async (tx) => {
        const [row] = await tx
          .update(listings)
          .set({
            title: input.title ?? existing.title,
            category: input.category ?? existing.category,
            description: input.description ?? existing.description,
            price: input.price !== undefined ? input.price.toFixed(2) : existing.price,
            status: input.status ?? existing.status,
          })
          .where(eq(listings.id, existing.id))
          .returning();
        if (input.images) {
          await tx.delete(listingImages).where(eq(listingImages.listingId, existing.id));
          await tx.insert(listingImages).values(
            input.images.map((url, position) => ({
              listingId: existing.id,
              url,
              position,
            })),
          );
        }
        return row!;
      });

      await audit(ctx.db, ctx.session.user.id, "listing.update", "listing", existing.id, {
        status: updated.status,
      });
      return updated;
    }),

  removeMine: roleProcedure("student")
    .input(z.object({ listingId: z.string().uuid() }))
    .mutation(async ({ ctx, input }) => {
      const [existing] = await ctx.db
        .select()
        .from(listings)
        .where(
          and(
            eq(listings.id, input.listingId),
            eq(listings.sellerId, ctx.session.user.id),
          ),
        )
        .limit(1);
      if (!existing) throw new TRPCError({ code: "NOT_FOUND" });

      const [row] = await ctx.db
        .update(listings)
        .set({ status: "removed" })
        .where(eq(listings.id, existing.id))
        .returning();
      await audit(ctx.db, ctx.session.user.id, "listing.remove", "listing", existing.id);
      return row!;
    }),

  renew: roleProcedure("student")
    .input(z.object({ listingId: z.string().uuid() }))
    .mutation(async ({ ctx, input }) => {
      const [existing] = await ctx.db
        .select()
        .from(listings)
        .where(
          and(
            eq(listings.id, input.listingId),
            eq(listings.sellerId, ctx.session.user.id),
          ),
        )
        .limit(1);
      if (!existing) throw new TRPCError({ code: "NOT_FOUND" });
      if (existing.status === "removed") {
        throw new TRPCError({ code: "CONFLICT", message: "Removed listings cannot be renewed" });
      }
      if (existing.status === "sold") {
        throw new TRPCError({ code: "CONFLICT", message: "Sold listings cannot be renewed" });
      }

      const [row] = await ctx.db
        .update(listings)
        .set({ expiresAt: new Date(Date.now() + LISTING_DAYS * 24 * 3600_000) })
        .where(eq(listings.id, existing.id))
        .returning();
      await audit(ctx.db, ctx.session.user.id, "listing.renew", "listing", existing.id);
      return row!;
    }),

  threads: roleProcedure("student").query(async ({ ctx }) => {
    const userId = ctx.session.user.id;
    const rows = await ctx.db
      .select({
        id: chatThreads.id,
        listingId: chatThreads.listingId,
        buyerId: chatThreads.buyerId,
        sellerId: chatThreads.sellerId,
        createdAt: chatThreads.createdAt,
        listingTitle: listings.title,
        listingStatus: listings.status,
        listingExpiresAt: listings.expiresAt,
        hostelCode: hostels.code,
      })
      .from(chatThreads)
      .innerJoin(listings, eq(chatThreads.listingId, listings.id))
      .innerJoin(hostels, eq(listings.hostelId, hostels.id))
      .where(or(eq(chatThreads.buyerId, userId), eq(chatThreads.sellerId, userId)))
      .limit(200);

    const threadIds = rows.map((row) => row.id);
    const listingIds = [...new Set(rows.map((row) => row.listingId))];
    const userIds = [...new Set(rows.flatMap((row) => [row.buyerId, row.sellerId]))];

    const [messageRows, unreadRows, imageRows, userRows] = await Promise.all([
      threadIds.length
        ? ctx.db
            .select({
              threadId: chatMessages.threadId,
              body: chatMessages.body,
              imageUrl: chatMessages.imageUrl,
              senderId: chatMessages.senderId,
              createdAt: chatMessages.createdAt,
            })
            .from(chatMessages)
            .where(inArray(chatMessages.threadId, threadIds))
            .orderBy(desc(chatMessages.createdAt))
        : [],
      threadIds.length
        ? ctx.db
            .select({ threadId: chatMessages.threadId, total: count() })
            .from(chatMessages)
            .where(
              and(
                inArray(chatMessages.threadId, threadIds),
                ne(chatMessages.senderId, userId),
                isNull(chatMessages.readAt),
              ),
            )
            .groupBy(chatMessages.threadId)
        : [],
      imagesFor(ctx.db, listingIds),
      userIds.length
        ? ctx.db
            .select({ id: user.id, name: user.name })
            .from(user)
            .where(inArray(user.id, userIds))
        : [],
    ]);

    const lastByThread = new Map<string, (typeof messageRows)[number]>();
    for (const message of messageRows) {
      if (!lastByThread.has(message.threadId)) lastByThread.set(message.threadId, message);
    }
    const unreadByThread = new Map(unreadRows.map((row) => [row.threadId, Number(row.total)]));
    const images = firstImageMap(imageRows);
    const userMap = new Map(userRows.map((row) => [row.id, row.name]));

    return rows
      .map((row) => {
        const otherId = row.buyerId === userId ? row.sellerId : row.buyerId;
        const last = lastByThread.get(row.id);
        const listingExpired = expired(row.listingExpiresAt);
        return {
          ...row,
          otherId,
          otherName: userMap.get(otherId) ?? "Student",
          imageUrl: images.get(row.listingId)?.url ?? null,
          unread: unreadByThread.get(row.id) ?? 0,
          lastMessage: last?.body ?? (last?.imageUrl ? "Photo" : null),
          lastMessageAt: last?.createdAt ?? null,
          listingExpired,
          updatedAt: last?.createdAt ?? row.createdAt,
          chatOpen: row.listingStatus !== "removed" && !listingExpired,
        };
      })
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  }),

  openThread: roleProcedure("student")
    .input(z.object({ listingId: z.string().uuid() }))
    .mutation(async ({ ctx, input }) => {
      const profile = await requireStudentProfile(ctx.db, ctx.session.user.id);
      const listing = await listingWithHostel(ctx.db, input.listingId);
      if (!listing) throw new TRPCError({ code: "NOT_FOUND" });
      if (listing.hostelType !== hostelTypeForGender(profile.gender)) {
        throw new TRPCError({ code: "NOT_FOUND" });
      }
      if (listing.status === "removed") throw new TRPCError({ code: "NOT_FOUND" });
      if (listing.sellerId === ctx.session.user.id) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "You cannot chat with yourself" });
      }

      const [existing] = await ctx.db
        .select({ id: chatThreads.id })
        .from(chatThreads)
        .where(
          and(
            eq(chatThreads.listingId, listing.id),
            eq(chatThreads.buyerId, ctx.session.user.id),
            eq(chatThreads.sellerId, listing.sellerId),
          ),
        )
        .limit(1);
      if (existing) return existing;

      const [thread] = await ctx.db
        .insert(chatThreads)
        .values({
          listingId: listing.id,
          buyerId: ctx.session.user.id,
          sellerId: listing.sellerId,
        })
        .returning({ id: chatThreads.id });
      return thread!;
    }),

  messages: roleProcedure("student")
    .input(z.object({ threadId: z.string().uuid() }))
    .query(async ({ ctx, input }) => {
      const thread = await threadForUser(ctx.db, ctx.session.user.id, input.threadId);
      const rows = await ctx.db
        .select({
          id: chatMessages.id,
          senderId: chatMessages.senderId,
          body: chatMessages.body,
          imageUrl: chatMessages.imageUrl,
          readAt: chatMessages.readAt,
          createdAt: chatMessages.createdAt,
        })
        .from(chatMessages)
        .where(eq(chatMessages.threadId, thread.id))
        .orderBy(asc(chatMessages.createdAt))
        .limit(500);

      const senderIds = [...new Set(rows.map((row) => row.senderId))];
      const senders = senderIds.length
        ? await ctx.db
            .select({ id: user.id, name: user.name })
            .from(user)
            .where(inArray(user.id, senderIds))
        : [];
      const senderMap = new Map(senders.map((row) => [row.id, row.name]));
      const otherId = thread.buyerId === ctx.session.user.id ? thread.sellerId : thread.buyerId;
      const [other] = await ctx.db
        .select({ name: user.name })
        .from(user)
        .where(eq(user.id, otherId))
        .limit(1);

      return {
        thread: {
          ...thread,
          otherId,
          otherName: other?.name ?? "Student",
          listingExpired: expired(thread.listingExpiresAt),
          chatOpen: thread.listingStatus !== "removed" && !expired(thread.listingExpiresAt),
        },
        messages: rows.map((row) => ({
          ...row,
          senderName: senderMap.get(row.senderId) ?? "Student",
          mine: row.senderId === ctx.session.user.id,
        })),
      };
    }),

  markThreadRead: roleProcedure("student")
    .input(z.object({ threadId: z.string().uuid() }))
    .mutation(async ({ ctx, input }) => {
      const thread = await threadForUser(ctx.db, ctx.session.user.id, input.threadId);
      await ctx.db
        .update(chatMessages)
        .set({ readAt: new Date() })
        .where(
          and(
            eq(chatMessages.threadId, thread.id),
            ne(chatMessages.senderId, ctx.session.user.id),
            isNull(chatMessages.readAt),
          ),
        );
      return { ok: true };
    }),

  sendMessage: roleProcedure("student")
    .input(
      z.object({
        threadId: z.string().uuid(),
        body: z.string().trim().max(2000).optional(),
        imageUrl: z.string().trim().url().max(1000).optional().or(z.literal("")),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const thread = await threadForUser(ctx.db, ctx.session.user.id, input.threadId);
      const body = input.body?.trim() ? input.body.trim() : null;
      const imageUrl = input.imageUrl?.trim() ? input.imageUrl.trim() : null;
      if (!body && !imageUrl) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Write a message or attach a photo" });
      }

      const [row] = await ctx.db
        .insert(chatMessages)
        .values({
          threadId: thread.id,
          senderId: ctx.session.user.id,
          body,
          imageUrl,
        })
        .returning();

      // One unread notification per thread at a time, so a busy chat doesn't flood the bell.
      const recipient = thread.buyerId === ctx.session.user.id ? thread.sellerId : thread.buyerId;
      const link = `/marketplace/chats/${thread.id}`;
      const [pending] = await ctx.db
        .select({ id: notifications.id })
        .from(notifications)
        .where(
          and(
            eq(notifications.userId, recipient),
            eq(notifications.link, link),
            isNull(notifications.readAt),
          ),
        )
        .limit(1);
      if (!pending) {
        await notify(ctx.db, [recipient], {
          category: "marketplace",
          title: `New message about “${thread.listingTitle}”`,
          body: body ? body.slice(0, 140) : "Sent a photo",
          link,
        });
      }
      return row!;
    }),

  unreadCount: roleProcedure("student").query(async ({ ctx }) => {
    const userId = ctx.session.user.id;
    const [row] = await ctx.db
      .select({ total: count() })
      .from(chatMessages)
      .innerJoin(chatThreads, eq(chatMessages.threadId, chatThreads.id))
      .where(
        and(
          or(eq(chatThreads.buyerId, userId), eq(chatThreads.sellerId, userId)),
          ne(chatMessages.senderId, userId),
          isNull(chatMessages.readAt),
        ),
      );
    return Number(row?.total ?? 0);
  }),

  adminList: roleProcedure("administrator").query(async ({ ctx }) => {
    const rows = await ctx.db
      .select({
        id: listings.id,
        sellerId: listings.sellerId,
        title: listings.title,
        category: listings.category,
        description: listings.description,
        price: listings.price,
        status: listings.status,
        expiresAt: listings.expiresAt,
        createdAt: listings.createdAt,
        hostelCode: hostels.code,
        hostelName: hostels.name,
        sellerName: user.name,
      })
      .from(listings)
      .innerJoin(hostels, eq(listings.hostelId, hostels.id))
      .leftJoin(user, eq(listings.sellerId, user.id))
      .orderBy(desc(listings.createdAt))
      .limit(500);
    const images = firstImageMap(await imagesFor(ctx.db, rows.map((row) => row.id)));
    return rows.map((row) => ({
      ...row,
      expired: expired(row.expiresAt),
      imageUrl: images.get(row.id)?.url ?? null,
      imageCount: images.get(row.id)?.count ?? 0,
    }));
  }),

  takedown: roleProcedure("administrator")
    .input(
      z.object({
        listingId: z.string().uuid(),
        reason: z.string().trim().max(500).optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const [existing] = await ctx.db
        .select({ id: listings.id })
        .from(listings)
        .where(eq(listings.id, input.listingId))
        .limit(1);
      if (!existing) throw new TRPCError({ code: "NOT_FOUND" });

      const [row] = await ctx.db
        .update(listings)
        .set({ status: "removed" })
        .where(eq(listings.id, existing.id))
        .returning();
      await audit(ctx.db, ctx.session.user.id, "listing.takedown", "listing", existing.id, {
        reason: input.reason ?? null,
      });
      return row!;
    }),
});
