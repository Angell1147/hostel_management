"use client";

import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle } from "@hostel/ui";
import { trpc } from "@/lib/trpc";
import { ListingPhoto } from "@/components/listing-photo";
import { hasStudentRole } from "@/lib/roles";
import { useLocale } from "@/lib/locale";
import { formatDateTime } from "@/lib/format";
import { LoadError, isSignedOut } from "@/components/load-error";

export default function MarketplaceChatsPage() {
  const { t, locale } = useLocale();
  const me = trpc.auth.me.useQuery(undefined, { retry: false });
  const roles = me.data?.assignments.map((assignment) => assignment.role) ?? [];
  const isStudent = hasStudentRole(roles);
  const threads = trpc.marketplace.threads.useQuery(undefined, {
    enabled: isStudent,
    retry: false,
    refetchInterval: 10_000,
  });

  if (me.isLoading) {
    return <main className="mx-auto max-w-4xl px-6 py-12">{t("chats.loading")}</main>;
  }

  if (me.error && !isSignedOut(me.error)) {
    return <LoadError onRetry={() => void me.refetch()} />;
  }

  if (me.error || !isStudent) {
    return (
      <main className="mx-auto max-w-3xl space-y-6 px-6 py-12">
        <Card>
          <CardHeader>
            <CardTitle>
              {me.error ? t("shared.signInRequired") : t("sell.studentRequired")}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <p>{t("chats.studentOnly")}</p>
            <Link className="nb-btn nb-btn--primary" href={me.error ? "/login" : "/marketplace"}>
              {me.error ? t("shared.goToSignIn") : t("sell.backToMarket")}
            </Link>
          </CardContent>
        </Card>
      </main>
    );
  }

  const unread = threads.data?.reduce((sum, thread) => sum + thread.unread, 0) ?? 0;

  return (
    <main className="mx-auto max-w-4xl space-y-6 px-6 py-12">
      <header className="space-y-2">
        <p className="nb-tag nb-tag--yellow">{t("chats.tag")}</p>
        <h1 className="text-3xl font-bold tracking-tight">{t("chats.title")}</h1>
        <p className="text-sm font-medium text-muted-foreground">{t("chats.subtitle")}</p>
        <div className="flex flex-wrap gap-3 text-sm">
          <Link className="nb-link" href="/marketplace">
            {t("chats.marketplace")}
          </Link>
          <Link className="nb-link" href="/marketplace/mine">
            {t("chats.myListings")}
          </Link>
          <Link className="nb-link" href="/dashboard">
            {t("chats.dashboard")}
          </Link>
          {unread > 0 ? (
            <span className="nb-tag nb-tag--red">{t("chats.unread", { count: unread })}</span>
          ) : null}
        </div>
      </header>

      {threads.error ? <p className="nb-alert">{threads.error.message}</p> : null}
      {threads.data?.length === 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("chats.none")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p className="text-muted-foreground">{t("chats.noneBody")}</p>
            <Link className="nb-btn nb-btn--primary" href="/marketplace">
              {t("chats.browse")}
            </Link>
          </CardContent>
        </Card>
      ) : null}

      <section className="space-y-3">
        {threads.data?.map((thread) => (
          <Link key={thread.id} href={`/marketplace/chats/${thread.id}`} className="block">
            <Card className={thread.unread > 0 ? "nb-card--paper" : undefined}>
              <CardHeader>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="nb-tag">
                      {t("chats.block", { code: thread.hostelCode })}
                    </span>
                    {thread.unread > 0 ? (
                      <span className="nb-tag nb-tag--red">
                        {t("chats.newCount", { count: thread.unread })}
                      </span>
                    ) : null}
                    {!thread.chatOpen ? <span className="nb-tag">{t("chats.closed")}</span> : null}
                  </div>
                  <span className="text-xs font-medium text-muted-foreground">
                    {formatDateTime(thread.lastMessageAt ?? thread.updatedAt, locale)}
                  </span>
                </div>
                <CardTitle className="pt-1">{thread.listingTitle}</CardTitle>
              </CardHeader>
              <CardContent className="flex items-start gap-3 text-sm">
                {thread.imageUrl ? (
                  <ListingPhoto
                    src={thread.imageUrl}
                    alt={thread.listingTitle}
                    className="h-16 w-16 border-2 border-nb-black object-cover"
                    fallback={
                      <div className="flex h-16 w-16 shrink-0 items-center justify-center border-2 border-nb-black bg-nb-yellow/40 text-[10px] font-bold">
                        {t("chats.noPhoto")}
                      </div>
                    }
                  />
                ) : (
                  <div className="flex h-16 w-16 items-center justify-center border-2 border-nb-black bg-nb-yellow/40 text-[10px] font-bold">
                    {t("chats.noPhoto")}
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <p className="font-bold">{thread.otherName}</p>
                  <p className="line-clamp-2 text-muted-foreground">
                    {thread.lastMessage ?? t("chats.noMessages")}
                  </p>
                </div>
              </CardContent>
            </Card>
          </Link>
        ))}
      </section>
    </main>
  );
}
