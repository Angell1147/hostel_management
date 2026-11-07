import { asc, count, eq } from "drizzle-orm";
import { beds, hostels, rooms } from "@hostel/db/schema";
import { protectedProcedure, router } from "../trpc";

export const hostelsRouter = router({
  list: protectedProcedure.query(async ({ ctx }) => {
    const hostelRows = await ctx.db.select().from(hostels).orderBy(asc(hostels.code));

    const roomCounts = await ctx.db
      .select({ hostelId: rooms.hostelId, total: count() })
      .from(rooms)
      .groupBy(rooms.hostelId);

    const bedCounts = await ctx.db
      .select({ hostelId: rooms.hostelId, total: count() })
      .from(beds)
      .innerJoin(rooms, eq(beds.roomId, rooms.id))
      .groupBy(rooms.hostelId);

    const roomMap = new Map(roomCounts.map((row) => [row.hostelId, row.total]));
    const bedMap = new Map(bedCounts.map((row) => [row.hostelId, row.total]));

    return hostelRows.map((hostel) => ({
      id: hostel.id,
      code: hostel.code,
      name: hostel.name,
      type: hostel.type,
      rooms: roomMap.get(hostel.id) ?? 0,
      beds: bedMap.get(hostel.id) ?? 0,
    }));
  }),
});
