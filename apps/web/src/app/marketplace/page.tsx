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
import { ListingPhoto } from "@/components/listing-photo";
import { hasStudentRole } from "@/lib/roles";
import { useLocale } from "@/lib/locale";
import { formatMoney } from "@/lib/format";
import { LoadError, isSignedOut } from "@/components/load-error";
import { enumLabel, placeLabel } from "@/lib/labels";

const CATEGORIES = ["furniture", "electronics", "books", "other"] as const;
type Category = (typeof CATEGORIES)[number];

const STATUS_CLASS: Record<string, string> = {
  available: "nb-tag nb-tag--green",
  reserved: "nb-tag nb-tag--yellow",
  sold: "nb-tag nb-tag--orange",
  removed: "nb-tag nb-tag--red",
};

function numberOrUndefined(value: string) {
  if (!value.trim()) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

export default function MarketplacePage() {
  const { t } = useLocale();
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

  function categoryLabel(value: string) {
    if (value === "furniture") return t("market.catFurniture");
    if (value === "electronics") return t("market.catElectronics");
    if (value === "books") return t("market.catBooks");
    return t("market.catOther");
  }

  if (me.isLoading) {
    return <main className="mx-auto max-w-6xl px-6 py-12">{t("market.loading")}</main>;
  }

  if (me.error && !isSignedOut(me.error)) {
    return <LoadError onRetry={() => void me.refetch()} />;
  }

  if (me.error) {
    return (
      <main className="mx-auto max-w-3xl space-y-6 px-6 py-12">
        <Card>
          <CardHeader>
            <CardTitle>{t("shared.signInRequired")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <p>{t("market.signInBody")}</p>
            <Link className="nb-btn nb-btn--primary" href="/login">
              {t("shared.goToSignIn")}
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
            <CardTitle>{t("market.title")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <p>{t("market.studentOnlyBody")}</p>
            {isAdmin ? (
              <Link className="nb-btn nb-btn--primary" href="/marketplace/admin">
                {t("market.adminLink")}
              </Link>
            ) : null}
            <Link className="nb-btn nb-btn--secondary" href="/dashboard">
              {t("shared.backToDashboard")}
            </Link>
          </CardContent>
        </Card>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-6xl space-y-6 px-6 py-12">
      <header className="space-y-2">
        <p className="nb-tag nb-tag--yellow">{t("market.tag")}</p>
        <h1 className="text-3xl font-bold tracking-tight">{t("market.title")}</h1>
        <p className="text-sm font-medium text-muted-foreground">{t("market.subtitle")}</p>
        <div className="flex flex-wrap gap-3 text-sm">
          <Link className="nb-link" href="/dashboard">
            {t("shared.backToDashboard")}
          </Link>
          <Link className="nb-link" href="/marketplace/new">
            {t("market.sellLink")}
          </Link>
          <Link className="nb-link" href="/marketplace/mine">
            {t("market.mineLink")}
          </Link>
          <Link className="nb-link" href="/marketplace/chats">
            {t("market.chatsLink")}
          </Link>
        </div>
      </header>

      <Card className="nb-card--paper">
        <CardHeader>
          <CardTitle>{t("market.filtersTitle")}</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-5">
          <div className="space-y-1">
            <Label htmlFor="marketSearch">{t("market.search")}</Label>
            <Input
              id="marketSearch"
              value={q}
              onChange={(event) => setQ(event.target.value)}
              placeholder={t("market.searchPlaceholder")}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="marketCategory">{t("market.category")}</Label>
            <select
              id="marketCategory"
              className="nb-input"
              value={category}
              onChange={(event) => setCategory(event.target.value as Category | "")}
            >
              <option value="">{t("shared.all")}</option>
              {CATEGORIES.map((option) => (
                <option key={option} value={option}>
                  {categoryLabel(option)}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="marketHostel">{t("market.hostel")}</Label>
            <select
              id="marketHostel"
              className="nb-input"
              value={hostelId}
              onChange={(event) => setHostelId(event.target.value)}
            >
              <option value="">{t("market.allBlocks")}</option>
              {hostels.data?.map((hostel) => (
                <option key={hostel.id} value={hostel.id}>
                  {placeLabel(hostel.name, hostel.code)}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="marketMin">{t("market.minPrice")}</Label>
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
            <Label htmlFor="marketMax">{t("market.maxPrice")}</Label>
            <Input
              id="marketMax"
              type="number"
              min={0}
              value={maxPrice}
              onChange={(event) => setMaxPrice(event.target.value)}
              placeholder={t("market.any")}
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
              {t("market.clearFilters")}
            </Button>
          </div>
        </CardContent>
      </Card>

      {list.error ? <p className="nb-alert">{list.error.message}</p> : null}
      {list.data?.length === 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("market.noMatch")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p className="text-muted-foreground">{t("market.noMatchBody")}</p>
            <Link className="nb-btn nb-btn--primary" href="/marketplace/new">
              {t("market.sellLink")}
            </Link>
          </CardContent>
        </Card>
      ) : null}

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {list.data?.map((row) => (
          <Link key={row.id} href={`/marketplace/${row.id}`} className="block">
            <Card className="h-full transition-transform hover:-translate-y-1">
              {row.imageUrl ? (
                <ListingPhoto
                  src={row.imageUrl}
                  alt={row.title}
                  className="h-44 w-full border-b-2 border-nb-black object-cover"
                />
              ) : (
                <div className="flex h-44 items-center justify-center border-b-2 border-nb-black bg-nb-yellow/40 text-sm font-bold">
                  {t("market.noPhoto")}
                </div>
              )}
              <CardHeader>
                <div className="flex flex-wrap items-center gap-2">
                  <span className={STATUS_CLASS[row.status] ?? "nb-tag"}>{enumLabel(t, row.status)}</span>
                  <span className="nb-tag">{categoryLabel(row.category)}</span>
                  {row.isMine ? (
                    <span className="nb-tag nb-tag--yellow">{t("market.mine")}</span>
                  ) : null}
                </div>
                <CardTitle className="pt-1">{row.title}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                <p className="text-xl font-bold">{formatMoney(row.price)}</p>
                <p className="line-clamp-2 text-muted-foreground">{row.description}</p>
                <p className="text-xs font-medium text-muted-foreground">
                  {t("market.sellerBlock", {
                    seller: row.sellerName ?? t("market.student"),
                    code: row.hostelCode,
                  })}
                  {row.imageCount > 1
                    ? ` · ${t("market.photoCount", { count: row.imageCount })}`
                    : ""}
                </p>
              </CardContent>
            </Card>
          </Link>
        ))}
      </section>
    </main>
  );
}
