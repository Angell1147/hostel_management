"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Input,
  Label,
} from "@hostel/ui";
import { ListingImageEditor } from "@/components/listing-image-editor";
import { trpc } from "@/lib/trpc";
import { hasStudentRole } from "@/lib/roles";

const CATEGORIES = ["furniture", "electronics", "books", "other"] as const;
const STATUSES = ["available", "reserved", "sold"] as const;
type Category = (typeof CATEGORIES)[number];
type OwnerStatus = (typeof STATUSES)[number];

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

export default function MyListingsPage() {
  const utils = trpc.useUtils();
  const me = trpc.auth.me.useQuery(undefined, { retry: false });
  const roles = me.data?.assignments.map((assignment) => assignment.role) ?? [];
  const isStudent = hasStudentRole(roles);

  const mine = trpc.marketplace.mine.useQuery(undefined, {
    enabled: isStudent,
    retry: false,
  });

  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<Category>("furniture");
  const [description, setDescription] = useState("");
  const [price, setPrice] = useState("0");
  const [images, setImages] = useState<string[]>([""]);
  const [message, setMessage] = useState<string | null>(null);

  const editing = trpc.marketplace.detail.useQuery(
    { listingId: editingId ?? "00000000-0000-0000-0000-000000000000" },
    { enabled: Boolean(editingId), retry: false },
  );

  useEffect(() => {
    if (!editing.data) return;
    setTitle(editing.data.title);
    setCategory(editing.data.category);
    setDescription(editing.data.description);
    setPrice(editing.data.price);
    setImages(editing.data.images.map((image) => image.url));
  }, [editing.data]);

  function refresh() {
    utils.marketplace.mine.invalidate();
    utils.marketplace.list.invalidate();
    if (editingId) utils.marketplace.detail.invalidate({ listingId: editingId });
  }

  const update = trpc.marketplace.updateMine.useMutation({
    onSuccess: () => {
      setMessage("Listing updated.");
      setEditingId(null);
      refresh();
    },
  });
  const renew = trpc.marketplace.renew.useMutation({
    onSuccess: () => {
      setMessage("Listing renewed for another 30 days.");
      refresh();
    },
  });
  const remove = trpc.marketplace.removeMine.useMutation({
    onSuccess: () => {
      setMessage("Listing removed.");
      setEditingId(null);
      refresh();
    },
  });

  function startEdit(row: NonNullable<typeof mine.data>[number]) {
    setMessage(null);
    setEditingId(row.id);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  if (me.isLoading) {
    return <main className="mx-auto max-w-5xl px-6 py-12">Loading your listings...</main>;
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

  const error = update.error ?? renew.error ?? remove.error;
  const cleanImages = images.map((url) => url.trim()).filter(Boolean);

  return (
    <main className="mx-auto max-w-5xl space-y-6 px-6 py-12">
      <header className="space-y-2">
        <p className="nb-tag nb-tag--yellow">M6 - Marketplace</p>
        <h1 className="text-3xl font-bold tracking-tight">My listings</h1>
        <p className="text-sm font-medium text-muted-foreground">
          Listings expire after 30 days. Renew, edit, mark reserved/sold, or remove them.
        </p>
        <div className="flex flex-wrap gap-3 text-sm">
          <Link className="nb-link" href="/marketplace">
            Marketplace
          </Link>
          <Link className="nb-link" href="/marketplace/new">
            Sell an item
          </Link>
          <Link className="nb-link" href="/marketplace/chats">
            Chats
          </Link>
          <Link className="nb-link" href="/dashboard">
            Dashboard
          </Link>
        </div>
      </header>

      {message ? (
        <p className="nb-alert nb-alert--success" role="status">
          {message}
        </p>
      ) : null}
      {error ? <p className="nb-alert">{error.message}</p> : null}

      {editingId ? (
        <Card className="nb-card--paper">
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle>Edit listing</CardTitle>
              <Button
                type="button"
                className="nb-btn--secondary nb-btn--sm"
                onClick={() => setEditingId(null)}
              >
                Cancel
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            {editing.isLoading ? <p>Loading listing...</p> : null}
            {editing.error ? <p className="nb-alert">{editing.error.message}</p> : null}
            {editing.data ? (
              <>
                <div className="space-y-1">
                  <Label htmlFor="editTitle">Product name</Label>
                  <Input
                    id="editTitle"
                    value={title}
                    onChange={(event) => setTitle(event.target.value)}
                  />
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <Label htmlFor="editCategory">Category</Label>
                    <select
                      id="editCategory"
                      className="nb-input"
                      value={category}
                      onChange={(event) => setCategory(event.target.value as Category)}
                    >
                      {CATEGORIES.map((option) => (
                        <option key={option} value={option}>
                          {CATEGORY_LABEL[option]}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="editPrice">Price (₹)</Label>
                    <Input
                      id="editPrice"
                      type="number"
                      min={0}
                      step="0.01"
                      value={price}
                      onChange={(event) => setPrice(event.target.value)}
                    />
                  </div>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="editDescription">Description</Label>
                  <textarea
                    id="editDescription"
                    className="nb-input min-h-28"
                    value={description}
                    onChange={(event) => setDescription(event.target.value)}
                  />
                </div>
                <ListingImageEditor value={images} onChange={setImages} />
                <Button
                  type="button"
                  disabled={
                    update.isPending ||
                    title.trim().length < 3 ||
                    description.trim().length < 3 ||
                    cleanImages.length === 0 ||
                    price === "" ||
                    Number(price) < 0
                  }
                  onClick={() =>
                    update.mutate({
                      listingId: editingId,
                      title,
                      category,
                      description,
                      price: Number(price),
                      images: cleanImages,
                    })
                  }
                >
                  {update.isPending ? "Saving..." : "Save changes"}
                </Button>
              </>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {mine.error ? <p className="nb-alert">{mine.error.message}</p> : null}
      {mine.data?.length === 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>No listings yet</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p className="text-muted-foreground">Post something you no longer need.</p>
            <Link className="nb-btn nb-btn--primary" href="/marketplace/new">
              Sell an item
            </Link>
          </CardContent>
        </Card>
      ) : null}

      <section className="grid gap-4 sm:grid-cols-2">
        {mine.data?.map((row) => (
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
                Block {row.hostelCode} · {row.expired ? "expired" : "expires"}{" "}
                {formatDate(row.expiresAt)}
                {row.imageCount > 1 ? ` · ${row.imageCount} photos` : ""}
              </p>

              <div className="flex flex-wrap gap-2">
                <Link className="nb-btn nb-btn--secondary nb-btn--sm" href={`/marketplace/${row.id}`}>
                  View
                </Link>
                {row.status !== "removed" ? (
                  <>
                    <Button
                      type="button"
                      className="nb-btn--secondary nb-btn--sm"
                      onClick={() => startEdit(row)}
                    >
                      Edit
                    </Button>
                    {row.status !== "sold" ? (
                      <Button
                        type="button"
                        className="nb-btn--green nb-btn--sm"
                        disabled={renew.isPending}
                        onClick={() => renew.mutate({ listingId: row.id })}
                      >
                        Renew 30d
                      </Button>
                    ) : null}
                    <Button
                      type="button"
                      className="nb-btn--red nb-btn--sm"
                      disabled={remove.isPending}
                      onClick={() => {
                        if (window.confirm("Remove this listing?")) {
                          remove.mutate({ listingId: row.id });
                        }
                      }}
                    >
                      Remove
                    </Button>
                  </>
                ) : null}
              </div>

              {row.status !== "removed" ? (
                <div className="space-y-1">
                  <Label htmlFor={`status-${row.id}`}>Status</Label>
                  <select
                    id={`status-${row.id}`}
                    className="nb-input"
                    value={row.status}
                    onChange={(event) =>
                      update.mutate({
                        listingId: row.id,
                        status: event.target.value as OwnerStatus,
                      })
                    }
                  >
                    {STATUSES.map((status) => (
                      <option key={status} value={status}>
                        {status}
                      </option>
                    ))}
                  </select>
                </div>
              ) : null}
            </CardContent>
          </Card>
        ))}
      </section>
    </main>
  );
}
