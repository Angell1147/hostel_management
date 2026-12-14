import { TRPCError } from "@trpc/server";
import { and, asc, count, eq, gt, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import {
  allotmentOffers,
  allocations,
  beds,
  floors,
  hostelTypeEnum,
  hostels,
  rooms,
  studentProfiles,
  user,
} from "@hostel/db/schema";
import { roleProcedure, router } from "../trpc";
import { audit } from "../lib/helpers";

const STRUCTURE_ROLES = ["rector", "administrator", "allocator", "warden"] as const;

export const structureRouter = router({
  tree: roleProcedure(...STRUCTURE_ROLES).query(async ({ ctx }) => {
    const [hostelRows, floorRows, roomRows, bedCounts] = await Promise.all([
      ctx.db.select().from(hostels).orderBy(asc(hostels.code)),
      ctx.db.select().from(floors).orderBy(asc(floors.hostelId), asc(floors.number)),
      ctx.db.select().from(rooms).orderBy(asc(rooms.hostelId), asc(rooms.number)),
      ctx.db
        .select({
          roomId: beds.roomId,
          total: count(),
          occupied:
            sql<number>`count(*) filter (where ${beds.isOccupied} = true)`.mapWith(Number),
        })
        .from(beds)
        .groupBy(beds.roomId),
    ]);

    const bedMap = new Map(bedCounts.map((row) => [row.roomId, row]));

    return hostelRows.map((hostel) => ({
      ...hostel,
      floors: floorRows
        .filter((floor) => floor.hostelId === hostel.id)
        .map((floor) => ({
          ...floor,
          rooms: roomRows
            .filter((room) => room.floorId === floor.id)
            .map((room) => ({
              ...room,
              totalBeds: bedMap.get(room.id)?.total ?? 0,
              occupiedBeds: bedMap.get(room.id)?.occupied ?? 0,
            })),
        })),
    }));
  }),

  createHostel: roleProcedure("rector", "administrator")
    .input(
      z.object({
        code: z.string().trim().min(1).max(10),
        name: z.string().trim().min(2).max(80),
        type: z.enum(hostelTypeEnum.enumValues),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const code = input.code.toUpperCase();

      const [existing] = await ctx.db
        .select({ id: hostels.id })
        .from(hostels)
        .where(eq(hostels.code, code))
        .limit(1);

      if (existing) {
        throw new TRPCError({ code: "CONFLICT", message: "Hostel code already exists" });
      }

      const [hostel] = await ctx.db
        .insert(hostels)
        .values({ code, name: input.name, type: input.type })
        .returning();

      await audit(ctx.db, ctx.session.user.id, "hostel.create", "hostel", hostel.id);
      return hostel;
    }),

  updateHostel: roleProcedure("rector", "administrator")
    .input(
      z.object({
        hostelId: z.string().uuid(),
        name: z.string().trim().min(2).max(80),
        type: z.enum(hostelTypeEnum.enumValues),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const [hostel] = await ctx.db
        .update(hostels)
        .set({ name: input.name, type: input.type })
        .where(eq(hostels.id, input.hostelId))
        .returning();

      if (!hostel) {
        throw new TRPCError({ code: "NOT_FOUND" });
      }

      await audit(ctx.db, ctx.session.user.id, "hostel.update", "hostel", hostel.id);
      return hostel;
    }),

  removeHostel: roleProcedure("rector", "administrator")
    .input(z.object({ hostelId: z.string().uuid() }))
    .mutation(async ({ ctx, input }) => {
      const [roomCount] = await ctx.db
        .select({ total: count() })
        .from(rooms)
        .where(eq(rooms.hostelId, input.hostelId));

      if ((roomCount?.total ?? 0) > 0) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: "Remove all rooms before deleting a hostel",
        });
      }

      await ctx.db.delete(hostels).where(eq(hostels.id, input.hostelId));
      await audit(ctx.db, ctx.session.user.id, "hostel.remove", "hostel", input.hostelId);
      return { ok: true };
    }),

  createFloor: roleProcedure("rector", "administrator")
    .input(z.object({ hostelId: z.string().uuid(), number: z.coerce.number().int().min(0).max(20) }))
    .mutation(async ({ ctx, input }) => {
      const [hostel] = await ctx.db
        .select({ id: hostels.id })
        .from(hostels)
        .where(eq(hostels.id, input.hostelId))
        .limit(1);

      if (!hostel) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Hostel not found" });
      }

      const [existing] = await ctx.db
        .select({ id: floors.id })
        .from(floors)
        .where(and(eq(floors.hostelId, input.hostelId), eq(floors.number, input.number)))
        .limit(1);

      if (existing) {
        throw new TRPCError({ code: "CONFLICT", message: "Floor already exists" });
      }

      const [floor] = await ctx.db
        .insert(floors)
        .values({ hostelId: input.hostelId, number: input.number })
        .returning();

      await audit(ctx.db, ctx.session.user.id, "floor.create", "floor", floor.id);
      return floor;
    }),

  removeFloor: roleProcedure("rector", "administrator")
    .input(z.object({ floorId: z.string().uuid() }))
    .mutation(async ({ ctx, input }) => {
      const [roomCount] = await ctx.db
        .select({ total: count() })
        .from(rooms)
        .where(eq(rooms.floorId, input.floorId));

      if ((roomCount?.total ?? 0) > 0) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: "Remove all rooms on the floor first",
        });
      }

      await ctx.db.delete(floors).where(eq(floors.id, input.floorId));
      await audit(ctx.db, ctx.session.user.id, "floor.remove", "floor", input.floorId);
      return { ok: true };
    }),

  createRoom: roleProcedure("rector", "administrator")
    .input(
      z.object({
        hostelId: z.string().uuid(),
        floorId: z.string().uuid(),
        number: z.string().trim().min(1).max(10),
        capacity: z.coerce.number().int().min(1).max(6),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const [floor] = await ctx.db
        .select()
        .from(floors)
        .where(eq(floors.id, input.floorId))
        .limit(1);

      if (!floor || floor.hostelId !== input.hostelId) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Floor does not belong to that hostel",
        });
      }

      const [existing] = await ctx.db
        .select({ id: rooms.id })
        .from(rooms)
        .where(and(eq(rooms.hostelId, input.hostelId), eq(rooms.number, input.number)))
        .limit(1);

      if (existing) {
        throw new TRPCError({ code: "CONFLICT", message: "Room number already exists" });
      }

      const [room] = await ctx.db
        .insert(rooms)
        .values({
          hostelId: input.hostelId,
          floorId: input.floorId,
          number: input.number,
          capacity: input.capacity,
        })
        .returning();

      await ctx.db.insert(beds).values(
        Array.from({ length: input.capacity }, (_, index) => ({
          roomId: room.id,
          label: String(index + 1),
        })),
      );

      await audit(ctx.db, ctx.session.user.id, "room.create", "room", room.id, {
        capacity: input.capacity,
      });

      return room;
    }),

  updateRoomCapacity: roleProcedure("rector", "administrator")
    .input(z.object({ roomId: z.string().uuid(), capacity: z.coerce.number().int().min(1).max(6) }))
    .mutation(async ({ ctx, input }) => {
      const [room] = await ctx.db.select().from(rooms).where(eq(rooms.id, input.roomId)).limit(1);

      if (!room) {
        throw new TRPCError({ code: "NOT_FOUND" });
      }

      const existingBeds = await ctx.db
        .select()
        .from(beds)
        .where(eq(beds.roomId, room.id))
        .orderBy(asc(beds.label));

      if (input.capacity > existingBeds.length) {
        const additions = Array.from(
          { length: input.capacity - existingBeds.length },
          (_, index) => ({
            roomId: room.id,
            label: String(existingBeds.length + index + 1),
          }),
        );
        await ctx.db.insert(beds).values(additions);
      } else if (input.capacity < existingBeds.length) {
        const removable = existingBeds.slice(input.capacity);

        if (removable.some((bed) => bed.isOccupied)) {
          throw new TRPCError({
            code: "PRECONDITION_FAILED",
            message: "Cannot reduce capacity while those beds are occupied",
          });
        }

        const removableIds = removable.map((bed) => bed.id);

        const [active] = await ctx.db
          .select({ id: allocations.id })
          .from(allocations)
          .where(
            and(inArray(allocations.bedId, removableIds), isNull(allocations.endDate)),
          )
          .limit(1);

        const [pending] = await ctx.db
          .select({ id: allotmentOffers.id })
          .from(allotmentOffers)
          .where(
            and(
              inArray(allotmentOffers.bedId, removableIds),
              eq(allotmentOffers.status, "pending"),
            ),
          )
          .limit(1);

        if (active || pending) {
          throw new TRPCError({
            code: "PRECONDITION_FAILED",
            message: "A bed in the removed range is held by an allocation or offer",
          });
        }

        await ctx.db.delete(beds).where(inArray(beds.id, removableIds));
      }

      const [updated] = await ctx.db
        .update(rooms)
        .set({ capacity: input.capacity })
        .where(eq(rooms.id, room.id))
        .returning();

      await audit(ctx.db, ctx.session.user.id, "room.capacity", "room", room.id, {
        capacity: input.capacity,
      });

      return updated;
    }),

  removeRoom: roleProcedure("rector", "administrator")
    .input(z.object({ roomId: z.string().uuid() }))
    .mutation(async ({ ctx, input }) => {
      const [occupied] = await ctx.db
        .select({ id: beds.id })
        .from(beds)
        .where(and(eq(beds.roomId, input.roomId), eq(beds.isOccupied, true)))
        .limit(1);

      if (occupied) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: "Vacate the room before deleting it",
        });
      }

      const [active] = await ctx.db
        .select({ id: allocations.id })
        .from(allocations)
        .where(and(eq(allocations.roomId, input.roomId), isNull(allocations.endDate)))
        .limit(1);

      const [pending] = await ctx.db
        .select({ id: allotmentOffers.id })
        .from(allotmentOffers)
        .where(
          and(
            eq(allotmentOffers.roomId, input.roomId),
            eq(allotmentOffers.status, "pending"),
          ),
        )
        .limit(1);

      if (active || pending) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: "The room has an active allocation or pending offer",
        });
      }

      await ctx.db.delete(rooms).where(eq(rooms.id, input.roomId));
      await audit(ctx.db, ctx.session.user.id, "room.remove", "room", input.roomId);
      return { ok: true };
    }),

  beds: roleProcedure(...STRUCTURE_ROLES)
    .input(z.object({ roomId: z.string().uuid() }))
    .query(async ({ ctx, input }) => {
      const rows = await ctx.db
        .select({
          bed: beds,
          studentId: allocations.studentId,
          name: user.name,
          rollNumber: studentProfiles.rollNumber,
        })
        .from(beds)
        .leftJoin(
          allocations,
          and(eq(allocations.bedId, beds.id), isNull(allocations.endDate)),
        )
        .leftJoin(studentProfiles, eq(allocations.studentId, studentProfiles.id))
        .leftJoin(user, eq(studentProfiles.userId, user.id))
        .where(eq(beds.roomId, input.roomId))
        .orderBy(asc(beds.label));

      return rows.map((row) => ({
        ...row.bed,
        occupant: row.studentId
          ? { studentId: row.studentId, name: row.name, rollNumber: row.rollNumber }
          : null,
      }));
    }),

  occupancyChart: roleProcedure(...STRUCTURE_ROLES)
    .input(z.object({ hostelId: z.string().uuid().optional() }).optional())
    .query(async ({ ctx, input }) => {
      const hostelWhere = input?.hostelId ? eq(hostels.id, input.hostelId) : undefined;
      const [hostelRows, floorRows, roomRows, bedRows, activeAllocs, pendingOffers] =
        await Promise.all([
          ctx.db.select().from(hostels).where(hostelWhere).orderBy(asc(hostels.code)),
          ctx.db
            .select()
            .from(floors)
            .where(input?.hostelId ? eq(floors.hostelId, input.hostelId) : undefined)
            .orderBy(asc(floors.hostelId), asc(floors.number)),
          ctx.db
            .select()
            .from(rooms)
            .where(input?.hostelId ? eq(rooms.hostelId, input.hostelId) : undefined)
            .orderBy(asc(rooms.hostelId), asc(rooms.number)),
          ctx.db
            .select({
              id: beds.id,
              roomId: beds.roomId,
              label: beds.label,
              isOccupied: beds.isOccupied,
            })
            .from(beds)
            .innerJoin(rooms, eq(beds.roomId, rooms.id))
            .where(input?.hostelId ? eq(rooms.hostelId, input.hostelId) : undefined)
            .orderBy(asc(beds.label)),
          ctx.db
            .select({
              bedId: allocations.bedId,
              studentId: studentProfiles.id,
              name: user.name,
              rollNumber: studentProfiles.rollNumber,
            })
            .from(allocations)
            .innerJoin(studentProfiles, eq(allocations.studentId, studentProfiles.id))
            .innerJoin(user, eq(studentProfiles.userId, user.id))
            .where(isNull(allocations.endDate)),
          ctx.db
            .select({
              bedId: allotmentOffers.bedId,
              studentId: studentProfiles.id,
              name: user.name,
              rollNumber: studentProfiles.rollNumber,
            })
            .from(allotmentOffers)
            .innerJoin(studentProfiles, eq(allotmentOffers.studentId, studentProfiles.id))
            .innerJoin(user, eq(studentProfiles.userId, user.id))
            .where(
              and(
                eq(allotmentOffers.status, "pending"),
                gt(allotmentOffers.expiresAt, new Date()),
              ),
            ),
        ]);

      const allocMap = new Map(activeAllocs.map((row) => [row.bedId, row]));
      const offerMap = new Map(pendingOffers.map((row) => [row.bedId, row]));

      const bedsByRoom = new Map<
        string,
        Array<{
          id: string;
          label: string;
          status: "free" | "occupied" | "offered";
          occupant: { studentId: string; name: string; rollNumber: string | null } | null;
        }>
      >();

      for (const bed of bedRows) {
        const alloc = allocMap.get(bed.id);
        const offer = offerMap.get(bed.id);
        const status: "free" | "occupied" | "offered" =
          bed.isOccupied || alloc ? "occupied" : offer ? "offered" : "free";
        const occupant = alloc
          ? { studentId: alloc.studentId, name: alloc.name, rollNumber: alloc.rollNumber }
          : offer
            ? { studentId: offer.studentId, name: offer.name, rollNumber: offer.rollNumber }
            : null;
        const list = bedsByRoom.get(bed.roomId) ?? [];
        list.push({ id: bed.id, label: bed.label, status, occupant });
        bedsByRoom.set(bed.roomId, list);
      }

      return hostelRows.map((hostel) => ({
        ...hostel,
        floors: floorRows
          .filter((floor) => floor.hostelId === hostel.id)
          .map((floor) => ({
            ...floor,
            rooms: roomRows
              .filter((room) => room.floorId === floor.id)
              .map((room) => {
                const roomBeds = bedsByRoom.get(room.id) ?? [];
                return {
                  ...room,
                  beds: roomBeds,
                  freeCount: roomBeds.filter((b) => b.status === "free").length,
                  occupiedCount: roomBeds.filter((b) => b.status === "occupied").length,
                  offeredCount: roomBeds.filter((b) => b.status === "offered").length,
                };
              }),
          })),
      }));
    }),
});
