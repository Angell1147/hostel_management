"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Card, CardContent, CardHeader, CardTitle } from "@hostel/ui";
import { trpc } from "@/lib/trpc";
import { useLocale } from "@/lib/locale";
import { formatDateTime } from "@/lib/format";

const PAGE_SIZE = 20;

export default function NotificationsPage() {
  const { t, locale } = useLocale();
  const router = useRouter();
  const utils = trpc.useUtils();
  const [page, setPage] = useState(0);
  const [unreadOnly, setUnreadOnly] = useState(false);

  function categoryLabel(value: string) {
    if (value === "allotment") return t("notifications.catAllotment");
    if (value === "outpass") return t("notifications.catOutpass");
    if (value === "mess") return t("notifications.catMess");
    if (value === "fees") return t("notifications.catFees");
    if (value === "documents") return t("notifications.catDocuments");
    if (value === "notice") return t("notifications.catNotice");
    if (value === "complaint") return t("notifications.catComplaint");
    if (value === "marketplace") return t("notifications.catMarketplace");
    if (value === "approval") return t("notifications.catApproval");
    return t("notifications.catAttendance");
  }

  const list = trpc.notifications.list.useQuery(
    { page, pageSize: PAGE_SIZE, unreadOnly },
    { retry: false },
  );
  const refresh = () => {
    utils.notifications.list.invalidate();
    utils.notifications.unreadCount.invalidate();
  };
  const markRead = trpc.notifications.markRead.useMutation({ onSuccess: refresh });
  const markAllRead = trpc.notifications.markAllRead.useMutation({ onSuccess: refresh });

  if (list.error?.data?.code === "UNAUTHORIZED") {
    return (
      <main className="mx-auto max-w-3xl space-y-6 px-6 py-12">
        <Card>
          <CardHeader>
            <CardTitle>{t("shared.signInRequired")}</CardTitle>
          </CardHeader>
          <CardContent>
            <Link className="nb-btn nb-btn--primary" href="/login">
              {t("shared.goToSignIn")}
            </Link>
          </CardContent>
        </Card>
      </main>
    );
  }

  const total = list.data?.total ?? 0;
  const lastPage = Math.max(0, Math.ceil(total / PAGE_SIZE) - 1);

  return (
    <main className="mx-auto max-w-3xl space-y-6 px-6 py-12">
      <header className="space-y-2">
        <p className="nb-tag nb-tag--yellow">{t("notifications.tag")}</p>
        <h1 className="text-3xl font-bold tracking-tight">{t("notifications.title")}</h1>
        <p className="text-sm font-medium text-muted-foreground">{t("notifications.subtitle")}</p>
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <Link className="nb-link" href="/dashboard">
            {t("shared.backToDashboard")}
          </Link>
          <label className="flex items-center gap-2 font-medium">
            <input
              type="checkbox"
              checked={unreadOnly}
              onChange={(event) => {
                setUnreadOnly(event.target.checked);
                setPage(0);
              }}
            />
            {t("notifications.unreadOnly")}
          </label>
          <Button
            type="button"
            className="nb-btn--secondary nb-btn--sm"
            disabled={markAllRead.isPending}
            onClick={() => markAllRead.mutate()}
          >
            {t("notifications.markAllRead")}
          </Button>
        </div>
      </header>

      {list.error ? <p className="nb-alert">{list.error.message}</p> : null}
      {list.isLoading ? <p className="text-sm">{t("notifications.loading")}</p> : null}
      {list.data && list.data.rows.length === 0 ? (
        <Card>
          <CardContent className="pt-6 text-sm text-muted-foreground">
            {unreadOnly ? t("notifications.nothingUnread") : t("notifications.none")}
          </CardContent>
        </Card>
      ) : null}

      <ul className="space-y-3">
        {list.data?.rows.map((row) => (
          <li key={row.id}>
            <button
              type="button"
              className={`nb-card w-full p-4 text-left ${row.readAt ? "nb-card--white" : "nb-card--paper"}`}
              onClick={() => {
                if (!row.readAt) markRead.mutate({ id: row.id });
                if (row.link) router.push(row.link);
              }}
            >
              <span className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex flex-wrap items-center gap-2">
                  {!row.readAt ? (
                    <span className="nb-tag nb-tag--red">{t("notifications.new")}</span>
                  ) : null}
                  <span className="nb-tag">{categoryLabel(row.category)}</span>
                </span>
                <span className="text-xs text-muted-foreground">
                  {formatDateTime(row.createdAt, locale)}
                </span>
              </span>
              <span className="mt-2 block font-bold">{row.title}</span>
              {row.body ? (
                <span className="mt-1 block text-sm text-muted-foreground">{row.body}</span>
              ) : null}
            </button>
          </li>
        ))}
      </ul>

      {total > PAGE_SIZE ? (
        <div className="flex items-center gap-3">
          <Button
            type="button"
            className="nb-btn--secondary nb-btn--sm"
            disabled={page === 0}
            onClick={() => setPage(page - 1)}
          >
            {t("notifications.newer")}
          </Button>
          <span className="text-xs font-medium">
            {t("notifications.page", { page: page + 1, total: lastPage + 1 })}
          </span>
          <Button
            type="button"
            className="nb-btn--secondary nb-btn--sm"
            disabled={page >= lastPage}
            onClick={() => setPage(page + 1)}
          >
            {t("notifications.older")}
          </Button>
        </div>
      ) : null}
    </main>
  );
}
