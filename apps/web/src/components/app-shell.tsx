import Link from "next/link";
import type { ReactNode } from "react";
import type { MessageKey } from "@hostel/i18n";
import { SignOutButton } from "@/components/sign-out-button";
import { LanguagePicker } from "@/components/language-picker";
import type { Locale } from "@hostel/i18n";

type NavItem = { href: string; label: string; active?: boolean; badge?: number };
type NavSection = { title: string; items: NavItem[] };

export function AppShell({
  title,
  subtitle,
  userName,
  userMeta,
  sections,
  actions,
  children,
  locale,
  showLanguagePicker,
  signOutLabel,
}: {
  title: string;
  subtitle?: string;
  userName: string;
  userMeta?: string;
  sections: NavSection[];
  actions?: ReactNode;
  children: ReactNode;
  locale: Locale;
  showLanguagePicker: boolean;
  signOutLabel: string;
}) {
  const initials = userName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("") || "U";

  return (
    <div className="min-h-screen bg-gray-100">
      <div className="flex min-h-screen">
        <aside className="hidden w-64 flex-col bg-slate-900 text-slate-200 lg:flex">
          <div className="flex items-center gap-3 border-b border-white/10 px-5 py-5">
            <img src="/logo.jpg" alt="Nivara logo" className="h-10 w-10 rounded-full bg-white object-cover ring-1 ring-white/20" />
            <div>
              <div className="text-sm font-bold text-white">Nivara</div>
              <div className="text-xs text-slate-400">VJTI Hostel</div>
            </div>
          </div>

          <nav className="flex-1 overflow-y-auto px-3 py-4">
            {sections.map((section) => (
              <div key={section.title} className="mb-4">
                <div className="px-3 pb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  {section.title}
                </div>
                <div className="space-y-1">
                  {section.items.map((item) => (
                    <Link
                      key={item.href + item.label}
                      href={item.href}
                      className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                        item.active
                          ? "bg-blue-600 text-white"
                          : "text-slate-300 hover:bg-white/5 hover:text-white"
                      }`}
                    >
                      <span className="min-w-0 flex-1 truncate">{item.label}</span>
                      {typeof item.badge === "number" && item.badge > 0 ? (
                        <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${item.active ? "bg-white/20 text-white" : "bg-white/10 text-slate-200"}`}>
                          {item.badge > 99 ? "99+" : item.badge}
                        </span>
                      ) : null}
                    </Link>
                  ))}
                </div>
              </div>
            ))}
          </nav>

          <div className="border-t border-white/10 px-4 py-4">
            <div className="flex items-center gap-3">
              <div className="grid h-9 w-9 place-items-center rounded-full bg-slate-700 text-xs font-bold text-white">
                {initials}
              </div>
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold text-white">{userName}</div>
                {userMeta ? <div className="truncate text-xs text-slate-400">{userMeta}</div> : null}
              </div>
            </div>
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-20 border-b border-gray-200 bg-white/95 backdrop-blur">
            <div className="flex items-center justify-between gap-4 px-4 py-4 sm:px-6 lg:px-8">
              <div className="min-w-0">
                <div className="flex items-center gap-3 lg:hidden mb-1">
                  <img src="/logo.jpg" alt="Nivara logo" className="h-8 w-8 rounded-full bg-white object-cover ring-1 ring-gray-200" />
                  <span className="text-sm font-bold text-gray-900">Nivara</span>
                </div>
                <h1 className="truncate text-2xl font-bold tracking-tight text-gray-900">{title}</h1>
                {subtitle ? <p className="mt-1 text-sm text-gray-500">{subtitle}</p> : null}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {showLanguagePicker ? <LanguagePicker current={locale} firstTime={false} /> : null}
                {actions}
                <SignOutButton label={signOutLabel} />
              </div>
            </div>
          </header>

          <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8">
            <div className="mx-auto max-w-7xl space-y-6">{children}</div>
          </main>
        </div>
      </div>
    </div>
  );
}
