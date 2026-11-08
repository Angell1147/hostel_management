import Link from "next/link";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { createCaller, createContext } from "@hostel/api";
import { defaultLocale, isLocale, translate, type Locale, type MessageKey } from "@hostel/i18n";
import { LanguagePicker } from "@/components/language-picker";
import { SignOutButton } from "@/components/sign-out-button";
import { LOCALE_COOKIE } from "@/lib/locale-cookie";
import { hasStaffRole, hasStudentRole } from "@/lib/roles";
import {
  AccountantPanel,
  AdminPanel,
  AllocatorPanel,
  MessManagerPanel,
  MessStaffPanel,
  RectorPanel,
  StudentPanel,
  WardenPanel,
  WatchmanPanel,
} from "./panels";
import { RememberTab } from "./remember-tab";
import { DASHBOARD_TAB_COOKIE, TABS, tabsFor, type TabId } from "./tabs";

export const dynamic = "force-dynamic";

type Caller = ReturnType<typeof createCaller>;

// Only the open tab's data is loaded.
async function renderPanel(caller: Caller, tab: TabId) {
  switch (tab) {
    case "student":
      return <StudentPanel data={await caller.dashboard.student()} />;
    case "warden":
      return <WardenPanel data={await caller.dashboard.warden()} />;
    case "rector":
      return <RectorPanel data={await caller.dashboard.rector()} />;
    case "mess_manager":
      return <MessManagerPanel data={await caller.dashboard.messManager()} />;
    case "mess_staff":
      return <MessStaffPanel data={await caller.dashboard.messStaff()} />;
    case "watchman":
      return <WatchmanPanel data={await caller.dashboard.watchman()} />;
    case "allocator":
      return <AllocatorPanel data={await caller.dashboard.allocator()} />;
    case "accountant":
      return <AccountantPanel data={await caller.dashboard.accountant()} />;
    case "administrator":
      return <AdminPanel data={await caller.dashboard.admin()} />;
  }
}

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const requestHeaders = await headers();
  const ctx = await createContext({ headers: requestHeaders });

  if (!ctx.session) {
    redirect("/login");
  }

  const caller = createCaller(ctx);
  const [me, profile, params, cookieStore] = await Promise.all([
    caller.auth.me(),
    caller.students.myProfile(),
    searchParams,
    cookies(),
  ]);

  const roleList = me.assignments.map((assignment) => assignment.role);
  const isStaff = hasStaffRole(roleList);
  const isStudent = hasStudentRole(roleList);

  // Saved language first, then the cookie mirror; staff default to English (D-98).
  const cookieLocale = cookieStore.get(LOCALE_COOKIE)?.value ?? "";
  const savedLocale = me.user.locale;
  const locale: Locale =
    savedLocale && isLocale(savedLocale)
      ? savedLocale
      : isLocale(cookieLocale)
        ? cookieLocale
        : defaultLocale;
  const t = (key: MessageKey) => translate(locale, key);
  const needsLanguage = me.user.locale === null && isStudent && !isStaff;

  // ?tab= wins, then the remembered tab, then the first tab the user holds.
  const available = tabsFor(roleList, Boolean(profile.profile));
  const requested = params.tab ?? cookieStore.get(DASHBOARD_TAB_COOKIE)?.value;
  const active = available.find((id) => id === requested) ?? available[0]!;
  const tab = TABS.find((entry) => entry.id === active)!;

  return (
    <main className="mx-auto max-w-5xl space-y-6 px-6 py-12">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2">
          <p className="nb-tag nb-tag--yellow">{t("dashboardSubtitle")}</p>
          <h1 className="text-3xl font-bold tracking-tight">
            {t("welcome")}, {me.user.name}
          </h1>
          <p className="text-sm font-medium text-muted-foreground">{me.user.email}</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {!needsLanguage ? <LanguagePicker current={locale} firstTime={false} /> : null}
          <SignOutButton label={t("signOut")} />
        </div>
      </header>

      {needsLanguage ? <LanguagePicker current={locale} firstTime /> : null}

      {available.length > 1 ? (
        <nav className="nb-tabs" aria-label="Dashboard roles">
          {available.map((id) => (
            <Link
              key={id}
              href={`/dashboard?tab=${id}`}
              className={`nb-tab ${id === active ? "nb-tab--active" : ""}`}
              aria-current={id === active ? "page" : undefined}
            >
              {TABS.find((entry) => entry.id === id)!.label}
            </Link>
          ))}
        </nav>
      ) : null}
      <RememberTab tab={active} />

      {tab.scanner ? (
        <Link className="nb-btn nb-btn--primary nb-btn--lg w-full justify-center" href={tab.scanner.href}>
          {tab.scanner.label}
        </Link>
      ) : null}

      {await renderPanel(caller, active)}

      <section className="space-y-2">
        <h2 className="text-sm font-bold uppercase tracking-wider">Tools</h2>
        <div className="flex flex-wrap gap-2">
          {tab.tools.map((tool) => (
            <Link key={tool.href} className="nb-btn nb-btn--secondary nb-btn--sm" href={tool.href}>
              {tool.label}
            </Link>
          ))}
          <Link className="nb-btn nb-btn--secondary nb-btn--sm" href="/notifications">
            Notifications
          </Link>
        </div>
      </section>
    </main>
  );
}
