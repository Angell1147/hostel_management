import "dotenv/config";
import { and, asc, eq, gte, inArray, notInArray, sql } from "drizzle-orm";
import { createCaller } from "@hostel/api";
import { client, db } from "@hostel/db";
import type { Session } from "@hostel/auth";
import {
  academicYears,
  allocations,
  auditLogs,
  beds,
  feeAssignments,
  feeStructures,
  hostels,
  registrationWindows,
  reservationCategories,
  rooms,
  studentProfiles,
  user,
} from "@hostel/db/schema";

const TEST_USER_ID = "m3-smoke-user";
const TEST_EMAIL = "m3.smoke@vjti.ac.in";
const TEST_ROLL = "M3SMOKE01";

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

async function expectFailure(
  fn: () => Promise<unknown>,
  code: string,
  label: string,
) {
  try {
    await fn();
  } catch (error) {
    const actual = (error as { code?: string }).code;
    assert(actual === code, `${label}: expected ${code}, got ${actual}`);
    return;
  }
  throw new Error(`ASSERT: ${label}: expected ${code}, call succeeded`);
}

async function main() {
  const started = new Date();
  let testBedId = "";
  let originalWindow: { feeOpensAt: Date; feeClosesAt: Date } | null = null;
  let originalStructureAmount: string | null = null;
  let activeYearId = "";
  let existingAssignmentIds: string[] = [];

  try {
    await db.delete(user).where(eq(user.id, TEST_USER_ID));

    const [hostel] = await db
      .select()
      .from(hostels)
      .where(eq(hostels.code, "C"))
      .limit(1);
    assert(hostel, "Block C exists");

    // Use a genuinely free bed: seeded test residents may occupy the first one.
    const [freeSlot] = await db
      .select({ room: rooms, bed: beds })
      .from(beds)
      .innerJoin(rooms, eq(beds.roomId, rooms.id))
      .where(and(eq(rooms.hostelId, hostel.id), eq(beds.isOccupied, false)))
      .orderBy(asc(rooms.number), asc(beds.label))
      .limit(1);
    assert(freeSlot, "a free Block C bed exists");
    const { room, bed } = freeSlot;
    testBedId = bed.id;

    const [year] = await db
      .select()
      .from(academicYears)
      .where(eq(academicYears.isActive, true))
      .limit(1);
    assert(year, "active academic year exists");
    activeYearId = year.id;

    const [open] = await db
      .select()
      .from(reservationCategories)
      .where(eq(reservationCategories.code, "OPEN"))
      .limit(1);
    assert(open, "OPEN category exists");

    const [structure] = await db
      .select()
      .from(feeStructures)
      .where(
        and(
          eq(feeStructures.academicYearId, year.id),
          eq(feeStructures.hostelId, hostel.id),
          eq(feeStructures.categoryId, open.id),
        ),
      )
      .limit(1);
    assert(structure, "Block C / OPEN fee structure exists");
    originalStructureAmount = structure.amount;

    const [window] = await db
      .select()
      .from(registrationWindows)
      .where(eq(registrationWindows.academicYearId, year.id))
      .limit(1);
    assert(window, "registration/fee window exists");
    originalWindow = {
      feeOpensAt: window.feeOpensAt,
      feeClosesAt: window.feeClosesAt,
    };

    const [accountant] = await db
      .select()
      .from(user)
      .where(eq(user.email, "accounts@vjti.ac.in"))
      .limit(1);
    const [rector] = await db
      .select()
      .from(user)
      .where(eq(user.email, "rector.a@vjti.ac.in"))
      .limit(1);
    assert(accountant && rector, "seeded accountant and rector exist");

    existingAssignmentIds = (
      await db
        .select({ id: feeAssignments.id })
        .from(feeAssignments)
        .where(eq(feeAssignments.academicYearId, year.id))
    ).map((row) => row.id);

    await db
      .update(registrationWindows)
      .set({
        feeOpensAt: new Date(Date.now() - 24 * 3600_000),
        feeClosesAt: new Date(Date.now() + 24 * 3600_000),
      })
      .where(eq(registrationWindows.id, window.id));

    await db.insert(user).values({
      id: TEST_USER_ID,
      name: "M3 Smoke Student",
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
        gender: "male",
        status: "resident",
        cgpa: "8.50",
        phone: "9000000002",
        reservationCategoryId: open.id,
      })
      .returning();
    assert(profile, "test profile inserted");

    await db.update(beds).set({ isOccupied: true }).where(eq(beds.id, bed.id));
    await db.insert(allocations).values({
      studentId: profile.id,
      academicYearId: year.id,
      hostelId: hostel.id,
      roomId: room.id,
      bedId: bed.id,
      startDate: new Date().toLocaleDateString("en-CA"),
    });

    const student = createCaller({
      db,
      session: sessionFor(TEST_USER_ID, "M3 Smoke Student", TEST_EMAIL),
      headers: new Headers(),
    });
    const accountantCaller = createCaller({
      db,
      session: sessionFor(accountant.id, accountant.name, accountant.email),
      headers: new Headers(),
    });
    const rectorCaller = createCaller({
      db,
      session: sessionFor(rector.id, rector.name, rector.email),
      headers: new Headers(),
    });

    const updatedStructure = await rectorCaller.fees.upsertStructure({
      hostelId: hostel.id,
      categoryId: open.id,
      amount: Number(originalStructureAmount),
    });
    assert(
      updatedStructure.id === structure.id,
      "structure upsert updates existing row",
    );

    const generated = await accountantCaller.fees.generateAssignments({
      hostelId: hostel.id,
    });
    assert(
      generated.created >= 1,
      `assignment generated (created ${generated.created})`,
    );

    const mine = await student.fees.mine();
    assert(mine.assignment, "student has fee assignment");
    assert(
      Number(mine.assignment.amount) === Number(originalStructureAmount),
      "assignment amount snapshot",
    );
    assert(mine.window?.open === true, "fee window open for test");
    assert(mine.category?.code === "OPEN", "student category set");

    await expectFailure(
      () =>
        student.fees.submitPayment({
          payerName: "M3 Smoke Student",
          amount: 1,
          paidAt: new Date().toLocaleDateString("en-CA"),
          receiptUrl: "https://example.com/wrong.pdf",
        }),
      "BAD_REQUEST",
      "wrong amount rejected",
    );

    const submitted = await student.fees.submitPayment({
      payerName: "M3 Smoke Student",
      amount: Number(originalStructureAmount),
      paidAt: new Date().toLocaleDateString("en-CA"),
      transactionRef: "SBCOLLECT-SMOKE-1",
      receiptUrl: "https://example.com/receipt.pdf",
    });
    assert(submitted.status === "submitted", "payment submitted");

    const afterSubmit = await student.fees.mine();
    assert(
      afterSubmit.assignment?.status === "submitted",
      "assignment marked submitted",
    );
    assert(
      afterSubmit.payments.some((payment) => payment.id === submitted.id),
      "student sees submitted payment",
    );

    await expectFailure(
      () =>
        student.fees.submitPayment({
          payerName: "M3 Smoke Student",
          amount: Number(originalStructureAmount),
          paidAt: new Date().toLocaleDateString("en-CA"),
          receiptUrl: "https://example.com/receipt2.pdf",
        }),
      "CONFLICT",
      "duplicate pending payment rejected",
    );

    const queue = await accountantCaller.fees.payments({ status: "submitted" });
    assert(
      queue.some((payment) => payment.id === submitted.id),
      "accountant sees pending payment",
    );
    const allPayments = await accountantCaller.fees.payments({});
    assert(
      allPayments.some((payment) => payment.id === submitted.id),
      "accountant sees all payments",
    );
    const assignmentList = await accountantCaller.fees.assignments({});
    assert(
      assignmentList.some((assignment) => assignment.studentId === profile.id),
      "accountant sees assignment list",
    );

    await expectFailure(
      () =>
        student.fees.verifyPayment({
          paymentId: submitted.id,
          approve: true,
        }),
      "FORBIDDEN",
      "student cannot verify payment",
    );

    const verified = await accountantCaller.fees.verifyPayment({
      paymentId: submitted.id,
      approve: true,
    });
    assert(verified.receipt, "receipt issued");
    assert(
      verified.receipt.number.startsWith(`C-${year.startsOn.slice(0, 4)}-`),
      `receipt number has hostel-year prefix (got ${verified.receipt.number})`,
    );

    const afterVerify = await student.fees.mine();
    assert(
      afterVerify.assignment?.status === "verified",
      "assignment marked verified",
    );
    const verifiedPayment = afterVerify.payments.find(
      (payment) => payment.id === submitted.id,
    );
    assert(verifiedPayment?.status === "verified", "payment marked verified");
    assert(
      verifiedPayment.receiptId === verified.receipt.id,
      "receipt linked on payment",
    );

    const receipt = await student.fees.receiptGet({
      receiptId: verified.receipt.id,
    });
    assert(receipt.rollNumber === TEST_ROLL, "student can open own receipt");
    const staffReceipt = await rectorCaller.fees.receiptGet({
      receiptId: verified.receipt.id,
    });
    assert(
      staffReceipt.receipt.number === verified.receipt.number,
      "staff can open receipt",
    );

    await expectFailure(
      () =>
        accountantCaller.fees.verifyPayment({
          paymentId: submitted.id,
          approve: true,
        }),
      "CONFLICT",
      "payment cannot be verified twice",
    );

    const feeDoc = await student.students.addDocument({
      type: "fee_proof",
      fileUrl: "https://example.com/fee-proof.pdf",
    });
    const idDoc = await student.students.addDocument({
      type: "id_proof",
      fileUrl: "https://example.com/id.pdf",
    });

    const feeQueue = await accountantCaller.fees.documentsQueue({
      scope: "fee",
    });
    assert(
      feeQueue.some((document) => document.id === feeDoc.id),
      "accountant sees fee proof queue",
    );

    await expectFailure(
      () =>
        accountantCaller.fees.verifyDocument({
          documentId: idDoc.id,
          verified: true,
        }),
      "FORBIDDEN",
      "accountant cannot verify personal document",
    );

    const verifiedFeeDoc = await accountantCaller.fees.verifyDocument({
      documentId: feeDoc.id,
      verified: true,
    });
    assert(verifiedFeeDoc.verified, "accountant verifies fee proof");

    const verifiedIdDoc = await rectorCaller.fees.verifyDocument({
      documentId: idDoc.id,
      verified: true,
    });
    assert(verifiedIdDoc.verified, "rector verifies personal document");

    console.log("M3 smoke test passed", {
      assignmentAmount: mine.assignment.amount,
      generated: generated.created,
      payment: submitted.status,
      receipt: verified.receipt.number,
      feeProof: verifiedFeeDoc.verified,
      idProof: verifiedIdDoc.verified,
    });
  } finally {
    await db.delete(user).where(eq(user.id, TEST_USER_ID));
    if (testBedId) {
      await db
        .update(beds)
        .set({ isOccupied: false })
        .where(eq(beds.id, testBedId));
    }
    if (activeYearId && existingAssignmentIds.length > 0) {
      await db
        .delete(feeAssignments)
        .where(
          and(
            eq(feeAssignments.academicYearId, activeYearId),
            notInArray(feeAssignments.id, existingAssignmentIds),
          ),
        );
    } else if (activeYearId) {
      await db
        .delete(feeAssignments)
        .where(eq(feeAssignments.academicYearId, activeYearId));
    }
    if (originalWindow) {
      const [window] = await db
        .select({ id: registrationWindows.id })
        .from(registrationWindows)
        .where(eq(registrationWindows.academicYearId, activeYearId))
        .limit(1);
      if (window) {
        await db
          .update(registrationWindows)
          .set(originalWindow)
          .where(eq(registrationWindows.id, window.id));
      }
    }
    if (originalStructureAmount && activeYearId) {
      const [hostel] = await db
        .select()
        .from(hostels)
        .where(eq(hostels.code, "C"))
        .limit(1);
      const [open] = await db
        .select()
        .from(reservationCategories)
        .where(eq(reservationCategories.code, "OPEN"))
        .limit(1);
      if (hostel && open) {
        await db
          .update(feeStructures)
          .set({ amount: originalStructureAmount })
          .where(
            and(
              eq(feeStructures.academicYearId, activeYearId),
              eq(feeStructures.hostelId, hostel.id),
              eq(feeStructures.categoryId, open.id),
            ),
          );
      }
    }
    await db
      .delete(auditLogs)
      .where(
        and(
          gte(auditLogs.createdAt, started),
          inArray(auditLogs.action, [
            "fee_structure.upsert",
            "fee_assignment.generate",
            "fee_payment.submit",
            "fee_payment.verify",
            "document.verify",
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
