import "dotenv/config";
import { and, count, eq, gt, gte, inArray, isNull } from "drizzle-orm";
import { createCaller } from "@hostel/api";
import { auth, type Session } from "@hostel/auth";
import { client, db } from "@hostel/db";
import {
  academicYears,
  allocations,
  allotmentOffers,
  auditLogs,
  hostels,
  messes,
  roleAssignments,
  session,
  user,
  watchmanAssignments,
  zones,
} from "@hostel/db/schema";

const STAFF_ID = "m7-admin-staff";
const SECOND_ADMIN_ID = "m7-admin-second";
const STAFF_EMAIL = "m7.staff@vjti.ac.in";
const SECOND_ADMIN_EMAIL = "m7.admin2@vjti.ac.in";
const LOGIN_EMAIL = "m7.login@vjti.ac.in";
const LOGIN_PASSWORD = "ChangeMe123!";
const TEST_YEAR = "2040-41";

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

async function cleanupUsers() {
  await db
    .delete(user)
    .where(inArray(user.email, [STAFF_EMAIL, SECOND_ADMIN_EMAIL, LOGIN_EMAIL]));
  // Audit rows outlive the users; clear leftovers from an interrupted run so
  // the per-entity counts below stay exact.
  await db.delete(auditLogs).where(inArray(auditLogs.entityId, [STAFF_ID, SECOND_ADMIN_ID]));
}

