"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Card, CardContent, CardHeader, CardTitle } from "@hostel/ui";
import { trpc } from "@/lib/trpc";

const PAGE_SIZE = 20;

const CATEGORY_LABEL: Record<string, string> = {
  allotment: "Allotment",
  outpass: "Outpass",
  mess: "Mess",
  fees: "Fees",
  documents: "Documents",
  notice: "Notice",
  complaint: "Complaint",
  marketplace: "Marketplace",
  approval: "Approval",
  attendance: "Attendance",
};

function formatDateTime(value: string | Date) {
  return new Date(value).toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function NotificationsPage() {
  const router = useRouter();
  const utils = trpc.useUtils();
  const [page, setPage] = useState(0);
  const [unreadOnly, setUnreadOnly] = useState(false);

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
            <CardTitle>Sign in required</CardTitle>
          </CardHeader>
          <CardContent>
            <Link className="nb-btn nb-btn--primary" href="/login">
              Go to sign in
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
        <p className="nb-tag nb-tag--yellow">M7 - Notifications</p>
        <h1 className="text-3xl font-bold tracking-tight">Notifications</h1>
        <p className="text-sm font-medium text-muted-foreground">
          Updates about your hostel, mess, fees and requests. Kept for 90 days.
        </p>
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <Link className="nb-link" href="/dashboard">
            Back to dashboard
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
            Unread only
          </label>
          <Button
            type="button"
            className="nb-btn--secondary nb-btn--sm"
            disabled={markAllRead.isPending}
            onClick={() => markAllRead.mutate()}
          >
            Mark all as read
          </Button>
        </div>
      </header>

      {list.error ? <p className="nb-alert">{list.error.message}</p> : null}
      {list.isLoading ? <p className="text-sm">Loading notifications...</p> : null}
      {list.data && list.data.rows.length === 0 ? (
        <Card>
          <CardContent className="pt-6 text-sm text-muted-foreground">
            {unreadOnly ? "Nothing unread." : "No notifications yet."}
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
                  {!row.readAt ? <span className="nb-tag nb-tag--red">new</span> : null}
                  <span className="nb-tag">{CATEGORY_LABEL[row.category] ?? row.category}</span>
                </span>
                <span className="text-xs text-muted-foreground">
                  {formatDateTime(row.createdAt)}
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
            Newer
          </Button>
          <span className="text-xs font-medium">
            Page {page + 1} of {lastPage + 1}
          </span>
          <Button
            type="button"
            className="nb-btn--secondary nb-btn--sm"
            disabled={page >= lastPage}
            onClick={() => setPage(page + 1)}
          >
            Older
          </Button>
        </div>
      ) : null}
    </main>
  );
}
