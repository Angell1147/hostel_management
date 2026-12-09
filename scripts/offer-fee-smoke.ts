// D-138 smoke: the fee proof is due inside the bed offer's window, and only after
// the offer is accepted. Uses one throwaway student and cleans up after itself.
// It never touches the yearly fee window. Run: pnpm exec tsx scripts/offer-fee-smoke.ts
import "dotenv/config";
import { and, asc, eq, gte, inArray, like } from "drizzle-orm";
import { createCaller } from "@hostel/api";
import { client, db } from "@hostel/db";
import type { Session } from "@hostel/auth";
import {
  academicYears,
  allotmentOffers,
  auditLogs,
  beds,
  feeStructures,
  hostels,
  notifications,
  reservationCategories,
  rooms,
  studentProfiles,
  user,
} from "@hostel/db/schema";

const TEST_USER_ID = "offer-fee-smoke-user";
const TEST_EMAIL = "offer.fee.smoke@vjti.ac.in";
const TEST_ROLL = "OFFEESMOKE01";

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
  console.log(`  ok  ${message}`);
}

async function expectFailure(fn: () => Promise<unknown>, code: string, label: string) {
  try {
    await fn();
  } catch (error) {
    const actual = (error as { code?: string; message?: string }).code;
    assert(actual === code, `${label} (${code}: ${(error as Error).message})`);
    return;
  }
  throw new Error(`ASSERT: ${label}: expected ${code}, call succeeded`);
}

const proof = (amount: number) => ({
  payerName: "Offer Fee Smoke",
  amount,
  paidAt: new Date().toLocaleDateString("en-CA"),
  transactionRef: "SMOKE-REF",
  receiptUrl: "https://example.com/receipt.png",
});

