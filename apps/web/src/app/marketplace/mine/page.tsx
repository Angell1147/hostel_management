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
import { ListingPhoto } from "@/components/listing-photo";
import { hasStudentRole } from "@/lib/roles";
import { useLocale } from "@/lib/locale";
import { formatDate, formatMoney } from "@/lib/format";
import { LoadError, isSignedOut } from "@/components/load-error";
import { enumLabel } from "@/lib/labels";

const CATEGORIES = ["furniture", "electronics", "books", "other"] as const;
const STATUSES = ["available", "reserved", "sold"] as const;
type Category = (typeof CATEGORIES)[number];
type OwnerStatus = (typeof STATUSES)[number];

const STATUS_CLASS: Record<string, string> = {
  available: "nb-tag nb-tag--green",
  reserved: "nb-tag nb-tag--yellow",
  sold: "nb-tag nb-tag--orange",
  removed: "nb-tag nb-tag--red",
};

export default function MyListingsPage() {
  const { t, locale } = useLocale();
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
      setMessage(t("myListings.updated"));
      setEditingId(null);
      refresh();
    },
  });
  const renew = trpc.marketplace.renew.useMutation({
    onSuccess: () => {
      setMessage(t("myListings.renewed"));
      refresh();
    },
  });
  const remove = trpc.marketplace.removeMine.useMutation({
    onSuccess: () => {
      setMessage(t("myListings.removed"));
      setEditingId(null);
      refresh();
    },
  });

  function startEdit(row: NonNullable<typeof mine.data>[number]) {
    setMessage(null);
    setEditingId(row.id);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function categoryLabel(value: string) {
    if (value === "furniture") return t("market.catFurniture");
    if (value === "electronics") return t("market.catElectronics");
    if (value === "books") return t("market.catBooks");
    return t("market.catOther");
  }

  if (me.isLoading) {
    return <main className="mx-auto max-w-5xl px-6 py-12">{t("myListings.loading")}</main>;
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
            <p>{t("sell.studentOnly")}</p>
            <Link className="nb-btn nb-btn--primary" href={me.error ? "/login" : "/marketplace"}>
              {me.error ? t("shared.goToSignIn") : t("sell.backToMarket")}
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
        <p className="nb-tag nb-tag--yellow">{t("myListings.tag")}</p>
        <h1 className="text-3xl font-bold tracking-tight">{t("myListings.title")}</h1>
        <p className="text-sm font-medium text-muted-foreground">{t("myListings.subtitle")}</p>
        <div className="flex flex-wrap gap-3 text-sm">
          <Link className="nb-link" href="/marketplace">
            {t("myListings.marketplace")}
          </Link>
          <Link className="nb-link" href="/marketplace/new">
            {t("market.sellLink")}
          </Link>
          <Link className="nb-link" href="/marketplace/chats">
            {t("myListings.chats")}
          </Link>
          <Link className="nb-link" href="/dashboard">
            {t("myListings.dashboard")}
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
              <CardTitle>{t("myListings.editTitle")}</CardTitle>
              <Button
                type="button"
                className="nb-btn--secondary nb-btn--sm"
                onClick={() => setEditingId(null)}
              >
                {t("myListings.cancel")}
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            {editing.isLoading ? <p>{t("myListings.loadingOne")}</p> : null}
            {editing.error ? <p className="nb-alert">{editing.error.message}</p> : null}
            {editing.data ? (
              <>
                <div className="space-y-1">
                  <Label htmlFor="editTitle">{t("sell.productName")}</Label>
                  <Input
                    id="editTitle"
                    value={title}
                    onChange={(event) => setTitle(event.target.value)}
                  />
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <Label htmlFor="editCategory">{t("market.category")}</Label>
                    <select
                      id="editCategory"
                      className="nb-input"
                      value={category}
                      onChange={(event) => setCategory(event.target.value as Category)}
                    >
                      {CATEGORIES.map((option) => (
                        <option key={option} value={option}>
                          {categoryLabel(option)}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="editPrice">{t("myListings.price")}</Label>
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
                  <Label htmlFor="editDescription">{t("sell.description")}</Label>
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
                  {update.isPending ? t("shared.saving") : t("myListings.saveChanges")}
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
            <CardTitle>{t("myListings.none")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p className="text-muted-foreground">{t("myListings.noneBody")}</p>
            <Link className="nb-btn nb-btn--primary" href="/marketplace/new">
              {t("market.sellLink")}
            </Link>
          </CardContent>
        </Card>
      ) : null}

      <section className="grid gap-4 sm:grid-cols-2">
        {mine.data?.map((row) => (
          <Card key={row.id}>
            {row.imageUrl ? (
              <ListingPhoto
                src={row.imageUrl}
                alt={row.title}
                className="h-40 w-full border-b-2 border-nb-black object-cover"
              />
            ) : (
              <div className="flex h-40 items-center justify-center border-b-2 border-nb-black bg-nb-yellow/40 font-bold">
                {t("market.noPhoto")}
              </div>
            )}
            <CardHeader>
              <div className="flex flex-wrap items-center gap-2">
                <span className={STATUS_CLASS[row.status] ?? "nb-tag"}>{enumLabel(t, row.status)}</span>
                <span className="nb-tag">{categoryLabel(row.category)}</span>
                {row.expired ? (
                  <span className="nb-tag nb-tag--red">{t("myListings.expired")}</span>
                ) : null}
              </div>
              <CardTitle className="pt-1">{row.title}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <p className="text-xl font-bold">{formatMoney(row.price)}</p>
              <p className="line-clamp-2 text-muted-foreground">{row.description}</p>
              <p className="text-xs text-muted-foreground">
                {row.expired
                  ? t("myListings.blockExpired", {
                      code: row.hostelCode,
                      date: formatDate(row.expiresAt, locale),
                    })
                  : t("myListings.blockExpiry", {
                      code: row.hostelCode,
                      date: formatDate(row.expiresAt, locale),
                    })}
                {row.imageCount > 1
                  ? ` · ${t("market.photoCount", { count: row.imageCount })}`
                  : ""}
              </p>

              <div className="flex flex-wrap gap-2">
                <Link className="nb-btn nb-btn--secondary nb-btn--sm" href={`/marketplace/${row.id}`}>
                  {t("myListings.view")}
                </Link>
                {row.status !== "removed" ? (
                  <>
                    <Button
                      type="button"
                      className="nb-btn--secondary nb-btn--sm"
                      onClick={() => startEdit(row)}
                    >
                      {t("myListings.edit")}
                    </Button>
                    {row.status !== "sold" ? (
                      <Button
                        type="button"
                        className="nb-btn--green nb-btn--sm"
                        disabled={renew.isPending}
                        onClick={() => renew.mutate({ listingId: row.id })}
                      >
                        {t("myListings.renew")}
                      </Button>
                    ) : null}
                    <Button
                      type="button"
                      className="nb-btn--red nb-btn--sm"
                      disabled={remove.isPending}
                      onClick={() => {
                        if (window.confirm(t("myListings.confirmRemove"))) {
                          remove.mutate({ listingId: row.id });
                        }
                      }}
                    >
                      {t("shared.remove")}
                    </Button>
                  </>
                ) : null}
              </div>

              {row.status !== "removed" ? (
                <div className="space-y-1">
                  <Label htmlFor={`status-${row.id}`}>{t("myListings.status")}</Label>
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
