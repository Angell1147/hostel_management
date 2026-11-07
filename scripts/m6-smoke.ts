import "dotenv/config";
import { and, asc, eq, gte, inArray } from "drizzle-orm";
import { createCaller } from "@hostel/api";
import { client, db } from "@hostel/db";
import type { Session } from "@hostel/auth";
import {
  academicYears,
  allocations,
  auditLogs,
  beds,
  hostels,
  listings,
  roleAssignments,
  rooms,
  studentProfiles,
  user,
} from "@hostel/db/schema";

const SELLER_ID = "m6-smoke-seller";
const BUYER_ID = "m6-smoke-buyer";
const FEMALE_ID = "m6-smoke-female";
const SELLER_EMAIL = "m6.seller@vjti.ac.in";
const BUYER_EMAIL = "m6.buyer@vjti.ac.in";
const FEMALE_EMAIL = "m6.female@vjti.ac.in";
const TITLE_PREFIX = "M6 smoke";

function sessionFor(id: string, name: string, email: string) {
  return {
    session: {
      id: `sess-${id}`,
      token: `tok-${id}`,
      userId: id,
      expiresAt: new Date(Date.now() + 3600_000),
      createdAt: new Date(),
      updatedAt: new Date(),
      ipAddress: null,
      userAgent: null,
    },
    user: {
      id,
      name,
      email,
      emailVerified: true,
      image: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
  } as unknown as Session;
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`ASSERT: ${message}`);
}

async function expectFailure(fn: () => Promise<unknown>, code: string, label: string) {
  try {
    await fn();
  } catch (error) {
    const actual = (error as { code?: string }).code;
    assert(actual === code, `${label}: expected ${code}, got ${actual}`);
    return;
  }
  throw new Error(`ASSERT: ${label}: expected ${code}, call succeeded`);
}

function todayISO() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