async function main() {
  const started = new Date();
  let testBedId = "";
  // Audit rows this run creates, so cleanup never touches anyone else's.
  const auditedIds: string[] = [];

  try {
    await db.delete(user).where(eq(user.id, TEST_USER_ID));

    const [year] = await db
      .select()
      .from(academicYears)
      .where(eq(academicYears.isActive, true))
      .limit(1);
    assert(year, "active academic year exists");

    const [open] = await db
      .select()
      .from(reservationCategories)
      .where(eq(reservationCategories.code, "OPEN"))
      .limit(1);
    assert(open, "OPEN category exists");

    // A free bed in a hostel that has an OPEN fee structure this year.
    const [slot] = await db
      .select({ bed: beds, room: rooms, hostel: hostels, structure: feeStructures })
      .from(beds)
      .innerJoin(rooms, eq(beds.roomId, rooms.id))
      .innerJoin(hostels, eq(rooms.hostelId, hostels.id))
      .innerJoin(
        feeStructures,
        and(
          eq(feeStructures.hostelId, hostels.id),
          eq(feeStructures.academicYearId, year.id),
          eq(feeStructures.categoryId, open.id),
        ),
      )
      .where(eq(beds.isOccupied, false))
      .orderBy(asc(hostels.code), asc(rooms.number), asc(beds.label))
      .limit(1);
    assert(slot, "a free bed with an OPEN fee structure exists");
    testBedId = slot.bed.id;
    const feeAmount = Number(slot.structure.amount);

    const [accountant] = await db
      .select()
      .from(user)
      .where(eq(user.email, "accounts@vjti.ac.in"))
      .limit(1);
    assert(accountant, "seeded accountant exists");

    await db.insert(user).values({
      id: TEST_USER_ID,
      name: "Offer Fee Smoke",
      email: TEST_EMAIL,
      emailVerified: true,
    });
    const [profile] = await db
      .insert(studentProfiles)
      .values({
        userId: TEST_USER_ID,
        rollNumber: TEST_ROLL,
        branch: "Computer Engineering",
        admissionYear: 2025,
        studyYear: 2,
        gender: slot.hostel.type === "girls" ? "female" : "male",
        status: "applicant",
        cgpa: "8.00",
        reservationCategoryId: open.id,
      })
      .returning();
    assert(profile, "test student created");

    const [offer] = await db
      .insert(allotmentOffers)
      .values({
        studentId: profile.id,
        academicYearId: year.id,
        hostelId: slot.hostel.id,
        roomId: slot.room.id,
        bedId: slot.bed.id,
        expiresAt: new Date(Date.now() + 3600_000),
      })
      .returning();
    assert(offer, "pending offer created (1 h window)");
    auditedIds.push(offer.id);

    const student = createCaller({
      db,
      session: sessionFor(TEST_USER_ID, "Offer Fee Smoke", TEST_EMAIL),
      headers: new Headers(),
    });
    const accounts = createCaller({
      db,
      session: sessionFor(accountant.id, accountant.name, accountant.email),
      headers: new Headers(),
    });

    // 1. Pending offer: fees follow the offer window but are not open yet.
    const before = await student.fees.mine();
    assert(before.window?.source === "offer", "fee window comes from the offer");
    assert(before.window?.awaitingAcceptance === true, "awaiting acceptance before accept");
    assert(before.window?.open === false, "fee submission closed before accept");
    assert(
      before.window?.feeClosesAt.getTime() === offer.expiresAt.getTime(),
      "fee deadline equals offer expiry",
    );
    assert(before.assignment === null, "no fee assignment before accept");
    await expectFailure(
      () => student.fees.submitPayment(proof(feeAmount)),
      "PRECONDITION_FAILED",
      "cannot submit fee proof before accepting",
    );

    // 2. Accept: bed allotted, fee assignment created, deadline returned.
    const accepted = await student.offers.accept({ offerId: offer.id });
    assert(accepted.feeAssignment === "created", "accept creates the fee assignment");
    assert(
      accepted.feeDueBy.getTime() === offer.expiresAt.getTime(),
      "accept returns the offer expiry as the fee deadline",
    );
    const after = await student.fees.mine();
    assert(after.allocation?.bedLabel === slot.bed.label, "bed is allotted");
    assert(after.assignment?.status === "unpaid", "assignment is unpaid");
    assert(Number(after.assignment?.amount) === feeAmount, "assignment amount matches structure");
    assert(after.window?.open === true && after.window.awaitingAcceptance === false, "fee window open after accept");

    const dash = await student.dashboard.student();
    assert(dash.hasProfile && dash.fee.byOffer && dash.fee.windowOpen, "dashboard shows offer-based fee deadline");

    // 3. Past the offer deadline: submission refused.
    await db
      .update(allotmentOffers)
      .set({ expiresAt: new Date(Date.now() - 60_000) })
      .where(eq(allotmentOffers.id, offer.id));
    const late = await student.fees.mine();
    assert(late.window?.open === false, "fee window closed after the offer deadline");
    await expectFailure(
      () => student.fees.submitPayment(proof(feeAmount)),
      "PRECONDITION_FAILED",
      "cannot submit fee proof after the deadline",
    );

    // 4. Inside the deadline: submission accepted.
    await db
      .update(allotmentOffers)
      .set({ expiresAt: new Date(Date.now() + 3600_000) })
      .where(eq(allotmentOffers.id, offer.id));
    const submitted = await student.fees.submitPayment(proof(feeAmount));
    auditedIds.push(submitted.id);
    assert(submitted.status === "submitted", "fee proof submitted inside the deadline");

    // 5. The Accountant can verify later, after the deadline has passed.
    await db
      .update(allotmentOffers)
      .set({ expiresAt: new Date(Date.now() - 60_000) })
      .where(eq(allotmentOffers.id, offer.id));
    const verified = await accounts.fees.verifyPayment({ paymentId: submitted.id, approve: true });
    assert(verified.receipt, `accountant verifies after the deadline (receipt ${verified.receipt?.number})`);
    const done = await student.fees.mine();
    assert(done.assignment?.status === "verified", "fee is verified");

    console.log("offer-fee-smoke: PASS");
  } finally {
    await db.delete(user).where(eq(user.id, TEST_USER_ID));
    if (testBedId) {
      await db.update(beds).set({ isOccupied: false }).where(eq(beds.id, testBedId));
    }
    await db
      .delete(notifications)
      .where(
        and(
          gte(notifications.createdAt, started),
          like(notifications.body, `%${TEST_ROLL}%`),
        ),
      );
    if (auditedIds.length > 0) {
      await db
        .delete(auditLogs)
        .where(and(gte(auditLogs.createdAt, started), inArray(auditLogs.entityId, auditedIds)));
    }
    await client.end({ timeout: 5 });
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
