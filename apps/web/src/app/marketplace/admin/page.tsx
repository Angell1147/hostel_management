"use client";

import Link from "next/link";
import { useState } from "react";
import { Button, Card, CardContent, CardHeader, CardTitle } from "@hostel/ui";
import { trpc } from "@/lib/trpc";
import { ListingPhoto } from "@/components/listing-photo";
import { useLocale } from "@/lib/locale";
import { formatDate, formatMoney } from "@/lib/format";
import { LoadError, isSignedOut } from "@/components/load-error";
import { enumLabel } from "@/lib/labels";

const STATUS_CLASS: Record<string, string> = {
  available: "nb-tag nb-tag--green",
  reserved: "nb-tag nb-tag--yellow",
  sold: "nb-tag nb-tag--orange",
  removed: "nb-tag nb-tag--red",
};

export default function MarketplaceAdminPage() {
  const { t, locale } = useLocale();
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
      setMessage(t("marketAdmin.takenDown"));
      utils.marketplace.adminList.invalidate();
    },
  });

  function categoryLabel(value: string) {
    if (value === "furniture") return t("market.catFurniture");
    if (value === "electronics") return t("market.catElectronics");
    if (value === "books") return t("market.catBooks");
    return t("market.catOther");
  }

  if (me.isLoading) {
    return <main className="mx-auto max-w-5xl px-6 py-12">{t("shared.checkingAccess")}</main>;
  }

  if (me.error && !isSignedOut(me.error)) {
    return <LoadError onRetry={() => void me.refetch()} />;
  }

  if (me.error || !isAdmin) {
    return (
      <main className="mx-auto max-w-3xl space-y-6 px-6 py-12">
        <Card>
          <CardHeader>
            <CardTitle>
              {me.error ? t("shared.signInRequired") : t("marketAdmin.accessRequired")}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <p>{t("marketAdmin.accessBody")}</p>
            <Link className="nb-btn nb-btn--primary" href={me.error ? "/login" : "/dashboard"}>
              {me.error ? t("shared.goToSignIn") : t("shared.backToDashboard")}
            </Link>
          </CardContent>
        </Card>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-5xl space-y-6 px-6 py-12">
      <header className="space-y-2">
        <p className="nb-tag nb-tag--yellow">{t("marketAdmin.tag")}</p>
        <h1 className="text-3xl font-bold tracking-tight">{t("marketAdmin.title")}</h1>
        <p className="text-sm font-medium text-muted-foreground">{t("marketAdmin.subtitle")}</p>
        <div className="flex flex-wrap gap-3 text-sm">
          <Link className="nb-link" href="/dashboard">
            {t("shared.backToDashboard")}
          </Link>
          <Link className="nb-link" href="/marketplace">
            {t("marketAdmin.marketplace")}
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
            <CardTitle>{t("marketAdmin.none")}</CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            {t("marketAdmin.noneBody")}
          </CardContent>
        </Card>
      ) : null}

      <section className="grid gap-4 sm:grid-cols-2">
        {list.data?.map((row) => (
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
                  <span className="nb-tag nb-tag--red">{t("listing.expired")}</span>
                ) : null}
              </div>
              <CardTitle className="pt-1">{row.title}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <p className="text-xl font-bold">{formatMoney(row.price)}</p>
              <p className="line-clamp-2 text-muted-foreground">{row.description}</p>
              <p className="text-xs text-muted-foreground">
                {t("market.sellerBlock", {
                  seller: row.sellerName ?? t("market.student"),
                  code: row.hostelCode,
                })}{" "}
                · {formatDate(row.createdAt, locale)}
              </p>
              <Button
                type="button"
                className="nb-btn--red"
                disabled={row.status === "removed" || takedown.isPending}
                onClick={() => {
                  if (window.confirm(t("marketAdmin.confirm"))) {
                    takedown.mutate({
                      listingId: row.id,
                      reason: "Administrator takedown",
                    });
                  }
                }}
              >
                {row.status === "removed"
                  ? t("marketAdmin.takenDownButton")
                  : t("marketAdmin.takeDown")}
              </Button>
            </CardContent>
          </Card>
        ))}
      </section>
    </main>
  );
}
