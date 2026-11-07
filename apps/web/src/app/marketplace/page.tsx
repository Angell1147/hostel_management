"use client";

import Link from "next/link";
import { useState } from "react";
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Input,
  Label,
} from "@hostel/ui";
import { trpc } from "@/lib/trpc";
import { hasStudentRole } from "@/lib/roles";

const CATEGORIES = ["furniture", "electronics", "books", "other"] as const;
type Category = (typeof CATEGORIES)[number];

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

function numberOrUndefined(value: string) {
  if (!value.trim()) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

export default function MarketplacePage() {
  const me = trpc.auth.me.useQuery(undefined, { retry: false });
  const roles = me.data?.assignments.map((assignment) => assignment.role) ?? [];
  const isStudent = hasStudentRole(roles);
  const isAdmin = roles.includes("administrator");

  const [q, setQ] = useState("");
  const [category, setCategory] = useState<Category | "">("");
  const [hostelId, setHostelId] = useState("");
  const [minPrice, setMinPrice] = useState("");
  const [maxPrice, setMaxPrice] = useState("");

  const hostels = trpc.hostels.list.useQuery(undefined, { enabled: isStudent });
  const list = trpc.marketplace.list.useQuery(
    {
      q: q.trim() || undefined,
      category: category || undefined,
      hostelId: hostelId || undefined,
      minPrice: numberOrUndefined(minPrice),
      maxPrice: numberOrUndefined(maxPrice),
    },
    { enabled: isStudent, retry: false },
  );

  if (me.isLoading) {
    return <main className="mx-auto max-w-6xl px-6 py-12">Loading marketplace...</main>;
  }

  if (me.error) {
    return (
      <main className="mx-auto max-w-3xl space-y-6 px-6 py-12">
        <Card>
          <CardHeader>
            <CardTitle>Sign in required</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <p>Sign in with a student account to use the marketplace.</p>
            <Link className="nb-btn nb-btn--primary" href="/login">
              Go to sign in
            </Link>
          </CardContent>
        </Card>
      </main>
    );
  }

  if (!isStudent) {
    return (
      <main className="mx-auto max-w-3xl space-y-6 px-6 py-12">
        <Card>
          <CardHeader>
            <CardTitle>Student marketplace</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <p>The marketplace is student-only. Staff accounts cannot browse or chat.</p>
            {isAdmin ? (
              <Link className="nb-btn nb-btn--primary" href="/marketplace/admin">
                Open Administrator takedown
              </Link>
            ) : null}
            <Link className="nb-btn nb-btn--secondary" href="/dashboard">
              Back to dashboard
            </Link>
          </CardContent>
        </Card>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-6xl space-y-6 px-6 py-12">
      <header className="space-y-2">
        <p className="nb-tag nb-tag--yellow">M6 - Marketplace</p>
        <h1 className="text-3xl font-bold tracking-tight">Student marketplace</h1>
        <p className="text-sm font-medium text-muted-foreground">
          Same-gender listings across all hostel blocks. Block names are visible; chat is 1:1.
        </p>
        <div className="flex flex-wrap gap-3 text-sm">
          <Link className="nb-link" href="/dashboard">
            Back to dashboard
          </Link>
          <Link className="nb-link" href="/marketplace/new">
            Sell an item
          </Link>
          <Link className="nb-link" href="/marketplace/mine">
            My listings
          </Link>
          <Link className="nb-link" href="/marketplace/chats">
            Chats
          </Link>
        </div>
      </header>

      <Card className="nb-card--paper">
        <CardHeader>
          <CardTitle>Search & filters</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-5">
          <div className="space-y-1">
            <Label htmlFor="marketSearch">Search</Label>
            <Input
              id="marketSearch"
              value={q}
              onChange={(event) => setQ(event.target.value)}
              placeholder="table, lamp, book..."
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="marketCategory">Category</Label>
            <select
              id="marketCategory"
              className="nb-input"
              value={category}
              onChange={(event) => setCategory(event.target.value as Category | "")}
            >
              <option value="">All</option>
              {CATEGORIES.map((option) => (
                <option key={option} value={option}>
                  {CATEGORY_LABEL[option]}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="marketHostel">Hostel</Label>
            <select
              id="marketHostel"
              className="nb-input"
              value={hostelId}
              onChange={(event) => setHostelId(event.target.value)}
            >
              <option value="">All blocks</option>
              {hostels.data?.map((hostel) => (
                <option key={hostel.id} value={hostel.id}>
                  {hostel.code} - {hostel.name}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="marketMin">Min price</Label>
            <Input
              id="marketMin"
              type="number"
              min={0}
              value={minPrice}
              onChange={(event) => setMinPrice(event.target.value)}
              placeholder="₹0"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="marketMax">Max price</Label>
            <Input
              id="marketMax"
              type="number"
              min={0}
              value={maxPrice}
              onChange={(event) => setMaxPrice(event.target.value)}
              placeholder="Any"
            />
          </div>
          <div className="sm:col-span-2 lg:col-span-5">
            <Button
              type="button"
              className="nb-btn--secondary nb-btn--sm"
              onClick={() => {
                setQ("");
                setCategory("");
                setHostelId("");
                setMinPrice("");
                setMaxPrice("");
              }}
            >
              Clear filters
            </Button>
          </div>
        </CardContent>
      </Card>

      {list.error ? <p className="nb-alert">{list.error.message}</p> : null}
      {list.data?.length === 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>No listings match</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p className="text-muted-foreground">Try clearing filters or post the first item.</p>
            <Link className="nb-btn nb-btn--primary" href="/marketplace/new">
              Sell an item
            </Link>
          </CardContent>
        </Card>
      ) : null}

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {list.data?.map((row) => (
          <Link key={row.id} href={`/marketplace/${row.id}`} className="block">
            <Card className="h-full transition-transform hover:-translate-y-1">
              {row.imageUrl ? (
                <img
                  src={row.imageUrl}
                  alt={row.title}
                  className="h-44 w-full border-b-2 border-nb-black object-cover"
                />
              ) : (
                <div className="flex h-44 items-center justify-center border-b-2 border-nb-black bg-nb-yellow/40 text-sm font-bold">
                  No photo
                </div>
              )}
              <CardHeader>
                <div className="flex flex-wrap items-center gap-2">
                  <span className={STATUS_CLASS[row.status] ?? "nb-tag"}>{row.status}</span>
                  <span className="nb-tag">{CATEGORY_LABEL[row.category]}</span>
                  {row.isMine ? <span className="nb-tag nb-tag--yellow">mine</span> : null}
                </div>
                <CardTitle className="pt-1">{row.title}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                <p className="text-xl font-bold">{formatMoney(row.price)}</p>
                <p className="line-clamp-2 text-muted-foreground">{row.description}</p>
                <p className="text-xs font-medium text-muted-foreground">
                  {row.sellerName ?? "Student"} · Block {row.hostelCode}
                  {row.imageCount > 1 ? ` · ${row.imageCount} photos` : ""}
                </p>
              </CardContent>
            </Card>
          </Link>
        ))}
      </section>
    </main>
  );
}
