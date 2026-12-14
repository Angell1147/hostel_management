"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useLocale } from "@/lib/locale";
import { trpc } from "@/lib/trpc";

const PUBLIC_PATHS = ["/", "/login", "/verify-email", "/forgot-password"];

// Floating bell on every signed-in page (D-125). Polls like the marketplace chat.
export function NotificationBell() {
  const { t } = useLocale();
  const pathname = usePathname();
  const isPublic = PUBLIC_PATHS.includes(pathname) || pathname === "/notifications";
  const unread = trpc.notifications.unreadCount.useQuery(undefined, {
    enabled: !isPublic,
    retry: false,
    refetchInterval: 30_000,
  });

  if (isPublic || !unread.data) return null;

  const count = unread.data.count;
  return (
    <Link
      href="/notifications"
      className="fixed bottom-5 right-5 z-50 inline-flex items-center gap-2 rounded-full border border-gray-200 bg-white px-4 py-2.5 text-sm font-semibold text-gray-800 shadow-lg hover:bg-gray-50"
      aria-label={
        count > 0 ? t("unreadNotifications", { count }) : t("notifications")
      }
    >
      <span aria-hidden="true" className="text-base">🔔</span>
      <span className="min-w-5 text-center">{count > 99 ? "99+" : count}</span>
      {count > 0 ? <span className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full bg-red-500 ring-2 ring-white" /> : null}
    </Link>
  );
}
