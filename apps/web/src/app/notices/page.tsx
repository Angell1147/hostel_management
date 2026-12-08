"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@hostel/ui";
import { trpc } from "@/lib/trpc";
import { useLocale } from "@/lib/locale";
import { formatDateTime } from "@/lib/format";
import { LoadError, isSignedOut } from "@/components/load-error";
import { enumLabel } from "@/lib/labels";

const MANAGE_ROLES = ["administrator", "rector", "warden", "mess_manager"];

function categoryClass(category: string) {
  if (category === "urgent" || category === "curfew") return "nb-tag nb-tag--red";
  if (category === "mess") return "nb-tag nb-tag--orange";
  if (category === "fees") return "nb-tag nb-tag--yellow";
  return "nb-tag";
}

export default function NoticesPage() {
  const { t, locale } = useLocale();
  const utils = trpc.useUtils();
  const me = trpc.auth.me.useQuery(undefined, { retry: false });
  const list = trpc.notices.list.useQuery(undefined, { retry: false });
  const unread = trpc.notices.unreadCount.useQuery(undefined, { retry: false });
  const markAll = trpc.notices.markAllRead.useMutation({
    onSuccess: () => {
      utils.notices.list.invalidate();
      utils.notices.unreadCount.invalidate();
      // markAllRead also clears notice notifications; refresh the bell now.
      utils.notifications.unreadCount.invalidate();
    },
  });
  const autoMarked = useRef(false);

  // Opening /notices reads them all. Run once per visit even when no notice is
  // unread, so bell notifications left unread from before stay in step.
  useEffect(() => {
    if (!autoMarked.current && unread.data !== undefined) {
      autoMarked.current = true;
      markAll.mutate();
    }
  }, [unread.data, markAll]);

  const roles = me.data?.assignments.map((assignment) => assignment.role) ?? [];
  const canManage = roles.some((role) => MANAGE_ROLES.includes(role));

  if (me.isLoading || list.isLoading) {
    return <main className="mx-auto max-w-5xl px-6 py-12">{t("notices.loading")}</main>;
  }

  const loadError = me.error ?? list.error;
  if (loadError && !isSignedOut(loadError)) {
    return (
      <LoadError
        onRetry={() => {
          void me.refetch();
          void list.refetch();
        }}
      />
    );
  }

  if (me.error || list.error) {
    const unauthorized = me.error?.data?.code === "UNAUTHORIZED";
    return (
      <main className="mx-auto max-w-3xl space-y-6 px-6 py-12">
        <Card>
          <CardHeader>
            <CardTitle>
              {unauthorized ? t("shared.signInRequired") : t("notices.loadFailed")}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <p>{unauthorized ? t("notices.signInToRead") : list.error?.message}</p>
            <Link className="nb-btn nb-btn--primary" href={unauthorized ? "/login" : "/dashboard"}>
              {unauthorized ? t("shared.goToSignIn") : t("shared.backToDashboard")}
            </Link>
          </CardContent>
        </Card>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-5xl space-y-6 px-6 py-12">
      <header className="space-y-2">
        <p className="nb-tag nb-tag--yellow">{t("notices.tag")}</p>
        <h1 className="text-3xl font-bold tracking-tight">{t("notices.title")}</h1>
        <p className="text-sm font-medium text-muted-foreground">{t("notices.subtitle")}</p>
        <div className="flex flex-wrap gap-3 text-sm">
          <Link className="nb-link" href="/dashboard">
            {t("shared.backToDashboard")}
          </Link>
          {canManage ? (
            <Link className="nb-link" href="/notices/manage">
              {t("notices.managerLink")}
            </Link>
          ) : null}
          <Link className="nb-link" href="/complaints">
            {t("notices.complaintsLink")}
          </Link>
        </div>
      </header>

      {unread.data && unread.data > 0 ? (
        <p className="nb-alert">
          {unread.data === 1
            ? t("notices.unreadOne")
            : t("notices.unreadMany", { count: unread.data })}
        </p>
      ) : null}
      {markAll.error ? <p className="nb-alert">{markAll.error.message}</p> : null}

      {list.data?.length === 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("notices.none")}</CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            {t("notices.noneBody")}
          </CardContent>
        </Card>
      ) : null}

      {list.data?.map((notice) => (
        <Card
          key={notice.id}
          id={`notice-${notice.id}`}
          className={`scroll-mt-6 ${notice.pinned ? "nb-card--paper" : ""}`}
        >
          <CardHeader>
            <div className="flex flex-wrap items-center gap-2">
              <span className={categoryClass(notice.category)}>{enumLabel(t, notice.category)}</span>
              {/* Scope "mess" + category "mess" read as "MESS MESS"; show scope only when it adds something. */}
              {notice.scope !== notice.category ? (
                <span className="nb-tag">{enumLabel(t, notice.scope)}</span>
              ) : null}
              {notice.pinned ? (
                <span className="nb-tag nb-tag--yellow">{t("notices.pinned")}</span>
              ) : null}
              {notice.readAt ? (
                <span className="nb-tag nb-tag--green">{t("notices.read")}</span>
              ) : null}
            </div>
            <CardTitle className="pt-2">{notice.title}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p className="whitespace-pre-wrap">{notice.body}</p>
            {notice.attachments.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {notice.attachments.map((attachment) => (
                  <a
                    key={attachment.id}
                    className="nb-link text-xs"
                    href={attachment.fileUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {attachment.fileName}
                  </a>
                ))}
              </div>
            ) : null}
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
              <span>
                {t("notices.by", {
                  name: notice.authorName ?? t("notices.hostelOffice"),
                })}
              </span>
              <span>
                {t("notices.published", {
                  time: formatDateTime(notice.publishAt ?? notice.createdAt, locale, true),
                })}
              </span>
              {notice.editedAt ? (
                <span>
                  {t("notices.edited", { time: formatDateTime(notice.editedAt, locale, true) })}
                </span>
              ) : null}
              {notice.expiresAt ? (
                <span>
                  {t("notices.expires", { time: formatDateTime(notice.expiresAt, locale, true) })}
                </span>
              ) : null}
            </div>
          </CardContent>
        </Card>
      ))}
    </main>
  );
}
