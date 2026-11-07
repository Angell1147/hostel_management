"use client";

import Link from "next/link";
import { useState } from "react";
import { Button, Card, CardContent, CardHeader, CardTitle } from "@hostel/ui";
import { trpc } from "@/lib/trpc";

const CATEGORY_LABEL: Record<string, string> = {
  furniture: "Furniture",
  electronics: "Electronics & appliances",
  books: "Books",
  other: "Other",
};

const STATUS_CLASS: Record<string, string> = {
  available: "nb-tag nb-tag--green",
  reserved: "nb-tag nb-tag--yellow",
  sold: "nb-tag nb-tag--orange",
  removed: "nb-tag nb-tag--red",
};

function formatMoney(value: string | number) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(Number(value));
}

function formatDate(value: string | Date) {
  return new Date(value).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export default function MarketplaceAdminPage() {
  const utils = trpc.useUtils();
  const me = trpc.auth.me.useQuery(undefined, { retry: false });
  const roles = me.data?.assignments.map((assignment) => assignment.role) ?? [];
  const isAdmin = roles.includes("administrator");
  const [message, setMessage] = useState<string | null>(null);

  const list = trpc.marketplace.adminList.useQuery(undefined, {
    enabled: isAdmin,
    retry: false,
  });
  const takedown = trpc.marketplace.takedown.useMutation({
    onSuccess: () => {
      setMessage("Listing taken down.");
      utils.marketplace.adminList.invalidate();
    },
  });

  if (me.isLoading) {
    return <main className="mx-auto max-w-5xl px-6 py-12">Checking access...</main>;
  }

  if (me.error || !isAdmin) {
    return (
      <main className="mx-auto max-w-3xl space-y-6 px-6 py-12">
        <Card>
          <CardHeader>
            <CardTitle>{me.error ? "Sign in required" : "Administrator access required"}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <p>Only the Administrator can take down marketplace listings.</p>
            <Link className="nb-btn nb-btn--primary" href={me.error ? "/login" : "/dashboard"}>
              {me.error ? "Go to sign in" : "Back to dashboard"}
            </Link>
          </CardContent>
        </Card>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-5xl space-y-6 px-6 py-12">
      <header className="space-y-2">
        <p className="nb-tag nb-tag--yellow">M6 - Marketplace</p>
        <h1 className="text-3xl font-bold tracking-tight">Marketplace takedown</h1>
        <p className="text-sm font-medium text-muted-foreground">
          Administrator-only moderation. Taken-down listings disappear for students.
        </p>
        <div className="flex flex-wrap gap-3 text-sm">
          <Link className="nb-link" href="/dashboard">
            Back to dashboard
          </Link>
          <Link className="nb-link" href="/marketplace">
            Marketplace
          </Link>
        </div>
      </header>

      {message ? (
        <p className="nb-alert nb-alert--success" role="status">
          {message}
        </p>
      ) : null}
      {takedown.error ? <p className="nb-alert">{takedown.error.message}</p> : null}
      {list.error ? <p className="nb-alert">{list.error.message}</p> : null}
      {list.data?.length === 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>No listings</CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            Student listings will appear here.
          </CardContent>
        </Card>
      ) : null}

      <section className="grid gap-4 sm:grid-cols-2">
        {list.data?.map((row) => (
          <Card key={row.id}>
            {row.imageUrl ? (
              <img
                src={row.imageUrl}
                alt={row.title}
                className="h-40 w-full border-b-2 border-nb-black object-cover"
              />
            ) : (
              <div className="flex h-40 items-center justify-center border-b-2 border-nb-black bg-nb-yellow/40 font-bold">
                No photo
              </div>
            )}
            <CardHeader>
              <div className="flex flex-wrap items-center gap-2">
                <span className={STATUS_CLASS[row.status] ?? "nb-tag"}>{row.status}</span>
                <span className="nb-tag">{CATEGORY_LABEL[row.category]}</span>
                {row.expired ? <span className="nb-tag nb-tag--red">expired</span> : null}
              </div>
              <CardTitle className="pt-1">{row.title}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <p className="text-xl font-bold">{formatMoney(row.price)}</p>
              <p className="line-clamp-2 text-muted-foreground">{row.description}</p>
              <p className="text-xs text-muted-foreground">
                {row.sellerName ?? "Student"} · Block {row.hostelCode} ·{" "}
                {formatDate(row.createdAt)}
              </p>
              <Button
                type="button"
                className="nb-btn--red"
                disabled={row.status === "removed" || takedown.isPending}
                onClick={() => {
                  if (window.confirm("Take down this listing for all students?")) {
                    takedown.mutate({
                      listingId: row.id,
                      reason: "Administrator takedown",
                    });
                  }
                }}
              >
                {row.status === "removed" ? "Taken down" : "Take down"}
              </Button>
            </CardContent>
          </Card>
        ))}
      </section>
    </main>
  );
}
