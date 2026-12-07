import "dotenv/config";
import { randomUUID } from "node:crypto";
import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import { createCaller } from "@hostel/api";
import { auth } from "@hostel/auth";
import { client, db } from "@hostel/db";
import type { Session } from "@hostel/auth";
import {
  academicYears,
  allocations,
  allotmentGroups,
  applications,
  attendanceNights,
  attendanceRecords,
  blockPreferences,
  complaints,
  complaintTrackingCodes,
  documents,
  feeAssignments,
  feePayments,
  feedback,
  gateLogs,
  groupMembers,
  guardians,
  guestMeals,
  hostels,
  leaveRequests,
  listings,
  mealScans,
  mealSkips,
  messBills,
  messMenus,
  messes,
  notices,
  outpasses,
  registrationWindows,
  reservationCategories,
  roleAssignments,
  settings,
  staffLeaveRequests,
  studentProfiles,
  subscriptions,
  user,
  visitorLogs,
  zones,
} from "@hostel/db/schema";
import { signOutpassToken } from "../packages/api/src/lib/security";

const PASSWORD = "ChangeMe123!";
process.env.SEED_STAFF_SIGNUP = "1";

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

function callerFor(u: { id: string; name: string; email: string }) {
  return createCaller({
    db,
    session: sessionFor(u.id, u.name, u.email),
    headers: new Headers(),
  });
}

function istDate(offsetDays = 0): string {
  const target = new Date(Date.now() + offsetDays * 86_400_000);
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(target);
}