async function main() {
  const started = new Date();
  let originalYearId: string | null = null;

  try {
    await cleanupUsers();
    await db.delete(academicYears).where(eq(academicYears.label, TEST_YEAR));

    const [admin] = await db.select().from(user).where(eq(user.email, "admin@vjti.ac.in")).limit(1);
    const [wardenA] = await db
      .select()
      .from(user)
      .where(eq(user.email, "warden.a@vjti.ac.in"))
      .limit(1);
    assert(admin && wardenA, "seeded admin/warden exist");

    const [hostelA] = await db.select().from(hostels).where(eq(hostels.code, "A")).limit(1);
    const [mess1] = await db.select().from(messes).where(eq(messes.code, "M1")).limit(1);
    const [zonePg] = await db.select().from(zones).where(eq(zones.code, "PG")).limit(1);
    assert(hostelA && mess1 && zonePg, "seeded hostel/mess/zone exist");

    const [activeYear] = await db
      .select()
      .from(academicYears)
      .where(eq(academicYears.isActive, true))
      .limit(1);
    assert(activeYear, "active academic year exists");
    originalYearId = activeYear.id;

    await db.insert(user).values([
      { id: STAFF_ID, name: "M7 Smoke Staff", email: STAFF_EMAIL, emailVerified: true },
      {
        id: SECOND_ADMIN_ID,
        name: "M7 Smoke Admin",
        email: SECOND_ADMIN_EMAIL,
        emailVerified: true,
      },
    ]);
    await db.insert(roleAssignments).values([
      { userId: STAFF_ID, role: "student" },
      { userId: SECOND_ADMIN_ID, role: "administrator" },
    ]);

    const adminCaller = createCaller({
      db,
      session: sessionFor(admin.id, admin.name, admin.email),
      headers: new Headers(),
    });
    const secondAdmin = createCaller({
      db,
      session: sessionFor(SECOND_ADMIN_ID, "M7 Smoke Admin", SECOND_ADMIN_EMAIL),
      headers: new Headers(),
    });
    const warden = createCaller({
      db,
      session: sessionFor(wardenA.id, wardenA.name, wardenA.email),
      headers: new Headers(),
    });
    const staff = createCaller({
      db,
      session: sessionFor(STAFF_ID, "M7 Smoke Staff", STAFF_EMAIL),
      headers: new Headers(),
    });

    // RBAC
    await expectFailure(() => warden.admin.users({}), "FORBIDDEN", "warden cannot list users");
    await expectFailure(() => warden.admin.auditLog({}), "FORBIDDEN", "warden cannot read audit");
    await expectFailure(
      () => warden.admin.createYear({ label: TEST_YEAR, startsOn: "2040-07-01", endsOn: "2041-06-30" }),
      "FORBIDDEN",
      "warden cannot create years",
    );

    const options = await adminCaller.admin.scopeOptions();
    assert(
      options.roles.every((row) => (row.role as string) !== "student"),
      "student role is not admin-managed",
    );

    // Role assignment with scopes
    await expectFailure(
      () => adminCaller.admin.assignRole({ userId: STAFF_ID, role: "warden" }),
      "BAD_REQUEST",
      "warden needs a hostel",
    );
    await adminCaller.admin.assignRole({ userId: STAFF_ID, role: "warden", hostelId: hostelA.id });
    await expectFailure(
      () => adminCaller.admin.assignRole({ userId: STAFF_ID, role: "warden", hostelId: hostelA.id }),
      "CONFLICT",
      "duplicate warden assignment",
    );
    await expectFailure(
      () => adminCaller.admin.assignRole({ userId: STAFF_ID, role: "rector", hostelId: hostelA.id }),
      "CONFLICT",
      "one rector per hostel",
    );
    await expectFailure(
      () => adminCaller.admin.assignRole({ userId: STAFF_ID, role: "mess_staff" }),
      "BAD_REQUEST",
      "mess staff needs a mess",
    );
    await adminCaller.admin.assignRole({ userId: STAFF_ID, role: "mess_staff", messId: mess1.id });
    await adminCaller.admin.assignRole({ userId: STAFF_ID, role: "accountant", hostelId: hostelA.id });
    await adminCaller.admin.assignRole({ userId: STAFF_ID, role: "watchman", zoneId: zonePg.id });
    await expectFailure(
      () => adminCaller.admin.assignRole({ userId: STAFF_ID, role: "watchman", zoneId: zonePg.id }),
      "CONFLICT",
      "duplicate watchman zone",
    );

    const accountantRow = await db
      .select({ hostelId: roleAssignments.hostelId })
      .from(roleAssignments)
      .where(and(eq(roleAssignments.userId, STAFF_ID), eq(roleAssignments.role, "accountant")));
    assert(
      accountantRow.length === 1 && accountantRow[0]!.hostelId === null,
      "global roles ignore a passed hostel",
    );

    const [listed] = await adminCaller.admin.users({ query: STAFF_EMAIL });
    assert(listed, "staff user is searchable");
    const roles = listed.assignments.map((row) => `${row.role}:${row.scopeLabel}`);
    assert(roles.includes("warden:Block A"), "warden scope shown");
    assert(roles.includes(`mess_staff:${mess1.name}`), "mess scope shown");
    assert(roles.includes(`watchman:${zonePg.name}`), "watchman zone shown");
    assert(roles.includes("student:All hostels"), "student role listed");

    const studentRow = listed.assignments.find((row) => row.role === "student");
    assert(studentRow, "student assignment present");
    await expectFailure(
      () => adminCaller.admin.revokeRole({ kind: "role", id: studentRow.id }),
      "BAD_REQUEST",
      "student role cannot be revoked",
    );

    const zoneRow = listed.assignments.find((row) => row.kind === "zone");
    assert(zoneRow, "watchman zone assignment present");
    await adminCaller.admin.revokeRole({ kind: "zone", id: zoneRow.id });
    const [watchmanLeft] = await db
      .select({ value: count() })
      .from(roleAssignments)
      .where(and(eq(roleAssignments.userId, STAFF_ID), eq(roleAssignments.role, "watchman")));
    const [zonesLeft] = await db
      .select({ value: count() })
      .from(watchmanAssignments)
      .where(eq(watchmanAssignments.userId, STAFF_ID));
    assert(
      watchmanLeft?.value === 0 && zonesLeft?.value === 0,
      "revoking the last zone removes the watchman role",
    );

    const wardenRow = listed.assignments.find((row) => row.role === "warden");
    assert(wardenRow, "warden assignment present");
    await adminCaller.admin.revokeRole({ kind: "role", id: wardenRow.id });

    // Administrator safety rails
    const [ownAdmin] = await db
      .select({ id: roleAssignments.id })
      .from(roleAssignments)
      .where(and(eq(roleAssignments.userId, admin.id), eq(roleAssignments.role, "administrator")))
      .limit(1);
    assert(ownAdmin, "seeded admin assignment exists");
    await expectFailure(
      () => adminCaller.admin.revokeRole({ kind: "role", id: ownAdmin.id }),
      "BAD_REQUEST",
      "cannot revoke own administrator role",
    );
    await expectFailure(
      () => adminCaller.admin.setDisabled({ userId: admin.id, disabled: true }),
      "BAD_REQUEST",
      "cannot disable self",
    );

    // Disable / enable
    await db.insert(session).values({
      id: "m7-admin-staff-session",
      token: "m7-admin-staff-token",
      userId: STAFF_ID,
      expiresAt: new Date(Date.now() + 3600_000),
    });
    assert((await staff.auth.me()).user.id === STAFF_ID, "staff can call before disable");
    await adminCaller.admin.setDisabled({ userId: STAFF_ID, disabled: true });
    const [sessionsLeft] = await db
      .select({ value: count() })
      .from(session)
      .where(eq(session.userId, STAFF_ID));
    assert(sessionsLeft?.value === 0, "disabling ends the user's sessions");
    await expectFailure(() => staff.auth.me(), "UNAUTHORIZED", "disabled user is blocked");
    await adminCaller.admin.setDisabled({ userId: STAFF_ID, disabled: false });
    assert((await staff.auth.me()).user.id === STAFF_ID, "re-enabled user can call again");

    await adminCaller.admin.setDisabled({ userId: SECOND_ADMIN_ID, disabled: true });
    await expectFailure(
      () => secondAdmin.admin.users({}),
      "UNAUTHORIZED",
      "disabled admin loses access",
    );
    await adminCaller.admin.setDisabled({ userId: SECOND_ADMIN_ID, disabled: false });
    const [secondAdminRow] = await db
      .select({ id: roleAssignments.id })
      .from(roleAssignments)
      .where(eq(roleAssignments.userId, SECOND_ADMIN_ID))
      .limit(1);
    await adminCaller.admin.revokeRole({ kind: "role", id: secondAdminRow!.id });

    // Login is blocked for a disabled account (Better-Auth session hook)
    process.env.SEED_STAFF_SIGNUP = "1";
    const signup = await auth.api.signUpEmail({
      body: { email: LOGIN_EMAIL, password: LOGIN_PASSWORD, name: "M7 Login" },
    });
    delete process.env.SEED_STAFF_SIGNUP;
    assert(signup?.user?.id, "login test account created");
    await db.update(user).set({ disabledAt: new Date() }).where(eq(user.id, signup.user.id));
    let loginBlocked = false;
    try {
      await auth.api.signInEmail({ body: { email: LOGIN_EMAIL, password: LOGIN_PASSWORD } });
    } catch {
      loginBlocked = true;
    }
    assert(loginBlocked, "disabled account cannot sign in");
    await db.update(user).set({ disabledAt: null }).where(eq(user.id, signup.user.id));
    const login = await auth.api.signInEmail({
      body: { email: LOGIN_EMAIL, password: LOGIN_PASSWORD },
    });
    assert(login?.token, "re-enabled account can sign in");

    // Audit log viewer
    const assigned = await adminCaller.admin.auditLog({ action: "role.assign", entityId: STAFF_ID });
    assert(assigned.total === 4, `four role.assign entries (got ${assigned.total})`);
    assert(assigned.rows[0]?.actorEmail === admin.email, "audit rows carry the actor");
    const byActor = await adminCaller.admin.auditLog({ actor: "admin@vjti", entityId: STAFF_ID });
    assert(byActor.total >= 6, "actor filter matches admin actions");
    const paged = await adminCaller.admin.auditLog({
      entityId: STAFF_ID,
      pageSize: 10,
      page: 0,
    });
    assert(paged.rows.length <= 10 && paged.total >= paged.rows.length, "audit pagination");
    const facets = await adminCaller.admin.auditFacets();
    assert(
      facets.actions.includes("role.assign") && facets.actions.includes("user.disable"),
      "audit facets list actions",
    );

    // Academic years
    await expectFailure(
      () => adminCaller.admin.createYear({ label: "2040-42", startsOn: "2040-07-01", endsOn: "2041-06-30" }),
      "BAD_REQUEST",
      "label must be consecutive years",
    );
    await expectFailure(
      () =>
        adminCaller.admin.createYear({
          label: TEST_YEAR,
          startsOn: activeYear.startsOn,
          endsOn: activeYear.endsOn,
        }),
      "CONFLICT",
      "overlapping year rejected",
    );
    await expectFailure(
      () => adminCaller.admin.createYear({ label: TEST_YEAR, startsOn: "2041-06-30", endsOn: "2040-07-01" }),
      "BAD_REQUEST",
      "end after start",
    );
    const created = await adminCaller.admin.createYear({
      label: TEST_YEAR,
      startsOn: "2040-07-01",
      endsOn: "2041-06-30",
    });
    assert(created.isActive === false, "new year starts inactive");
    await expectFailure(
      () => adminCaller.admin.createYear({ label: TEST_YEAR, startsOn: "2045-07-01", endsOn: "2046-06-30" }),
      "CONFLICT",
      "duplicate label rejected",
    );

    const [residentsBefore] = await db
      .select({ value: count() })
      .from(allocations)
      .where(isNull(allocations.endDate));
    const [pendingOffers] = await db
      .select({ value: count() })
      .from(allotmentOffers)
      .where(
        and(
          eq(allotmentOffers.academicYearId, activeYear.id),
          eq(allotmentOffers.status, "pending"),
          gt(allotmentOffers.expiresAt, new Date()),
        ),
      );

    if ((pendingOffers?.value ?? 0) > 0) {
      await expectFailure(
        () => adminCaller.admin.activateYear({ yearId: created.id }),
        "PRECONDITION_FAILED",
        "pending offers block activation",
      );
    } else {
      const switched = await adminCaller.admin.activateYear({ yearId: created.id });
      assert(switched.previous === activeYear.label, "activation reports the previous year");
      const active = await db
        .select({ id: academicYears.id })
        .from(academicYears)
        .where(eq(academicYears.isActive, true));
      assert(active.length === 1 && active[0]!.id === created.id, "exactly one active year");
      const [residentsAfter] = await db
        .select({ value: count() })
        .from(allocations)
        .where(isNull(allocations.endDate));
      assert(
        residentsAfter?.value === residentsBefore?.value,
        "residents keep their beds across the year switch",
      );
      await expectFailure(
        () => adminCaller.admin.activateYear({ yearId: created.id }),
        "BAD_REQUEST",
        "already-active year",
      );
      await adminCaller.admin.activateYear({ yearId: activeYear.id });
    }

    const yearList = await adminCaller.admin.years();
    assert(
      yearList.years.some((row) => row.label === TEST_YEAR) &&
        yearList.years.find((row) => row.id === activeYear.id)?.isActive,
      "years list shows the new year and the restored active year",
    );

    console.log("M7 admin smoke test passed", {
      roleAssignEntries: assigned.total,
      auditActions: facets.actions.length,
      activeResidents: yearList.activeResidents,
      yearSwitchTested: (pendingOffers?.value ?? 0) === 0,
    });
  } finally {
    if (originalYearId) {
      await db.update(academicYears).set({ isActive: false }).where(eq(academicYears.isActive, true));
      await db
        .update(academicYears)
        .set({ isActive: true })
        .where(eq(academicYears.id, originalYearId));
    }
    await db.delete(academicYears).where(eq(academicYears.label, TEST_YEAR));
    await cleanupUsers();
    await db
      .delete(auditLogs)
      .where(
        and(
          gte(auditLogs.createdAt, started),
          inArray(auditLogs.action, [
            "role.assign",
            "role.revoke",
            "user.disable",
            "user.enable",
            "academic_year.create",
            "academic_year.activate",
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
