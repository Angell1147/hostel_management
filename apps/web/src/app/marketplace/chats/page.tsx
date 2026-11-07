"use client";

import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle } from "@hostel/ui";
import { trpc } from "@/lib/trpc";
import { hasStudentRole } from "@/lib/roles";

function formatDateTime(value: string | Date | null) {
  if (!value) return "-";
  return new Date(value).toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function MarketplaceChatsPage() {
  const me = trpc.auth.me.useQuery(undefined, { retry: false });
  const roles = me.data?.assignments.map((assignment) => assignment.role) ?? [];
  const isStudent = hasStudentRole(roles);
  const threads = trpc.marketplace.threads.useQuery(undefined, {
    enabled: isStudent,
    retry: false,
    refetchInterval: 10_000,
  });

  if (me.isLoading) {
    return <main className="mx-auto max-w-4xl px-6 py-12">Loading chats...</main>;
  }

  if (me.error || !isStudent) {
    return (
      <main className="mx-auto max-w-3xl space-y-6 px-6 py-12">
        <Card>
          <CardHeader>
            <CardTitle>{me.error ? "Sign in required" : "Student account required"}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <p>Marketplace chats are student-only.</p>
            <Link className="nb-btn nb-btn--primary" href={me.error ? "/login" : "/marketplace"}>
              {me.error ? "Go to sign in" : "Back to marketplace"}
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
        <p className="nb-tag nb-tag--yellow">M6 - Marketplace chats</p>
        <h1 className="text-3xl font-bold tracking-tight">Chats</h1>
        <p className="text-sm font-medium text-muted-foreground">
          Private 1:1 listing chats. This page refreshes every 10 seconds.
        </p>
        <div className="flex flex-wrap gap-3 text-sm">
          <Link className="nb-link" href="/marketplace">
            Marketplace
          </Link>
          <Link className="nb-link" href="/marketplace/mine">
            My listings
          </Link>
          <Link className="nb-link" href="/dashboard">
            Dashboard
          </Link>
          {unread > 0 ? <span className="nb-tag nb-tag--red">{unread} unread</span> : null}
        </div>
      </header>

      {threads.error ? <p className="nb-alert">{threads.error.message}</p> : null}
      {threads.data?.length === 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>No chats yet</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p className="text-muted-foreground">Message a seller from any listing.</p>
            <Link className="nb-btn nb-btn--primary" href="/marketplace">
              Browse marketplace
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
                    <span className="nb-tag">Block {thread.hostelCode}</span>
                    {thread.unread > 0 ? (
                      <span className="nb-tag nb-tag--red">{thread.unread} new</span>
                    ) : null}
                    {!thread.chatOpen ? <span className="nb-tag">closed</span> : null}
                  </div>
                  <span className="text-xs font-medium text-muted-foreground">
                    {formatDateTime(thread.lastMessageAt ?? thread.updatedAt)}
                  </span>
                </div>
                <CardTitle className="pt-1">{thread.listingTitle}</CardTitle>
              </CardHeader>
              <CardContent className="flex items-start gap-3 text-sm">
                {thread.imageUrl ? (
                  <img
                    src={thread.imageUrl}
                    alt={thread.listingTitle}
                    className="h-16 w-16 border-2 border-nb-black object-cover"
                  />
                ) : (
                  <div className="flex h-16 w-16 items-center justify-center border-2 border-nb-black bg-nb-yellow/40 text-[10px] font-bold">
                    No photo
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <p className="font-bold">{thread.otherName}</p>
                  <p className="line-clamp-2 text-muted-foreground">
                    {thread.lastMessage ?? "No messages yet"}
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
