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
      className="nb-btn nb-btn--yellow fixed bottom-4 right-4 z-50 gap-2"
      aria-label={
        count > 0 ? t("unreadNotifications", { count }) : t("notifications")
      }
    >
      <span aria-hidden="true">🔔</span>
      <span>{count > 99 ? "99+" : count}</span>
    </Link>
  );
}
