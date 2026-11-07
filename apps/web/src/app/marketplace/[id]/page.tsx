"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@hostel/ui";
import { trpc } from "@/lib/trpc";
import { hasStudentRole } from "@/lib/roles";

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

export default function ListingDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const listingId = params?.id ?? "";
  const me = trpc.auth.me.useQuery(undefined, { retry: false });
  const roles = me.data?.assignments.map((assignment) => assignment.role) ?? [];
  const isStudent = hasStudentRole(roles);

  const detail = trpc.marketplace.detail.useQuery(
    { listingId },
    { enabled: isStudent && Boolean(listingId), retry: false },
  );
  const contact = trpc.marketplace.openThread.useMutation({
    onSuccess: (thread) => {
      router.push(`/marketplace/chats/${thread.id}`);
    },
  });

  if (me.isLoading) {
    return <main className="mx-auto max-w-4xl px-6 py-12">Loading listing...</main>;
  }

  if (me.error || !isStudent) {
    return (
      <main className="mx-auto max-w-3xl space-y-6 px-6 py-12">
        <Card>
          <CardHeader>
            <CardTitle>{me.error ? "Sign in required" : "Student account required"}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <p>The marketplace is student-only.</p>
            <Link className="nb-btn nb-btn--primary" href={me.error ? "/login" : "/marketplace"}>
              {me.error ? "Go to sign in" : "Back to marketplace"}
            </Link>
          </CardContent>
        </Card>
      </main>
    );
  }

  if (detail.isLoading) {
    return <main className="mx-auto max-w-4xl px-6 py-12">Loading listing...</main>;
  }

  if (detail.error) {
    return (
      <main className="mx-auto max-w-3xl space-y-6 px-6 py-12">
        <Card>
          <CardHeader>
            <CardTitle>Listing not available</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <p>{detail.error.message}</p>
            <Link className="nb-btn nb-btn--primary" href="/marketplace">
              Back to marketplace
            </Link>
          </CardContent>
        </Card>
      </main>
    );
  }

  const listing = detail.data;
  if (!listing) return null;

  return (
    <main className="mx-auto max-w-5xl space-y-6 px-6 py-12">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-2">
          <p className="nb-tag nb-tag--yellow">M6 - Marketplace</p>
          <h1 className="text-3xl font-bold tracking-tight">{listing.title}</h1>
          <div className="flex flex-wrap gap-2">
            <span className={STATUS_CLASS[listing.status] ?? "nb-tag"}>{listing.status}</span>
            <span className="nb-tag">{CATEGORY_LABEL[listing.category]}</span>
            {listing.expired ? <span className="nb-tag nb-tag--red">expired</span> : null}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link className="nb-btn nb-btn--ghost" href="/marketplace">
            Marketplace
          </Link>
          {listing.isMine ? (
            <Link className="nb-btn nb-btn--secondary" href="/marketplace/mine">
              My listings
            </Link>
          ) : null}
        </div>
      </header>

      {listing.status === "removed" ? (
        <p className="nb-alert">This listing was taken down and is visible to you as the owner.</p>
      ) : null}
      {listing.expired && listing.status !== "removed" ? (
        <p className="nb-alert">
          This listing has expired and is hidden from the marketplace.
          {listing.isMine ? " Renew it from My listings." : ""}
        </p>
      ) : null}

      <section className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-3 lg:col-span-2">
          {listing.images.length === 0 ? (
            <div className="flex h-64 items-center justify-center border-2 border-nb-black bg-nb-yellow/40 font-bold">
              No photos
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {listing.images.map((image, index) => (
                <a
                  key={image.id}
                  href={image.url}
                  target="_blank"
                  rel="noreferrer"
                  className={index === 0 ? "sm:col-span-2" : undefined}
                >
                  <img
                    src={image.url}
                    alt={`${listing.title} photo ${index + 1}`}
                    className="max-h-96 w-full border-2 border-nb-black object-cover"
                  />
                </a>
              ))}
            </div>
          )}

          <Card>
            <CardHeader>
              <CardTitle>Description</CardTitle>
            </CardHeader>
            <CardContent className="whitespace-pre-wrap text-sm">{listing.description}</CardContent>
          </Card>
        </div>

        <div className="space-y-3">
          <Card className="nb-card--paper">
            <CardHeader>
              <CardTitle>Price</CardTitle>
            </CardHeader>
            <CardContent className="space-y-1">
              <p className="text-3xl font-bold">{formatMoney(listing.price)}</p>
              <p className="text-xs text-muted-foreground">No in-app payments. Settle directly.</p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Seller</CardTitle>
            </CardHeader>
            <CardContent className="space-y-1 text-sm">
              <p className="font-bold">{listing.sellerName ?? "Student"}</p>
              <p>
                Block {listing.hostelCode} · {listing.hostelName}
              </p>
              <p className="text-xs text-muted-foreground">
                Listed {formatDate(listing.createdAt)}
              </p>
              <p className="text-xs text-muted-foreground">
                {listing.expired ? "Expired" : "Expires"} {formatDate(listing.expiresAt)}
              </p>
            </CardContent>
          </Card>

          {!listing.isMine && listing.status !== "removed" ? (
            <Card>
              <CardHeader>
                <CardTitle>Contact seller</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                <p className="text-muted-foreground">
                  Chat is private, 1:1 and same-gender only.
                </p>
                {listing.threadId ? (
                  <Link
                    className="nb-btn nb-btn--primary"
                    href={`/marketplace/chats/${listing.threadId}`}
                  >
                    Open chat
                  </Link>
                ) : (
                  <Button
                    type="button"
                    disabled={contact.isPending}
                    onClick={() => contact.mutate({ listingId: listing.id })}
                  >
                    {contact.isPending ? "Opening..." : "Message seller"}
                  </Button>
                )}
                {contact.error ? <p className="nb-alert">{contact.error.message}</p> : null}
              </CardContent>
            </Card>
          ) : null}
        </div>
      </section>
    </main>
  );
}
