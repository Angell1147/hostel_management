import Link from "next/link";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@hostel/ui";
import { createCaller, createContext } from "@hostel/api";
import { defaultLocale, isLocale, translate, type Locale, type MessageKey } from "@hostel/i18n";
import { LanguagePicker } from "@/components/language-picker";
import { SignOutButton } from "@/components/sign-out-button";
import { LOCALE_COOKIE } from "@/lib/locale-cookie";
import { hasStaffRole, hasStudentRole } from "@/lib/roles";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const requestHeaders = await headers();
  const ctx = await createContext({ headers: requestHeaders });

  if (!ctx.session) {
    redirect("/login");
  }

  const caller = createCaller(ctx);
  const [me, hostelList, profile] = await Promise.all([
    caller.auth.me(),
    caller.hostels.list(),
    caller.students.myProfile(),
  ]);

  const roleList = me.assignments.map((assignment) => assignment.role);
  const roles = new Set(roleList);
  const canAllocate = roles.has("allocator") || roles.has("administrator");
  const canManageStructure = roles.has("rector") || roles.has("administrator");

  const isStaff = hasStaffRole(roleList);
  const isStudent = hasStudentRole(roleList);

  // Saved language first, then the cookie mirror; staff default to English (D-98).
  const cookieLocale = (await cookies()).get(LOCALE_COOKIE)?.value ?? "";
  const savedLocale = me.user.locale;
  const locale: Locale =
    savedLocale && isLocale(savedLocale)
      ? savedLocale
      : isLocale(cookieLocale)
        ? cookieLocale
        : defaultLocale;
  const t = (key: MessageKey) => translate(locale, key);
  const needsLanguage = me.user.locale === null && isStudent && !isStaff;
  const hasStudentProfile = Boolean(profile.profile);
  const showStudentLinks = isStudent || hasStudentProfile;
  const links: Array<{ href: string; label: string; detail: string }> = [];

  if (showStudentLinks) {
    links.push(
      {
        href: "/apply",
        label: "My application",
        detail: profile.application
          ? `status: ${profile.application.status}`
          : "not submitted",
      },
      {
        href: "/offers",
        label: "My offers",
        detail: profile.offer ? "action needed" : "no pending offer",
      },
    );
  }

  links.push(
    {
      href: "/notices",
      label: "Notice board",
      detail: "college, block and mess notices",
    },
    {
      href: "/complaints",
      label: "Complaints desk",
      detail: "anonymous complaints, tracking, staff replies",
    },
    {
      href: "/feedback",
      label: "Food & service feedback",
      detail: "rate meals and hostel services",
    },
  );

  if (
    roles.has("administrator") ||
    roles.has("rector") ||
    roles.has("warden") ||
    roles.has("mess_manager")
  ) {
    links.push({
      href: "/notices/manage",
      label: "Notice manager",
      detail: "publish, schedule, edit, archive",
    });
  }

  if (canAllocate) {
    links.push(
      {
        href: "/allocator",
        label: "Allocator console",
        detail: "verification, ranklist, offers",
      },
      {
        href: "/allocator/import",
        label: "Resident import",
        detail: "load existing residents from CSV",
      },
    );
  }

  if (canManageStructure) {
    links.push({
      href: "/structure",
      label: "Structure manager",
      detail: "hostels, floors, rooms",
    });
  }

  if (showStudentLinks) {
    links.push({
      href: "/mess",
      label: "Mess card",
      detail: "QR, subscription, menu, leaves, bills",
    });
    links.push({
      href: "/fees",
      label: "Hostel fees",
      detail: "assigned fee, payment proof, receipt",
    });
    links.push({
      href: "/documents",
      label: "Document vault",
      detail: "fee proofs and personal documents",
    });
    links.push({
      href: "/outpass",
      label: "Outpass & gate pass",
      detail: "request leave, show QR at the gate",
    });
  }

  if (isStudent) {
    links.push(
      {
        href: "/marketplace",
        label: "Marketplace",
        detail: "buy and sell within your hostel block",
      },
      {
        href: "/marketplace/chats",
        label: "Marketplace chats",
        detail: "message buyers and sellers",
      },
    );
  }

  if (roles.has("administrator")) {
    links.push({
      href: "/admin",
      label: "Admin tools",
      detail: "roles, accounts, audit log, academic years",
    });
    links.push({
      href: "/marketplace/admin",
      label: "Marketplace takedown",
      detail: "moderate student listings",
    });
  }

  if (
    roles.has("warden") ||
    roles.has("rector") ||
    roles.has("administrator")
  ) {
    links.push({
      href: "/security",
      label: "Security desk",
      detail: "attendance, outpasses, visitors, staff leave",
    });
  }

  if (roles.has("watchman") || roles.has("administrator")) {
    links.push({
      href: "/gate",
      label: "Gate desk",
      detail: "scan outpass QR, log visitors",
    });
  }

  if (isStaff) {
    links.push({
      href: "/staff",
      label: "Staff leave",
      detail: "request and approve staff leave",
    });
  }

  if (roles.has("mess_manager") || roles.has("administrator")) {
    links.push({
      href: "/mess/manage",
      label: "Mess manager",
      detail: "menus, rates, leaves, billing",
    });
  }

  if (
    roles.has("accountant") ||
    roles.has("rector") ||
    roles.has("administrator")
  ) {
    links.push({
      href: "/fees/manage",
      label: "Fee manager",
      detail: "structures, assignments, payments, documents",
    });
  }

  if (
    roles.has("mess_staff") ||
    roles.has("mess_manager") ||
    roles.has("administrator")
  ) {
    links.push({
      href: "/mess/scan",
      label: "Mess scanner",
      detail: "scan phone QR, offline queue, manual marks",
    });
  }

  return (
    <main className="mx-auto max-w-5xl space-y-8 px-6 py-12">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2">
          <p className="nb-tag nb-tag--yellow">{t("dashboardSubtitle")}</p>
          <h1 className="text-3xl font-bold tracking-tight">
            {t("welcome")}, {me.user.name}
          </h1>
          <p className="text-sm font-medium text-muted-foreground">
            {me.user.email}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {!needsLanguage ? <LanguagePicker current={locale} firstTime={false} /> : null}
          <SignOutButton label={t("signOut")} />
        </div>
      </header>

      {needsLanguage ? <LanguagePicker current={locale} firstTime /> : null}

      <section className="grid gap-4 sm:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>{t("role")}</CardTitle>
          </CardHeader>
          <CardContent className="text-sm">
            {me.assignments.length === 0 ? (
              <p className="text-muted-foreground">{t("noRoles")}</p>
            ) : (
              <ul className="space-y-2">
                {me.assignments.map((assignment) => (
                  <li
                    key={`${assignment.role}-${assignment.hostelId ?? assignment.messId ?? "global"}`}
                    className="flex flex-wrap items-center gap-2"
                  >
                    <span className="nb-tag">{assignment.role}</span>
                    {assignment.hostelId && (
                      <span className="text-muted-foreground">
                        hostel {assignment.hostelId.slice(0, 8)}
                      </span>
                    )}
                    {assignment.messId && (
                      <span className="text-muted-foreground">
                        mess {assignment.messId.slice(0, 8)}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card className="nb-card--paper">
          <CardHeader>
            <CardTitle>{t("hostels")}</CardTitle>
            <CardDescription>{t("m0Notice")}</CardDescription>
          </CardHeader>
          <CardContent className="text-sm">
            {hostelList.length === 0 ? (
              <p className="text-muted-foreground">
                No hostels seeded yet. Run <code>pnpm db:seed</code>.
              </p>
            ) : (
              <ul className="space-y-2">
                {hostelList.map((hostel) => (
                  <li key={hostel.id} className="nb-row">
                    <span>
                      <span className="font-bold">{hostel.name}</span>
                      <span className="text-muted-foreground">
                        {" "}
                        ({hostel.type})
                      </span>
                    </span>
                    <span className="text-muted-foreground">
                      {hostel.rooms} {t("rooms")} · {hostel.beds} {t("beds")}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </section>

      <section>
        <Card>
          <CardHeader>
            <CardTitle>Quick links</CardTitle>
          </CardHeader>
          <CardContent>
            {isStaff && !showStudentLinks ? (
              <p className="mb-2 text-sm text-muted-foreground">
                Staff account: student application links are hidden.
              </p>
            ) : null}
            <ul className="space-y-2">
              {links.map((link) => (
                <li key={link.href} className="nb-row text-sm">
                  <span>
                    <span className="font-bold">{link.label}</span>
                    <span className="text-muted-foreground">
                      {" "}
                      - {link.detail}
                    </span>
                  </span>
                  <Link className="nb-link" href={link.href}>
                    open
                  </Link>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      </section>
    </main>
  );
}
