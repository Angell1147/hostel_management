"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@hostel/ui";
import { trpc } from "@/lib/trpc";

const MANAGE_ROLES = ["administrator", "rector", "warden", "mess_manager"];

function formatDateTime(value: string | Date | null) {
  if (!value) return "-";
  return new Date(value).toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function categoryClass(category: string) {
  if (category === "urgent" || category === "curfew") return "nb-tag nb-tag--red";
  if (category === "mess") return "nb-tag nb-tag--orange";
  if (category === "fees") return "nb-tag nb-tag--yellow";
  return "nb-tag";
}

export default function NoticesPage() {
  const utils = trpc.useUtils();
  const me = trpc.auth.me.useQuery(undefined, { retry: false });
  const list = trpc.notices.list.useQuery(undefined, { retry: false });
  const unread = trpc.notices.unreadCount.useQuery(undefined, { retry: false });
  const markAll = trpc.notices.markAllRead.useMutation({
    onSuccess: () => {
      utils.notices.list.invalidate();
      utils.notices.unreadCount.invalidate();
    },
  });
  const autoMarked = useRef(false);

  useEffect(() => {
    if (!autoMarked.current && unread.data && unread.data > 0) {
      autoMarked.current = true;
      markAll.mutate();
    }
  }, [unread.data, markAll]);

  const roles = me.data?.assignments.map((assignment) => assignment.role) ?? [];
  const canManage = roles.some((role) => MANAGE_ROLES.includes(role));

  if (me.isLoading || list.isLoading) {
    return <main className="mx-auto max-w-5xl px-6 py-12">Loading notices...</main>;
  }

  if (me.error || list.error) {
    const unauthorized = me.error?.data?.code === "UNAUTHORIZED";
    return (
      <main className="mx-auto max-w-3xl space-y-6 px-6 py-12">
        <Card>
          <CardHeader>
            <CardTitle>{unauthorized ? "Sign in required" : "Could not load notices"}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <p>{unauthorized ? "Sign in to read hostel notices." : list.error?.message}</p>
            <Link className="nb-btn nb-btn--primary" href={unauthorized ? "/login" : "/dashboard"}>
              {unauthorized ? "Go to sign in" : "Back to dashboard"}
            </Link>
          </CardContent>
        </Card>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-5xl space-y-6 px-6 py-12">
      <header className="space-y-2">
        <p className="nb-tag nb-tag--yellow">M5 - Notices</p>
        <h1 className="text-3xl font-bold tracking-tight">Notice board</h1>
        <p className="text-sm font-medium text-muted-foreground">
          College, block and mess notices. Opening this board marks visible notices as read.
        </p>
        <div className="flex flex-wrap gap-3 text-sm">
          <Link className="nb-link" href="/dashboard">
            Back to dashboard
          </Link>
          {canManage ? (
            <Link className="nb-link" href="/notices/manage">
              Notice manager
            </Link>
          ) : null}
          <Link className="nb-link" href="/complaints">
            Complaints
          </Link>
        </div>
      </header>

      {unread.data && unread.data > 0 ? (
        <p className="nb-alert">{unread.data} unread notice{unread.data === 1 ? "" : "s"}</p>
      ) : null}
      {markAll.error ? <p className="nb-alert">{markAll.error.message}</p> : null}

      {list.data?.length === 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>No active notices</CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            New college, block and mess notices will appear here.
          </CardContent>
        </Card>
      ) : null}

      {list.data?.map((notice) => (
        <Card key={notice.id} className={notice.pinned ? "nb-card--paper" : undefined}>
          <CardHeader>
            <div className="flex flex-wrap items-center gap-2">
              <span className={categoryClass(notice.category)}>{notice.category}</span>
              <span className="nb-tag">{notice.scope}</span>
              {notice.pinned ? <span className="nb-tag nb-tag--yellow">pinned</span> : null}
              {notice.readAt ? <span className="nb-tag nb-tag--green">read</span> : null}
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
              <span>By {notice.authorName ?? "Hostel office"}</span>
              <span>Published {formatDateTime(notice.publishAt ?? notice.createdAt)}</span>
              {notice.editedAt ? <span>Edited {formatDateTime(notice.editedAt)}</span> : null}
              {notice.expiresAt ? <span>Expires {formatDateTime(notice.expiresAt)}</span> : null}
            </div>
          </CardContent>
        </Card>
      ))}
    </main>
  );
}