function istMonth(offsetMonths = 0): string {
  const now = new Date();
  const [y, m] = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
  })
    .format(now)
    .split("-")
    .map(Number);
  const d = new Date(Date.UTC(y!, m! - 1 + offsetMonths, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

async function ensureStudentUser(opts: {
  name: string;
  email: string;
}): Promise<{ id: string; name: string; email: string }> {
  const [existing] = await db
    .select({ id: user.id, name: user.name, email: user.email })
    .from(user)
    .where(eq(user.email, opts.email))
    .limit(1);

  if (existing) return existing;

  const created = await auth.api.signUpEmail({
    body: { email: opts.email, password: PASSWORD, name: opts.name },
  });
  if (!created?.user?.id) {
    throw new Error(`Could not create user ${opts.email}`);
  }

  await db
    .update(user)
    .set({ emailVerified: true, locale: "en" })
    .where(eq(user.id, created.user.id));

  await db
    .insert(roleAssignments)
    .values({ userId: created.user.id, role: "student" })
    .onConflictDoNothing();

  return { id: created.user.id, name: opts.name, email: opts.email };
}

const EXTRA_RESIDENTS = [
  {
    name: "Priya Kulkarni",
    email: "dummy.a2_b23@ce.vjti.ac.in",
    rollNumber: "231020011",
    branch: "Computer Engineering",
    admissionYear: "2023",
    studyYear: "3",
    isDsy: "false",
    gender: "female",
    hostelCode: "A",
    phone: "9820100011",
    cgpa: "8.95",
  },
  {
    name: "Sneha Patil",
    email: "dummy.e2_b24@it.vjti.ac.in",
    rollNumber: "241080012",
    branch: "Information Technology",
    admissionYear: "2024",
    studyYear: "2",
    isDsy: "false",
    gender: "female",
    hostelCode: "E",
    phone: "9820100012",
    cgpa: "8.40",
  },
  {
    name: "Rohan Deshmukh",
    email: "dummy.c2_b23@ce.vjti.ac.in",
    rollNumber: "231020013",
    branch: "Computer Engineering",
    admissionYear: "2023",
    studyYear: "3",
    isDsy: "false",
    gender: "male",
    hostelCode: "C",
    phone: "9820100013",
    cgpa: "9.10",
  },
  {
    name: "Siddharth Joshi",
    email: "dummy.c3_b24@me.vjti.ac.in",
    rollNumber: "241050014",
    branch: "Mechanical Engineering",
    admissionYear: "2024",
    studyYear: "2",
    isDsy: "false",
    gender: "male",
    hostelCode: "C",
    phone: "9820100014",
    cgpa: "7.85",
  },
  {
    name: "Vikram Sawant",
    email: "dummy.d2_b24@ee.vjti.ac.in",
    rollNumber: "241030015",
    branch: "Electrical Engineering",
    admissionYear: "2024",
    studyYear: "2",
    isDsy: "false",
    gender: "male",
    hostelCode: "D",
    phone: "9820100015",
    cgpa: "8.20",
  },
] as const;

const DUMMY_APPLICANTS = [
  {
    name: "Aarav Mehta",
    email: "dummy.app1_b25@it.vjti.ac.in",
    rollNumber: "251080021",
    branch: "Information Technology",
    admissionYear: 2025,
    studyYear: 1,
    gender: "male" as const,
    cetPercentile: "98.45",
    cgpa: "8.60",
    categoryCode: "OBC",
    status: "applied" as const,
    prefs: ["C", "D", "PG"],
  },
  {
    name: "Kabir Nair",
    email: "dummy.app2_b25@ce.vjti.ac.in",
    rollNumber: "251020022",
    branch: "Computer Engineering",
    admissionYear: 2025,
    studyYear: 1,
    gender: "male" as const,
    cetPercentile: "96.80",
    cgpa: "8.15",
    categoryCode: "SCST",
    status: "applied" as const,
    prefs: ["C", "D"],
  },
  {
    name: "Ishaan Verma",
    email: "dummy.app3_b25@it.vjti.ac.in",
    rollNumber: "251080023",
    branch: "Information Technology",
    admissionYear: 2025,
    studyYear: 1,
    gender: "male" as const,
    cetPercentile: "99.10",
    cgpa: "9.25",
    categoryCode: "OPEN",
    status: "verified" as const,
    prefs: ["C", "D", "PG"],
  },
  {
    name: "Ananya Rao",
    email: "dummy.app4_b25@ce.vjti.ac.in",
    rollNumber: "251020024",
    branch: "Computer Engineering",
    admissionYear: 2025,
    studyYear: 1,
    gender: "female" as const,
    cetPercentile: "98.90",
    cgpa: "9.05",
    categoryCode: "JK",
    status: "verified" as const,
    prefs: ["A", "E"],
  },
  {
    name: "Riya Sharma",
    email: "dummy.app5_b25@ee.vjti.ac.in",
    rollNumber: "251030025",
    branch: "Electrical Engineering",
    admissionYear: 2025,
    studyYear: 1,
    gender: "female" as const,
    cetPercentile: "94.20",
    cgpa: "8.30",
    categoryCode: "PWD",
    status: "verified" as const,
    prefs: ["A", "E"],
  },
  {
    name: "Devansh Kale",
    email: "dummy.app6_b25@me.vjti.ac.in",
    rollNumber: "251050026",
    branch: "Mechanical Engineering",
    admissionYear: 2025,
    studyYear: 1,
    gender: "male" as const,
    cetPercentile: "93.50",
    cgpa: "8.10",
    categoryCode: "ORPHAN",
    status: "verified" as const,
    prefs: ["C", "D", "PG"],
  },
];

const WEEKLY_MENU_TEMPLATE: Array<{
  meal: "breakfast" | "lunch" | "dinner";
  dishes: string[];
  veg: boolean[];
}> = [
  {
    meal: "breakfast",
    dishes: [
      "Aloo Paratha & Curd",
      "Poha & Sev",
      "Idli Sambar & Chutney",
      "Upma & Banana",
      "Masala Dosa & Chutney",
      "Misal Pav",
      "Chole Bhature",
    ],
    veg: [true, true, true, true, true, true, true],
  },
  {
    meal: "lunch",
    dishes: [
      "Paneer Butter Masala, Dal Fry, Rice, Roti",
      "Rajma Chawal, Jeera Aloo, Salad",
      "Chole Masala, Methi Dal, Roti, Rice",
      "Veg Kolhapuri, Dal Tadka, Rice, Chapati",
      "Kadhi Pakora, Bhindi Fry, Jeera Rice",
      "Veg Pulao, Raita, Dal Makhani",
      "Special Thali: Paneer Tikka, Sweet, Pulao, Puri",
    ],
    veg: [true, true, true, true, true, true, true],
  },
  {
    meal: "dinner",
    dishes: [
      "Mix Veg, Moong Dal, Chapati, Rice",
      "Egg Curry / Paneer Bhurji, Dal, Rice, Roti",
      "Aloo Gobi, Toor Dal, Chapati, Rice",
      "Veg Biryani & Mirchi Salan",
      "Chicken Masala / Matar Paneer, Dal, Roti",
      "Baingan Bharta, Dal Fry, Bhakri, Rice",
      "Pav Bhaji & Masala Khichdi",
    ],
    veg: [true, false, true, true, false, true, true],
  },
];

async function main() {
  console.log("Seeding comprehensive dummy data...");

  const [activeYear] = await db
    .select()
    .from(academicYears)
    .where(eq(academicYears.isActive, true))
    .limit(1);
  if (!activeYear) {
    throw new Error("Active academic year not found. Run pnpm db:seed first.");
  }

  // 1. Open registration & fee windows for the active year + open mess subscriptions
  console.log("1. Opening registration/fee windows & mess subscriptions...");
  await db
    .update(registrationWindows)
    .set({
      registrationOpensAt: new Date("2026-06-01T00:00:00+05:30"),
      registrationClosesAt: new Date("2027-06-30T23:59:59+05:30"),
      feeOpensAt: new Date("2026-06-01T00:00:00+05:30"),
      feeClosesAt: new Date("2027-06-30T23:59:59+05:30"),
    })
    .where(eq(registrationWindows.academicYearId, activeYear.id));

  await db.update(messes).set({ subscriptionOpen: true });

  await db
    .insert(settings)
    .values({ key: "mess.allowInterMess", value: true })
    .onConflictDoNothing();
  await db
    .insert(settings)
    .values({
      key: "allotment.quotas",
      value: {
        enabled: true,
        percentages: { OPEN: 50, OBC: 19, SCST: 20, JK: 5, PWD: 5, ORPHAN: 1 },
      },
    })
    .onConflictDoUpdate({
      target: settings.key,
      set: {
        value: {
          enabled: true,
          percentages: { OPEN: 50, OBC: 19, SCST: 20, JK: 5, PWD: 5, ORPHAN: 1 },
        },
        updatedAt: new Date(),
      },
    });

  // Load reference rows
  const hostelRows = await db.select().from(hostels);
  const hostelByCode = new Map(hostelRows.map((h) => [h.code, h]));
  const messRows = await db.select().from(messes);
  const messByCode = new Map(messRows.map((m) => [m.code, m]));
  const zoneRows = await db.select().from(zones);
  const zoneByCode = new Map(zoneRows.map((z) => [z.code, z]));
  const categoryRows = await db.select().from(reservationCategories);
  const categoryByCode = new Map(categoryRows.map((c) => [c.code, c]));
  const openCategory = categoryByCode.get("OPEN");

  const staffEmails = [
    "admin@vjti.ac.in",
    "allocator@vjti.ac.in",
    "rector.a@vjti.ac.in",
    "warden.a@vjti.ac.in",
    "accounts@vjti.ac.in",
    "mess1@vjti.ac.in",
    "mess2@vjti.ac.in",
    "mess3@vjti.ac.in",
    "messstaff1@vjti.ac.in",
    "messstaff2@vjti.ac.in",
    "watchman.girls@vjti.ac.in",
    "watchman.c@vjti.ac.in",
  ];
  const staffList = await db
    .select({ id: user.id, name: user.name, email: user.email })
    .from(user)
    .where(inArray(user.email, staffEmails));
  const staffByEmail = new Map(staffList.map((s) => [s.email, s]));

  const admin = staffByEmail.get("admin@vjti.ac.in")!;
  const allocator = staffByEmail.get("allocator@vjti.ac.in")!;
  const rectorA = staffByEmail.get("rector.a@vjti.ac.in")!;
  const wardenA = staffByEmail.get("warden.a@vjti.ac.in")!;
  const accountant = staffByEmail.get("accounts@vjti.ac.in")!;
  const mess1Mgr = staffByEmail.get("mess1@vjti.ac.in")!;
  const mess2Mgr = staffByEmail.get("mess2@vjti.ac.in")!;
  const mess3Mgr = staffByEmail.get("mess3@vjti.ac.in")!;
  const mess2Staff = staffByEmail.get("messstaff2@vjti.ac.in")!;
  const watchmanGirls = staffByEmail.get("watchman.girls@vjti.ac.in")!;
  const watchmanC = staffByEmail.get("watchman.c@vjti.ac.in")!;

  if (!admin || !allocator || !wardenA || !accountant || !mess1Mgr || !mess2Mgr || !watchmanC) {
    throw new Error("Required seeded staff missing. Run pnpm db:seed first.");
  }

  // 2. Import extra dummy residents (if not already allocated)
  console.log("2. Ensuring dummy residents & profiles...");
  const allocatorCaller = callerFor(allocator);
  const existingExtra = await db
    .select({ email: user.email })
    .from(user)
    .where(inArray(user.email, EXTRA_RESIDENTS.map((r) => r.email)));
  const existingExtraSet = new Set(existingExtra.map((r) => r.email));

  const toImport = EXTRA_RESIDENTS.filter((r) => !existingExtraSet.has(r.email));
  if (toImport.length > 0) {
    const res = await allocatorCaller.allocations.importResidents({
      defaultPassword: PASSWORD,
      rows: toImport.map((r) => ({
        name: r.name,
        email: r.email,
        rollNumber: r.rollNumber,
        branch: r.branch,
        admissionYear: r.admissionYear,
        studyYear: r.studyYear,
        isDsy: r.isDsy,
        gender: r.gender,
        hostelCode: r.hostelCode,
        phone: r.phone,
      })),
    });
    console.log("  imported extra residents:", res.summary);
  }

  // Update CGPA, category, bloodGroup, address, and guardians on all test + dummy residents
  const residentEmails = [
    "testresidenta_b23@it.vjti.ac.in",
    "testresidente_b23@ce.vjti.ac.in",
    "testresidentc_b23@it.vjti.ac.in",
    "testresidentd_b23@ce.vjti.ac.in",
    "testresidentpg_b23@me.vjti.ac.in",
    ...EXTRA_RESIDENTS.map((r) => r.email),
  ];

  const residentRows = await db
    .select({
      userId: user.id,
      name: user.name,
      email: user.email,
      profileId: studentProfiles.id,
      rollNumber: studentProfiles.rollNumber,
      cgpa: studentProfiles.cgpa,
      reservationCategoryId: studentProfiles.reservationCategoryId,
      hostelId: allocations.hostelId,
      roomId: allocations.roomId,
    })
    .from(user)
    .innerJoin(studentProfiles, eq(studentProfiles.userId, user.id))
    .innerJoin(allocations, and(eq(allocations.studentId, studentProfiles.id), isNull(allocations.endDate)))
    .where(inArray(user.email, residentEmails));

  const residentByEmail = new Map(residentRows.map((r) => [r.email, r]));
  const extraCgpaMap = new Map(EXTRA_RESIDENTS.map((r) => [r.email, r.cgpa]));

  for (const r of residentRows) {
    await db
      .update(user)
      .set({ locale: "en" })
      .where(and(eq(user.id, r.userId), isNull(user.locale)));

    const cgpa = r.cgpa ?? extraCgpaMap.get(r.email as (typeof EXTRA_RESIDENTS)[number]["email"]) ?? "8.50";
    await db
      .update(studentProfiles)
      .set({
        cgpa,
        reservationCategoryId: r.reservationCategoryId ?? openCategory?.id ?? null,
        bloodGroup: "O+",
        address: "Matunga East, Mumbai 400019",
      })
      .where(eq(studentProfiles.id, r.profileId));

    const existingGuardian = await db
      .select({ id: guardians.id })
      .from(guardians)
      .where(eq(guardians.studentId, r.profileId))
      .limit(1);

    if (existingGuardian.length === 0) {
      await db.insert(guardians).values({
        studentId: r.profileId,
        name: `Parent of ${r.name}`,
        relation: "Parent",
        phone1: "9820990001",
        address: "Pune, Maharashtra",
      });
    }
  }

  // 3. Seed dummy applicants (with applications, block preferences & groups)
  console.log("3. Seeding dummy applicants (applied & verified)...");
  for (const appSpec of DUMMY_APPLICANTS) {
    const u = await ensureStudentUser({ name: appSpec.name, email: appSpec.email });
    let [profile] = await db
      .select()
      .from(studentProfiles)
      .where(eq(studentProfiles.userId, u.id))
      .limit(1);

    const catId = categoryByCode.get(appSpec.categoryCode)?.id ?? openCategory?.id ?? null;

    if (!profile) {
      [profile] = await db
        .insert(studentProfiles)
        .values({
          userId: u.id,
          rollNumber: appSpec.rollNumber,
          branch: appSpec.branch,
          admissionYear: appSpec.admissionYear,
          studyYear: appSpec.studyYear,
          gender: appSpec.gender,
          phone: "9820200001",
          address: "Nagpur, Maharashtra",
          bloodGroup: "B+",
          cetPercentile: appSpec.cetPercentile,
          cgpa: appSpec.cgpa,
          status: "applicant",
          reservationCategoryId: catId,
        })
        .returning();
    } else if (catId) {
      await db
        .update(studentProfiles)
        .set({ reservationCategoryId: catId })
        .where(eq(studentProfiles.id, profile.id));
    }

    const existingMarksheet = await db
      .select({ id: documents.id })
      .from(documents)
      .where(and(eq(documents.studentId, profile!.id), eq(documents.type, "marksheet")))
      .limit(1);

    if (existingMarksheet.length === 0) {
      await db.insert(documents).values({
        studentId: profile!.id,
        type: "marksheet",
        fileUrl: `https://example.com/docs/${appSpec.rollNumber}-marksheet.pdf`,
        verified: appSpec.status === "verified",
        verifiedById: appSpec.status === "verified" ? allocator.id : null,
      });
    }

    const existingApp = await db
      .select()
      .from(applications)
      .where(
        and(
          eq(applications.studentId, profile!.id),
          eq(applications.academicYearId, activeYear.id),
        ),
      )
      .limit(1);

    if (existingApp.length === 0) {
      const [createdApp] = await db
        .insert(applications)
        .values({
          studentId: profile!.id,
          academicYearId: activeYear.id,
          status: appSpec.status,
        })
        .returning();

      for (let idx = 0; idx < appSpec.prefs.length; idx++) {
        const h = hostelByCode.get(appSpec.prefs[idx]!);
        if (h) {
          await db.insert(blockPreferences).values({
            applicationId: createdApp!.id,
            hostelId: h.id,
            rank: idx + 1,
          });
        }
      }

      const [group] = await db
        .insert(allotmentGroups)
        .values({
          leaderStudentId: profile!.id,
          academicYearId: activeYear.id,
          avgCgpa: appSpec.cgpa,
          status: "forming",
        })
        .returning();

      await db.insert(groupMembers).values({
        groupId: group!.id,
        studentId: profile!.id,
      });
    }
  }

  // 4. M2 Mess: menus, subscriptions, scans, leaves, bills
  console.log("4. Seeding Mess menus, subscriptions, scans, leaves & bills...");
  const messManagerMap: Array<[string, { id: string; name: string; email: string }]> = [
    ["M1", mess1Mgr],
    ["M2", mess2Mgr],
    ["M3", mess3Mgr],
  ];

  for (const [code, mgr] of messManagerMap) {
    const m = messByCode.get(code);
    if (!m) continue;
    const existingMenus = await db
      .select({ id: messMenus.id })
      .from(messMenus)
      .where(eq(messMenus.messId, m.id))
      .limit(1);

    if (existingMenus.length === 0) {
      const mgrCaller = callerFor(mgr);
      const items = WEEKLY_MENU_TEMPLATE.flatMap((slot) =>
        slot.dishes.map((dish, dayOfWeek) => ({
          dayOfWeek,
          meal: slot.meal,
          name: dish,
          isVeg: slot.veg[dayOfWeek] ?? true,
        })),
      );
      const menu = await mgrCaller.mess.menuSave({
        messId: m.id,
        title: `${code} Weekly Menu`,
        weekStart: istDate(-((new Date().getDay() + 6) % 7)),
        items,
      });
      await mgrCaller.mess.menuPublish({ menuId: menu.id });
    }
  }

  const hostelCodeById = new Map(hostelRows.map((h) => [h.id, h.code]));
  const messCodeForHostel = (code: string) =>
    code === "A" || code === "E" ? "M1" : code === "PG" ? "M3" : "M2";

  const currentMonth = istMonth(0);
  const prevMonth = istMonth(-1);

  for (const r of residentRows) {
    const hCode = hostelCodeById.get(r.hostelId) ?? "C";
    const m = messByCode.get(messCodeForHostel(hCode));
    if (!m) continue;

    for (const month of [prevMonth, currentMonth]) {
      await db
        .insert(subscriptions)
        .values({ userId: r.userId, messId: m.id, month })
        .onConflictDoNothing();
    }
  }

  // Sample meal scans for today/yesterday in M2
  const mess2 = messByCode.get("M2");
  const resC = residentByEmail.get("testresidentc_b23@it.vjti.ac.in");
  const resC2 = residentByEmail.get("dummy.c2_b23@ce.vjti.ac.in");
  const resA = residentByEmail.get("testresidenta_b23@it.vjti.ac.in");
  const resA2 = residentByEmail.get("dummy.a2_b23@ce.vjti.ac.in");
  const resD = residentByEmail.get("testresidentd_b23@ce.vjti.ac.in");
  const resE = residentByEmail.get("testresidente_b23@ce.vjti.ac.in");

  if (mess2 && resC && resC2) {
    const today = istDate(0);
    const yesterday = istDate(-1);
    const scanSamples = [
      {
        scanId: `dummy-scan-c1-bf-${today}`,
        userId: resC.userId,
        messId: mess2.id,
        meal: "breakfast" as const,
        status: "ok" as const,
        counted: true,
        scannedAt: new Date(`${today}T08:30:00+05:30`),
      },
      {
        scanId: `dummy-scan-c2-bf-${today}`,
        userId: resC2.userId,
        messId: mess2.id,
        meal: "breakfast" as const,
        status: "ok" as const,
        counted: true,
        scannedAt: new Date(`${today}T08:45:00+05:30`),
      },
      {
        scanId: `dummy-scan-c1-lun-${yesterday}`,
        userId: resC.userId,
        messId: mess2.id,
        meal: "lunch" as const,
        status: "manual" as const,
        counted: true,
        overrideById: mess2Staff.id,
        scannedAt: new Date(`${yesterday}T13:15:00+05:30`),
      },
    ];
    for (const s of scanSamples) {
      await db.insert(mealScans).values(s).onConflictDoNothing();
    }

    const existingGuest = await db
      .select({ id: guestMeals.id })
      .from(guestMeals)
      .where(eq(guestMeals.messId, mess2.id))
      .limit(1);
    if (existingGuest.length === 0) {
      await db.insert(guestMeals).values([
        {
          messId: mess2.id,
          meal: "lunch",
          guestName: "Rahul Kulkarni (Visiting Alumni)",
          guestPhone: "9820881100",
          payerType: "outside",
          amount: "36.00",
          recordedById: mess2Staff.id,
        },
        {
          messId: mess2.id,
          meal: "dinner",
          guestName: "Omkar Deshpande (Extra Plate)",
          guestPhone: "9820882200",
          payerType: "student_extra",
          amount: "36.00",
          recordedById: mess2Staff.id,
        },
      ]);
    }
  }

  // Mess leave requests (1 pending future, 1 approved past with meal_skip)
  if (resC) {
    const existingLeaves = await db
      .select({ id: leaveRequests.id })
      .from(leaveRequests)
      .where(eq(leaveRequests.userId, resC.userId))
      .limit(1);
    if (existingLeaves.length === 0) {
      const prevMid1 = `${prevMonth}-14`;
      const prevMid2 = `${prevMonth}-15`;
      await db.insert(leaveRequests).values([
        {
          userId: resC.userId,
          fromDate: prevMid1,
          toDate: prevMid2,
          reason: "Family function at Pune",
          status: "approved",
          autoApproved: true,
        },
        {
          userId: resC.userId,
          fromDate: istDate(5),
          toDate: istDate(11),
          reason: "Winter internship travel",
          status: "pending",
          autoApproved: false,
        },
      ]);
      if (mess2) {
        for (const d of [prevMid1, prevMid2]) {
          for (const meal of ["breakfast", "lunch", "dinner"] as const) {
            await db
              .insert(mealSkips)
              .values({ userId: resC.userId, messId: mess2.id, date: d, meal, source: "leave" })
              .onConflictDoNothing();
          }
        }
      }
    }
  }

  if (resA) {
    const existingA = await db
      .select({ id: leaveRequests.id })
      .from(leaveRequests)
      .where(eq(leaveRequests.userId, resA.userId))
      .limit(1);
    if (existingA.length === 0) {
      await db.insert(leaveRequests).values({
        userId: resA.userId,
        fromDate: istDate(3),
        toDate: istDate(9),
        reason: "Home visit",
        status: "pending",
        autoApproved: false,
      });
    }
  }

  // Generate & issue previous month's mess bills across M1, M2, M3
  for (const [code, mgr] of messManagerMap) {
    const m = messByCode.get(code);
    if (!m) continue;
    const existingBill = await db
      .select({ id: messBills.id })
      .from(messBills)
      .where(and(eq(messBills.messId, m.id), eq(messBills.month, prevMonth)))
      .limit(1);

    if (existingBill.length === 0) {
      const mgrCaller = callerFor(mgr);
      await mgrCaller.mess.billsGenerate({ messId: m.id, month: prevMonth });
      await mgrCaller.mess.billsIssue({ messId: m.id, month: prevMonth });
      const bills = await db
        .select()
        .from(messBills)
        .where(and(eq(messBills.messId, m.id), eq(messBills.month, prevMonth)))
        .orderBy(asc(messBills.id));
      if (bills[0]) {
        await mgrCaller.mess.billsSetStatus({ billId: bills[0].id, status: "paid" });
      }
    }
  }

  // 5. M3 Fees & Documents
  console.log("5. Seeding Fees, Payments, Receipts & Documents...");
  const accountantCaller = callerFor(accountant);
  await accountantCaller.fees.generateAssignments({});

  // Verified + receipt for resC and resA2
  for (const res of [resC, resA2]) {
    if (!res) continue;
    const [assignment] = await db
      .select()
      .from(feeAssignments)
      .where(
        and(
          eq(feeAssignments.studentId, res.profileId),
          eq(feeAssignments.academicYearId, activeYear.id),
        ),
      )
      .limit(1);
    if (assignment && assignment.status === "unpaid") {
      const studentCaller = callerFor({ id: res.userId, name: res.name, email: res.email });
      const payment = await studentCaller.fees.submitPayment({
        payerName: res.name,
        amount: Number(assignment.amount),
        paidAt: istDate(-2),
        transactionRef: `SB${res.rollNumber}`,
        receiptUrl: `https://example.com/sb-collect/${res.rollNumber}.pdf`,
      });
      await accountantCaller.fees.verifyPayment({ paymentId: payment.id, approve: true });
    }
  }

  // Submitted (awaiting Accountant verification) for resA and resC2
  for (const res of [resA, resC2]) {
    if (!res) continue;
    const [assignment] = await db
      .select()
      .from(feeAssignments)
      .where(
        and(
          eq(feeAssignments.studentId, res.profileId),
          eq(feeAssignments.academicYearId, activeYear.id),
        ),
      )
      .limit(1);
    if (assignment && assignment.status === "unpaid") {
      const existingPending = await db
        .select({ id: feePayments.id })
        .from(feePayments)
        .where(eq(feePayments.feeAssignmentId, assignment.id))
        .limit(1);
      if (existingPending.length === 0) {
        const studentCaller = callerFor({ id: res.userId, name: res.name, email: res.email });
        await studentCaller.fees.submitPayment({
          payerName: res.name,
          amount: Number(assignment.amount),
          paidAt: istDate(-1),
          transactionRef: `SB${res.rollNumber}`,
          receiptUrl: `https://example.com/sb-collect/${res.rollNumber}.pdf`,
        });
      }
    }
  }

  // Sample Documents
  for (const res of [resA, resC, resC2]) {
    if (!res) continue;
    const existingDoc = await db
      .select({ id: documents.id })
      .from(documents)
      .where(eq(documents.studentId, res.profileId))
      .limit(1);
    if (existingDoc.length === 0) {
      await db.insert(documents).values([
        {
          studentId: res.profileId,
          type: "id_proof",
          fileUrl: `https://example.com/docs/${res.rollNumber}-aadhaar.pdf`,
          verified: res.email === resC?.email,
          verifiedById: res.email === resC?.email ? rectorA.id : null,
        },
        {
          studentId: res.profileId,
          type: "admission_letter",
          fileUrl: `https://example.com/docs/${res.rollNumber}-cap.pdf`,
          verified: true,
          verifiedById: allocator.id,
        },
      ]);
    }
  }

  // 6. M4 Security: Outpasses, Gate Logs, Attendance, Visitors, Staff Leave
  console.log("6. Seeding Security outpasses, attendance, visitors & staff leave...");
  const wardenACaller = callerFor(wardenA);
  const watchmanCCaller = callerFor(watchmanC);
  const watchmanGirlsCaller = callerFor(watchmanGirls);
  const adminCaller = callerFor(admin);

  // Pending outpass for Block A (resA)
  if (resA) {
    const existingOut = await db
      .select({ id: outpasses.id })
      .from(outpasses)
      .where(eq(outpasses.studentId, resA.profileId))
      .limit(1);
    if (existingOut.length === 0) {
      await callerFor({ id: resA.userId, name: resA.name, email: resA.email }).security.outpass.create({
        destination: "Thane West",
        placeOfStay: "Uncle's Residence",
        reason: "Weekend family visit",
        guardianName: "Sunil Kulkarni",
        guardianPhone: "9820990001",
        leaveAt: new Date(Date.now() + 3600_000 * 4),
        expectedReturnAt: new Date(Date.now() + 3600_000 * 52),
      });
    }
  }

  // Approved outpass ready for Gate OUT scan in Girls zone (resA2)
  if (resA2) {
    const existingOut = await db
      .select({ id: outpasses.id })
      .from(outpasses)
      .where(eq(outpasses.studentId, resA2.profileId))
      .limit(1);
    if (existingOut.length === 0) {
      const pass = await callerFor({ id: resA2.userId, name: resA2.name, email: resA2.email }).security.outpass.create({
        destination: "Dadar",
        placeOfStay: "Home",
        reason: "Medical checkup",
        guardianName: "Meera Kulkarni",
        guardianPhone: "9820990002",
        leaveAt: new Date(Date.now() + 3600_000),
        expectedReturnAt: new Date(Date.now() + 3600_000 * 24),
      });
      await wardenACaller.security.outpass.decide({
        outpassId: pass.id,
        approve: true,
        remark: "Approved by Warden",
      });
    }
  }

  // Block C outpasses: 1 returned + 1 approved (resC), 1 currently out (resC2), 1 overdue (resC3)
  if (resC) {
    const existingOut = await db
      .select({ id: outpasses.id })
      .from(outpasses)
      .where(eq(outpasses.studentId, resC.profileId))
      .limit(1);
    if (existingOut.length === 0) {
      const passId1 = randomUUID();
      await db.insert(outpasses).values({
        id: passId1,
        studentId: resC.profileId,
        hostelId: resC.hostelId,
        destination: "Pune",
        placeOfStay: "Home, Kothrud",
        reason: "Weekend home visit",
        guardianName: "Rajesh Sharma",
        guardianPhone: "9820990003",
        leaveAt: new Date(Date.now() - 86_400_000 * 4),
        expectedReturnAt: new Date(Date.now() - 86_400_000 * 2),
        approvedById: admin.id,
        decisionRemark: "Approved",
        status: "returned",
        qrToken: signOutpassToken(passId1),
      });
      await db.insert(gateLogs).values([
        {
          outpassId: passId1,
          direction: "out",
          scannedById: watchmanC.id,
          scannedAt: new Date(Date.now() - 86_400_000 * 4),
        },
        {
          outpassId: passId1,
          direction: "in",
          scannedById: watchmanC.id,
          scannedAt: new Date(Date.now() - 86_400_000 * 2 - 3600_000),
        },
      ]);

      // Plus 1 live approved outpass ready for Gate scan
      const pass2 = await callerFor({ id: resC.userId, name: resC.name, email: resC.email }).security.outpass.create({
        destination: "Bandra",
        placeOfStay: "Relative's House",
        reason: "Hackathon participation",
        guardianName: "Rajesh Sharma",
        guardianPhone: "9820990003",
        leaveAt: new Date(Date.now() + 1800_000),
        expectedReturnAt: new Date(Date.now() + 86_400_000),
      });
      await adminCaller.security.outpass.decide({
        outpassId: pass2.id,
        approve: true,
        remark: "Approved",
      });
    }
  }

  if (resC2) {
    const existingOut = await db
      .select({ id: outpasses.id })
      .from(outpasses)
      .where(eq(outpasses.studentId, resC2.profileId))
      .limit(1);
    if (existingOut.length === 0) {
      const pass = await callerFor({ id: resC2.userId, name: resC2.name, email: resC2.email }).security.outpass.create({
        destination: "Andheri",
        placeOfStay: "Home",
        reason: "Dentist appointment",
        guardianName: "Suresh Deshmukh",
        guardianPhone: "9820990004",
        leaveAt: new Date(Date.now() - 3600_000 * 3),
        expectedReturnAt: new Date(Date.now() + 3600_000 * 6),
      });
      await adminCaller.security.outpass.decide({ outpassId: pass.id, approve: true });
      await watchmanCCaller.security.outpass.scan({ token: pass.qrToken });
    }
  }

  const resC3 = residentByEmail.get("dummy.c3_b24@me.vjti.ac.in");
  if (resC3) {
    const existingOut = await db
      .select({ id: outpasses.id })
      .from(outpasses)
      .where(eq(outpasses.studentId, resC3.profileId))
      .limit(1);
    if (existingOut.length === 0) {
      const overdueId = randomUUID();
      await db.insert(outpasses).values({
        id: overdueId,
        studentId: resC3.profileId,
        hostelId: resC3.hostelId,
        destination: "Navi Mumbai",
        placeOfStay: "Home, Vashi",
        reason: "Family event",
        guardianName: "Prakash Joshi",
        guardianPhone: "9820990005",
        leaveAt: new Date(Date.now() - 86_400_000 * 2),
        expectedReturnAt: new Date(Date.now() - 3600_000 * 12),
        approvedById: admin.id,
        decisionRemark: "Approved",
        status: "overdue",
        qrToken: signOutpassToken(overdueId),
      });
      await db.insert(gateLogs).values({
        outpassId: overdueId,
        direction: "out",
        scannedById: watchmanC.id,
        scannedAt: new Date(Date.now() - 86_400_000 * 2),
      });
    }
  }

  // Nightly attendance for Block A (via wardenA) & Block C (direct) for last 2 nights
  const hostelA = hostelByCode.get("A");
  const hostelC = hostelByCode.get("C");
  if (hostelA && resA && resA2) {
    for (const offset of [-2, -1]) {
      const date = istDate(offset);
      const existing = await db
        .select({ id: attendanceNights.id })
        .from(attendanceNights)
        .where(and(eq(attendanceNights.hostelId, hostelA.id), eq(attendanceNights.date, date)))
        .limit(1);
      if (existing.length === 0) {
        await wardenACaller.security.attendance.save({
          hostelId: hostelA.id,
          date,
          records: [
            { studentId: resA.profileId, status: "present" },
            { studentId: resA2.profileId, status: offset === -1 ? "absent" : "present" },
          ],
        });
      }
    }
  }

  if (hostelC && resC && resC2 && resC3) {
    for (const offset of [-2, -1]) {
      const date = istDate(offset);
      const existing = await db
        .select({ id: attendanceNights.id })
        .from(attendanceNights)
        .where(and(eq(attendanceNights.hostelId, hostelC.id), eq(attendanceNights.date, date)))
        .limit(1);
      if (existing.length === 0) {
        const [night] = await db
          .insert(attendanceNights)
          .values({ hostelId: hostelC.id, date, markedById: admin.id })
          .returning();
        await db.insert(attendanceRecords).values([
          { nightId: night!.id, studentId: resC.profileId, status: "present" },
          { nightId: night!.id, studentId: resC2.profileId, status: offset === -1 ? "on_out" : "present" },
          { nightId: night!.id, studentId: resC3.profileId, status: "absent" },
        ]);
      }
    }
  }

  // Visitors
  const zoneGirls = zoneByCode.get("GIRLS");
  const zoneC = zoneByCode.get("C");
  if (zoneGirls && resA) {
    const existingV = await db
      .select({ id: visitorLogs.id })
      .from(visitorLogs)
      .where(eq(visitorLogs.zoneId, zoneGirls.id))
      .limit(1);
    if (existingV.length === 0) {
      await watchmanGirlsCaller.security.visitor.create({
        zoneId: zoneGirls.id,
        name: "Sunita Kulkarni",
        phone: "9820771122",
        idProofNumber: "AADHAAR-4411",
        hostStudentId: resA.profileId,
        purpose: "Dropping winter clothes",
      });
    }
  }
  if (zoneC && resC) {
    const existingV = await db
      .select({ id: visitorLogs.id })
      .from(visitorLogs)
      .where(eq(visitorLogs.zoneId, zoneC.id))
      .limit(1);
    if (existingV.length === 0) {
      const v = await watchmanCCaller.security.visitor.create({
        zoneId: zoneC.id,
        name: "Mahesh Sharma",
        phone: "9820773344",
        idProofNumber: "DL-MH01-8899",
        hostStudentId: resC.profileId,
        purpose: "Parent visit",
      });
      await watchmanCCaller.security.visitor.checkout({ visitorId: v.id });
    }
  }

  // Staff leave requests
  const existingStaffLeave = await db.select({ id: staffLeaveRequests.id }).from(staffLeaveRequests).limit(1);
  if (existingStaffLeave.length === 0) {
    await wardenACaller.security.staffLeave.create({
      fromDate: istDate(4),
      toDate: istDate(5),
      reason: "Personal work",
    });
    const staff1 = staffByEmail.get("messstaff1@vjti.ac.in");
    if (staff1) {
      const req = await callerFor(staff1).security.staffLeave.create({
        fromDate: istDate(7),
        toDate: istDate(8),
        reason: "Medical leave",
      });
      await callerFor(rectorA).security.staffLeave.decide({ requestId: req.id, approve: true });
    }
  }

  // 7. M5 Notices, Complaints & Feedback
  console.log("7. Seeding Notices, Complaints & Feedback...");
  const existingNotice = await db.select({ id: notices.id }).from(notices).limit(1);
  if (existingNotice.length === 0) {
    await adminCaller.notices.create({
      scope: "college",
      category: "general",
      title: "Welcome to Academic Year 2026-27 — Hostel & Mess Guidelines",
      body: "All residents are requested to carry their digital Mess QR and Outpass QR when visiting the mess or main gate. Curfew timings are 10:00 PM on weekdays and 11:00 PM on weekends.",
      pinned: true,
    });
    await adminCaller.notices.create({
      scope: "college",
      category: "fees",
      title: "Hostel Fee Payment & Verification Open",
      body: "Please complete your SB Collect payment and upload the receipt proof under the Fees section before the window closes.",
      pinned: false,
    });
    if (hostelA) {
      await wardenACaller.notices.create({
        scope: "hostel",
        hostelId: hostelA.id,
        category: "urgent",
        title: "Block A Water Supply Maintenance",
        body: "Overhead tank cleaning in Block A will take place tomorrow between 10:00 AM and 1:00 PM.",
        pinned: true,
      });
    }
    if (hostelC) {
      await adminCaller.notices.create({
        scope: "hostel",
        hostelId: hostelC.id,
        category: "general",
        title: "Block C Wi-Fi Router Upgrade",
        body: "New access points are being installed on Floors 2 and 3 this Saturday afternoon.",
        pinned: false,
      });
    }
    const mess1 = messByCode.get("M1");
    if (mess1) {
      await callerFor(mess1Mgr).notices.create({
        scope: "mess",
        messId: mess1.id,
        category: "mess",
        title: "Mess-1 Special Sunday Feast Menu",
        body: "Special Paneer Tikka Thali will be served this Sunday afternoon from 12:00 PM to 2:30 PM.",
        pinned: false,
      });
    }
    if (mess2) {
      await callerFor(mess2Mgr).notices.create({
        scope: "mess",
        messId: mess2.id,
        category: "mess",
        title: "Mess-2 Monthly Subscriptions Open",
        body: "Students in Blocks C & D can now subscribe for the current month directly from the Mess page.",
        pinned: false,
      });
    }
  }

  // Complaints (one per distinct dummy student to stay clean of per-user rate limit)
  const existingComplaint = await db.select({ id: complaints.id }).from(complaints).limit(1);
  if (existingComplaint.length === 0) {
    if (resA) {
      const c1 = await callerFor({ id: resA.userId, name: resA.name, email: resA.email }).complaints.create({
        category: "maintenance",
        body: "Ceiling fan regulator in Block A Room 101 is sparking at speed 3 and needs replacement.",
      });
      console.log("  + maintenance complaint (Block A) code:", c1.code);
    }
    if (resC) {
      const c2 = await callerFor({ id: resC.userId, name: resC.name, email: resC.email }).complaints.create({
        category: "maintenance",
        body: "Bathroom tap on Floor 1 Block C has a continuous leak since yesterday evening.",
      });
      const [tc2] = await db
        .select({ complaintId: complaintTrackingCodes.complaintId })
        .from(complaintTrackingCodes)
        .where(eq(complaintTrackingCodes.code, c2.code))
        .limit(1);
      if (tc2) {
        await adminCaller.complaints.reply({
          complaintId: tc2.complaintId,
          body: "Plumber has replaced the washer and checked the line.",
        });
        await adminCaller.complaints.updateStatus({
          complaintId: tc2.complaintId,
          status: "resolved",
        });
      }
    }
    if (resC2) {
      const c3 = await callerFor({ id: resC2.userId, name: resC2.name, email: resC2.email }).complaints.create({
        category: "mess",
        body: "Drinking water cooler near the Mess-2 washbasin area needs filter servicing soon.",
      });
      const [tc3] = await db
        .select({ complaintId: complaintTrackingCodes.complaintId })
        .from(complaintTrackingCodes)
        .where(eq(complaintTrackingCodes.code, c3.code))
        .limit(1);
      if (tc3) {
        await callerFor(mess2Mgr).complaints.reply({
          complaintId: tc3.complaintId,
          body: "Technician scheduled for tomorrow morning before lunch.",
        });
        await callerFor(mess2Mgr).complaints.updateStatus({
          complaintId: tc3.complaintId,
          status: "in_progress",
        });
      }
      console.log("  + anonymous mess complaint tracking code:", c3.code);
    }
    if (resD) {
      await callerFor({ id: resD.userId, name: resD.name, email: resD.email }).complaints.create({
        category: "hygiene",
        body: "Corridor dustbin on Block D 1st floor was not cleared during the morning round today.",
      });
    }
  }

  // Feedback
  const existingFeedback = await db.select({ id: feedback.id }).from(feedback).limit(1);
  if (existingFeedback.length === 0) {
    const today = istDate(0);
    const yesterday = istDate(-1);
    const feedbackEntries = [
      resC && mess2
        ? {
            studentId: resC.profileId,
            target: "mess" as const,
            messId: mess2.id,
            meal: "breakfast" as const,
            rating: 4,
            comment: "Poha and chutney were fresh and warm.",
            date: today,
          }
        : null,
      resC2 && mess2
        ? {
            studentId: resC2.profileId,
            target: "mess" as const,
            messId: mess2.id,
            meal: "lunch" as const,
            rating: 5,
            comment: "Great paneer gravy today.",
            date: yesterday,
          }
        : null,
      resA && messByCode.get("M1")
        ? {
            studentId: resA.profileId,
            target: "mess" as const,
            messId: messByCode.get("M1")!.id,
            meal: "breakfast" as const,
            rating: 4,
            comment: "Hot idli and sambar.",
            date: today,
          }
        : null,
      resA
        ? {
            studentId: resA.profileId,
            target: "hostel_service" as const,
            messId: null,
            meal: null,
            rating: 5,
            comment: "Housekeeping staff cleaned the wing well.",
            date: today,
          }
        : null,
      resE
        ? {
            studentId: resE.profileId,
            target: "hostel_service" as const,
            messId: null,
            meal: null,
            rating: 4,
            comment: "Hot water geyser working smoothly.",
            date: yesterday,
          }
        : null,
    ].filter((x): x is NonNullable<typeof x> => Boolean(x));

    if (feedbackEntries.length > 0) {
      await db.insert(feedback).values(feedbackEntries);
    }
  }

  // 8. M6 Marketplace Listings & Chats (same-gender visibility: Boys C/D/PG, Girls A/E)
  console.log("8. Seeding Marketplace listings & chats...");
  const existingListings = await db.select({ id: listings.id }).from(listings).limit(1);
  if (existingListings.length === 0) {
    let calcListingId: string | null = null;
    let kettleListingId: string | null = null;

    if (resC2) {
      const l = await callerFor({ id: resC2.userId, name: resC2.name, email: resC2.email }).marketplace.create({
        title: "Casio fx-991EX Scientific Calculator",
        category: "electronics",
        description: "Sparingly used for two semesters, original cover included. Works perfectly.",
        price: 850,
        images: ["https://placehold.co/600x400/fde047/000000?text=Casio+fx-991EX"],
      });
      calcListingId = l.id;
    }
    if (resC) {
      await callerFor({ id: resC.userId, name: resC.name, email: resC.email }).marketplace.create({
        title: "DSA Textbooks Bundle (CLRS + Narasimha)",
        category: "books",
        description: "Clean pages, no highlights. Ideal for SY/TY IT and CE students.",
        price: 600,
        images: ["https://placehold.co/600x400/fde047/000000?text=DSA+Books"],
      });
    }
    if (resD) {
      await callerFor({ id: resD.userId, name: resD.name, email: resD.email }).marketplace.create({
        title: "Hero Sprint Campus Cycle with Lock",
        category: "other",
        description: "Good brakes and tyres, comes with heavy duty number lock.",
        price: 3500,
        images: ["https://placehold.co/600x400/fde047/000000?text=Campus+Cycle"],
      });
    }
    if (resC3) {
      const l = await callerFor({ id: resC3.userId, name: resC3.name, email: resC3.email }).marketplace.create({
        title: "Foldable Study Table + LED Desk Lamp",
        category: "furniture",
        description: "Compact bed-study table with cup holder and rechargeable warm LED lamp.",
        price: 1200,
        images: ["https://placehold.co/600x400/fde047/000000?text=Study+Table"],
      });
      await callerFor({ id: resC3.userId, name: resC3.name, email: resC3.email }).marketplace.updateMine({
        listingId: l.id,
        status: "reserved",
      });
    }

    if (resA2) {
      const l = await callerFor({ id: resA2.userId, name: resA2.name, email: resA2.email }).marketplace.create({
        title: "Prestige 1.5L Electric Kettle",
        category: "electronics",
        description: "Stainless steel body, auto cut-off, great condition.",
        price: 550,
        images: ["https://placehold.co/600x400/fde047/000000?text=Electric+Kettle"],
      });
      kettleListingId = l.id;
    }
    if (resE) {
      await callerFor({ id: resE.userId, name: resE.name, email: resE.email }).marketplace.create({
        title: "Engineering Drawing Mini-Drafter & Kit",
        category: "books",
        description: "Complete first-year EG set with sheet container.",
        price: 400,
        images: ["https://placehold.co/600x400/fde047/000000?text=Mini+Drafter"],
      });
    }
    if (resA) {
      await callerFor({ id: resA.userId, name: resA.name, email: resA.email }).marketplace.create({
        title: "4-Tier Plastic Storage Rack",
        category: "furniture",
        description: "Lightweight, fits neatly next to the hostel cupboard.",
        price: 450,
        images: ["https://placehold.co/600x400/fde047/000000?text=Storage+Rack"],
      });
    }

    // Sample 1:1 chats
    if (calcListingId && resC && resC2) {
      const buyerCaller = callerFor({ id: resC.userId, name: resC.name, email: resC.email });
      const sellerCaller = callerFor({ id: resC2.userId, name: resC2.name, email: resC2.email });
      const thread = await buyerCaller.marketplace.openThread({ listingId: calcListingId });
      await buyerCaller.marketplace.sendMessage({
        threadId: thread.id,
        body: "Hi! Is the calculator still available? Can I check it after evening mess?",
      });
      await sellerCaller.marketplace.sendMessage({
        threadId: thread.id,
        body: "Yes, still available! Drop by Block C Room 101 around 8 PM.",
      });
    }

    if (kettleListingId && resA && resA2) {
      const buyerCaller = callerFor({ id: resA.userId, name: resA.name, email: resA.email });
      const thread = await buyerCaller.marketplace.openThread({ listingId: kettleListingId });
      await buyerCaller.marketplace.sendMessage({
        threadId: thread.id,
        body: "Hey, would ₹500 work for the kettle?",
      });
    }
  }

  console.log("\nDummy data seeded successfully!");
  console.log("Student test logins (password: ChangeMe123!):");
  console.log("  Girls (A / E): testresidenta_b23@it.vjti.ac.in, dummy.a2_b23@ce.vjti.ac.in, testresidente_b23@ce.vjti.ac.in");
  console.log("  Boys (C / D / PG): testresidentc_b23@it.vjti.ac.in, dummy.c2_b23@ce.vjti.ac.in, testresidentd_b23@ce.vjti.ac.in, testresidentpg_b23@me.vjti.ac.in");
  console.log("  Applicants: dummy.app1_b25@it.vjti.ac.in (applied), dummy.app3_b25@it.vjti.ac.in (verified)");
}

main()
  .catch((error) => {
    console.error("Dummy seed failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await client.end({ timeout: 5 });
  });