async function main() {
  const started = new Date();
  let testBedId = "";

  try {
    const previousBeds = await db
      .select({ bedId: allocations.bedId })
      .from(allocations)
      .innerJoin(studentProfiles, eq(allocations.studentId, studentProfiles.id))
      .where(inArray(studentProfiles.userId, [SELLER_ID, BUYER_ID, FEMALE_ID]));
    if (previousBeds.length > 0) {
      await db
        .update(beds)
        .set({ isOccupied: false })
        .where(inArray(beds.id, previousBeds.map((row) => row.bedId)));
    }
    await db.delete(user).where(inArray(user.id, [SELLER_ID, BUYER_ID, FEMALE_ID]));
    await db.delete(listings).where(eq(listings.title, `${TITLE_PREFIX} untracked`));

    const [hostelC] = await db.select().from(hostels).where(eq(hostels.code, "C")).limit(1);
    assert(hostelC, "Block C exists");

    const [bed] = await db
      .select({ id: beds.id, roomId: beds.roomId })
      .from(beds)
      .innerJoin(rooms, eq(beds.roomId, rooms.id))
      .where(and(eq(rooms.hostelId, hostelC.id), eq(beds.isOccupied, false)))
      .orderBy(asc(beds.label))
      .limit(1);
    assert(bed, "a free Block C bed exists");
    testBedId = bed.id;

    const [year] = await db
      .select({ id: academicYears.id })
      .from(academicYears)
      .where(eq(academicYears.isActive, true))
      .limit(1);
    assert(year, "active academic year exists");

    const [admin] = await db.select().from(user).where(eq(user.email, "admin@vjti.ac.in")).limit(1);
    const [wardenA] = await db
      .select()
      .from(user)
      .where(eq(user.email, "warden.a@vjti.ac.in"))
      .limit(1);
    assert(admin && wardenA, "seeded admin/warden exist");

    await db.insert(user).values([
      {
        id: SELLER_ID,
        name: "M6 Smoke Seller",
        email: SELLER_EMAIL,
        emailVerified: true,
      },
      {
        id: BUYER_ID,
        name: "M6 Smoke Buyer",
        email: BUYER_EMAIL,
        emailVerified: true,
      },
      {
        id: FEMALE_ID,
        name: "M6 Smoke Female",
        email: FEMALE_EMAIL,
        emailVerified: true,
      },
    ]);
    await db.insert(roleAssignments).values([
      { userId: SELLER_ID, role: "student" },
      { userId: BUYER_ID, role: "student" },
      { userId: FEMALE_ID, role: "student" },
    ]);

    const [sellerProfile, buyerProfile, femaleProfile] = await db
      .insert(studentProfiles)
      .values([
        {
          userId: SELLER_ID,
          rollNumber: "M6SELLER01",
          branch: "Computer Engineering",
          admissionYear: 2025,
          studyYear: 2,
          gender: "male",
          status: "resident",
          cgpa: "8.50",
          phone: "9000000006",
        },
        {
          userId: BUYER_ID,
          rollNumber: "M6BUYER01",
          branch: "Mechanical Engineering",
          admissionYear: 2025,
          studyYear: 2,
          gender: "male",
          status: "resident",
          cgpa: "8.00",
          phone: "9000000007",
        },
        {
          userId: FEMALE_ID,
          rollNumber: "M6FEMALE01",
          branch: "Electrical Engineering",
          admissionYear: 2025,
          studyYear: 2,
          gender: "female",
          status: "resident",
          cgpa: "8.20",
          phone: "9000000008",
        },
      ])
      .returning();
    assert(sellerProfile && buyerProfile && femaleProfile, "test profiles inserted");

    await db.update(beds).set({ isOccupied: true }).where(eq(beds.id, bed.id));
    await db.insert(allocations).values({
      studentId: sellerProfile.id,
      academicYearId: year.id,
      hostelId: hostelC.id,
      roomId: bed.roomId,
      bedId: bed.id,
      startDate: todayISO(),
    });

    const seller = createCaller({
      db,
      session: sessionFor(SELLER_ID, "M6 Smoke Seller", SELLER_EMAIL),
      headers: new Headers(),
    });
    const buyer = createCaller({
      db,
      session: sessionFor(BUYER_ID, "M6 Smoke Buyer", BUYER_EMAIL),
      headers: new Headers(),
    });
    const female = createCaller({
      db,
      session: sessionFor(FEMALE_ID, "M6 Smoke Female", FEMALE_EMAIL),
      headers: new Headers(),
    });
    const adminCaller = createCaller({
      db,
      session: sessionFor(admin.id, admin.name, admin.email),
      headers: new Headers(),
    });
    const wardenCaller = createCaller({
      db,
      session: sessionFor(wardenA.id, wardenA.name, wardenA.email),
      headers: new Headers(),
    });

    await expectFailure(
      () =>
        female.marketplace.create({
          title: `${TITLE_PREFIX} no allocation`,
          category: "books",
          description: "This should fail because the seller has no active allocation.",
          price: 100,
          images: ["https://example.com/m6-no-allocation.jpg"],
        }),
      "PRECONDITION_FAILED",
      "listing needs an active allocation",
    );

    const listing = await seller.marketplace.create({
      title: `${TITLE_PREFIX} study table`,
      category: "furniture",
      description: "Sturdy wooden study table with two drawers. Pickup from Block C.",
      price: 0,
      images: [
        "https://example.com/m6-table-1.jpg",
        "https://example.com/m6-table-2.jpg",
      ],
    });
    const listingId = listing.id;

    const sellerVisible = await buyer.marketplace.list({});
    assert(
      sellerVisible.some((row) => row.id === listingId),
      "boy sees same-gender listing from another block",
    );
    const sameGenderRow = sellerVisible.find((row) => row.id === listingId);
    assert(
      sameGenderRow?.hostelCode === "C" && sameGenderRow.imageCount === 2,
      "listing shows seller block and images",
    );
    assert(
      (await female.marketplace.list({})).every((row) => row.id !== listingId),
      "girl cannot see boys listing",
    );
    await expectFailure(
      () => wardenCaller.marketplace.list({}),
      "FORBIDDEN",
      "staff cannot browse marketplace",
    );

    const filtered = await buyer.marketplace.list({
      category: "furniture",
      hostelId: hostelC.id,
      maxPrice: 0,
      q: "study table",
    });
    assert(filtered.some((row) => row.id === listingId), "category/price/hostel/search filters work");
    assert(
      (await buyer.marketplace.list({ minPrice: 1 })).every((row) => row.id !== listingId),
      "minimum price filter excludes free listing",
    );

    const detail = await buyer.marketplace.detail({ listingId });
    assert(detail.hostelCode === "C" && detail.images.length === 2, "detail returns images");
    assert(detail.expired === false, "fresh listing is not expired");
    await expectFailure(
      () => female.marketplace.detail({ listingId }),
      "NOT_FOUND",
      "girl cannot open boys listing detail",
    );

    const firstExpiry = listing.expiresAt;
    const updated = await seller.marketplace.updateMine({
      listingId,
      price: 500,
      category: "electronics",
      status: "reserved",
      images: ["https://example.com/m6-table-new.jpg"],
    });
    assert(updated.status === "reserved" && updated.price === "500.00", "seller updates listing");
    const afterUpdate = await buyer.marketplace.detail({ listingId });
    assert(
      afterUpdate.status === "reserved" &&
        afterUpdate.images.length === 1 &&
        afterUpdate.images[0]?.url.endsWith("m6-table-new.jpg"),
      "listing update replaces images",
    );

    const renewed = await seller.marketplace.renew({ listingId });
    assert(
      new Date(renewed.expiresAt).getTime() > new Date(firstExpiry).getTime(),
      "renew extends expiry",
    );

    const expiringListing = await seller.marketplace.create({
      title: `${TITLE_PREFIX} old lamp`,
      category: "other",
      description: "A small desk lamp that is nearing expiry.",
      price: 250,
      images: ["https://example.com/m6-lamp.jpg"],
    });
    await db
      .update(listings)
      .set({ expiresAt: new Date(Date.now() - 60_000) })
      .where(eq(listings.id, expiringListing.id));
    assert(
      (await buyer.marketplace.list({})).every((row) => row.id !== expiringListing.id),
      "expired listing is hidden from browse",
    );
    const mine = await seller.marketplace.mine();
    const expiredMine = mine.find((row) => row.id === expiringListing.id);
    assert(expiredMine?.expired === true, "seller mine flags expired listing");
    await seller.marketplace.renew({ listingId: expiringListing.id });
    assert(
      (await buyer.marketplace.list({})).some((row) => row.id === expiringListing.id),
      "renewed listing returns to browse",
    );

    const thread = await buyer.marketplace.openThread({ listingId });
    const sameThread = await buyer.marketplace.openThread({ listingId });
    assert(thread.id === sameThread.id, "opening the same chat reuses the thread");
    await expectFailure(
      () => seller.marketplace.openThread({ listingId }),
      "BAD_REQUEST",
      "seller cannot chat with self",
    );
    await expectFailure(
      () => female.marketplace.openThread({ listingId }),
      "NOT_FOUND",
      "other gender cannot open chat",
    );

    await buyer.marketplace.sendMessage({
      threadId: thread.id,
      body: "Is this still available?",
    });
    const sellerThreads = await seller.marketplace.threads();
    const sellerThread = sellerThreads.find((row) => row.id === thread.id);
    assert(sellerThread?.unread === 1, "seller sees unread chat");
    assert(sellerThread.lastMessage === "Is this still available?", "thread shows last message");
    const sellerUnread = await seller.marketplace.unreadCount();
    assert(sellerUnread >= 1, "seller unread count includes chat");

    const sellerMessages = await seller.marketplace.messages({ threadId: thread.id });
    assert(sellerMessages.messages.length === 1, "seller reads message");
    assert(sellerMessages.messages[0]?.mine === false, "message sender flag is correct");
    await seller.marketplace.markThreadRead({ threadId: thread.id });
    assert((await seller.marketplace.unreadCount()) === 0, "markThreadRead clears unread");

    await seller.marketplace.sendMessage({
      threadId: thread.id,
      body: "Yes, come see it in Block C.",
    });
    await buyer.marketplace.sendMessage({
      threadId: thread.id,
      imageUrl: "https://example.com/m6-chat-photo.jpg",
    });
    const buyerMessages = await buyer.marketplace.messages({ threadId: thread.id });
    assert(buyerMessages.messages.length === 3, "chat keeps both directions");
    assert(
      buyerMessages.messages.some((message) => message.imageUrl?.endsWith("m6-chat-photo.jpg")),
      "chat image message is stored",
    );
    assert(buyerMessages.thread.hostelCode === "C", "chat thread includes listing block");
    await buyer.marketplace.markThreadRead({ threadId: thread.id });
    await expectFailure(
      () =>
        female.marketplace.sendMessage({
          threadId: thread.id,
          body: "I should not be able to post here.",
        }),
      "NOT_FOUND",
      "non-participant cannot send chat message",
    );

    await seller.marketplace.updateMine({ listingId, status: "sold" });
    assert(
      (await buyer.marketplace.list({})).every((row) => row.id !== listingId),
      "sold listing is hidden from browse",
    );
    const soldDetail = await buyer.marketplace.detail({ listingId });
    assert(soldDetail.status === "sold", "sold listing detail remains reachable to buyers");

    await expectFailure(
      () => buyer.marketplace.adminList(),
      "FORBIDDEN",
      "student cannot access admin marketplace list",
    );
    const adminList = await adminCaller.marketplace.adminList();
    assert(adminList.some((row) => row.id === listingId), "admin sees all listings");
    await adminCaller.marketplace.takedown({
      listingId,
      reason: "M6 smoke test takedown",
    });
    await expectFailure(
      () => buyer.marketplace.detail({ listingId }),
      "NOT_FOUND",
      "taken-down listing is hidden from buyers",
    );
    assert(
      (await seller.marketplace.mine()).find((row) => row.id === listingId)?.status === "removed",
      "seller still sees removed listing",
    );
    await expectFailure(
      () => seller.marketplace.renew({ listingId }),
      "CONFLICT",
      "removed listing cannot be renewed",
    );
    const threadAfterTakedown = await buyer.marketplace.messages({ threadId: thread.id });
    assert(
      threadAfterTakedown.thread.chatOpen === false,
      "taken-down listing closes new chat actions",
    );

    await seller.marketplace.removeMine({ listingId: expiringListing.id });
    assert(
      (await seller.marketplace.mine()).find((row) => row.id === expiringListing.id)?.status ===
        "removed",
      "seller removes own listing",
    );

    console.log("M6 smoke test passed", {
      listing: listingId,
      price: updated.price,
      thread: thread.id,
      messages: buyerMessages.messages.length,
      adminList: adminList.length,
    });
  } finally {
    const currentBeds = await db
      .select({ bedId: allocations.bedId })
      .from(allocations)
      .innerJoin(studentProfiles, eq(allocations.studentId, studentProfiles.id))
      .where(inArray(studentProfiles.userId, [SELLER_ID, BUYER_ID, FEMALE_ID]));
    if (currentBeds.length > 0) {
      await db
        .update(beds)
        .set({ isOccupied: false })
        .where(inArray(beds.id, currentBeds.map((row) => row.bedId)));
    }
    await db.delete(user).where(inArray(user.id, [SELLER_ID, BUYER_ID, FEMALE_ID]));
    if (testBedId) {
      await db.update(beds).set({ isOccupied: false }).where(eq(beds.id, testBedId));
    }
    await db
      .delete(auditLogs)
      .where(
        and(
          gte(auditLogs.createdAt, started),
          inArray(auditLogs.action, [
            "listing.create",
            "listing.update",
            "listing.remove",
            "listing.renew",
            "listing.takedown",
          ]),
        ),
      );
    await client.end({ timeout: 5 });
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
