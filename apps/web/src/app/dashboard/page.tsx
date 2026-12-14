import Link from "next/link";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { createCaller, createContext } from "@hostel/api";
import { defaultLocale, isLocale, translate, type Locale, type MessageKey } from "@hostel/i18n";
import { AppShell } from "@/components/app-shell";
import { LanguagePicker } from "@/components/language-picker";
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

async function renderPanel(
  caller: Caller,
  tab: TabId,
  t: (key: MessageKey, vars?: Record<string, string | number>) => string,
  locale: Locale,
) {
  switch (tab) {
    case "student":
      return <StudentPanel data={await caller.dashboard.student()} t={t} locale={locale} />;
    case "warden":
      return <WardenPanel data={await caller.dashboard.warden()} t={t} locale={locale} />;
    case "rector":
      return <RectorPanel data={await caller.dashboard.rector()} t={t} locale={locale} />;
    case "mess_manager":
      return <MessManagerPanel data={await caller.dashboard.messManager()} t={t} locale={locale} />;
    case "mess_staff":
      return <MessStaffPanel data={await caller.dashboard.messStaff()} t={t} locale={locale} />;
    case "watchman":
      return <WatchmanPanel data={await caller.dashboard.watchman()} t={t} locale={locale} />;
    case "allocator":
      return <AllocatorPanel data={await caller.dashboard.allocator()} t={t} locale={locale} />;
    case "accountant":
      return <AccountantPanel data={await caller.dashboard.accountant()} t={t} locale={locale} />;
    case "administrator":
      return <AdminPanel data={await caller.dashboard.admin()} t={t} locale={locale} />;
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

  const cookieLocale = cookieStore.get(LOCALE_COOKIE)?.value ?? "";
  const savedLocale = me.user.locale;
  const locale: Locale =
    savedLocale && isLocale(savedLocale)
      ? savedLocale
      : isLocale(cookieLocale)
        ? cookieLocale
        : defaultLocale;
  const t = (key: MessageKey, vars?: Record<string, string | number>) =>
    translate(locale, key, vars);
  const needsLanguage = me.user.locale === null && isStudent && !isStaff;

  const available = tabsFor(roleList, Boolean(profile.profile));
  const requested = params.tab ?? cookieStore.get(DASHBOARD_TAB_COOKIE)?.value;
  const active = available.find((id) => id === requested) ?? available[0]!;
  const tab = TABS.find((entry) => entry.id === active)!;

  const roleLabel = t(TABS.find((entry) => entry.id === active)!.label);
  const sections = [
    {
      title: t("dashboard"),
      items: available.map((id) => ({
        href: `/dashboard?tab=${id}`,
        label: t(TABS.find((entry) => entry.id === id)!.label),
        active: id === active,
      })),
    },
    {
      title: t("tools"),
      items: [
        ...tab.tools.map((tool) => ({ href: tool.href, label: t(tool.label) })),
        { href: "/notifications", label: t("notifications") },
      ],
    },
  ];

  return (
    <AppShell
      title={t("dashboard")}
      subtitle={`${t("welcome")}, ${me.user.name}`}
      userName={me.user.name}
      userMeta={`${roleLabel} · ${me.user.email}`}
      sections={sections}
      locale={locale}
      showLanguagePicker={!needsLanguage}
      signOutLabel={t("signOut")}
      actions={
        tab.scanner ? (
          <Link className="nb-btn nb-btn--primary" href={tab.scanner.href}>
            {t(tab.scanner.label)}
          </Link>
        ) : null
      }
    >
      {needsLanguage ? <LanguagePicker current={locale} firstTime /> : null}

      {available.length > 1 ? (
        <nav className="nb-tabs" aria-label={t("dashboardRoles")}>
          {available.map((id) => (
            <Link
              key={id}
              href={`/dashboard?tab=${id}`}
              className={`nb-tab ${id === active ? "nb-tab--active" : ""}`}
              aria-current={id === active ? "page" : undefined}
            >
              {t(TABS.find((entry) => entry.id === id)!.label)}
            </Link>
          ))}
        </nav>
      ) : null}
      <RememberTab tab={active} />

      {await renderPanel(caller, active, t, locale)}
    </AppShell>
  );
}
