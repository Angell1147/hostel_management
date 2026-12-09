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
import { ListingPhoto } from "@/components/listing-photo";
import { hasStudentRole } from "@/lib/roles";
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

export default function ListingDetailPage() {
  const { t, locale } = useLocale();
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

  function categoryLabel(value: string) {
    if (value === "furniture") return t("market.catFurniture");
    if (value === "electronics") return t("market.catElectronics");
    if (value === "books") return t("market.catBooks");
    return t("market.catOther");
  }

  if (me.isLoading) {
    return <main className="mx-auto max-w-4xl px-6 py-12">{t("listing.loading")}</main>;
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

  if (detail.isLoading) {
    return <main className="mx-auto max-w-4xl px-6 py-12">{t("listing.loading")}</main>;
  }

  if (detail.error) {
    return (
      <main className="mx-auto max-w-3xl space-y-6 px-6 py-12">
        <Card>
          <CardHeader>
            <CardTitle>{t("listing.unavailable")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <p>{detail.error.message}</p>
            <Link className="nb-btn nb-btn--primary" href="/marketplace">
              {t("sell.backToMarket")}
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
          <p className="nb-tag nb-tag--yellow">{t("listing.tag")}</p>
          <h1 className="text-3xl font-bold tracking-tight">{listing.title}</h1>
          <div className="flex flex-wrap gap-2">
            <span className={STATUS_CLASS[listing.status] ?? "nb-tag"}>{enumLabel(t, listing.status)}</span>
            <span className="nb-tag">{categoryLabel(listing.category)}</span>
            {listing.expired ? (
              <span className="nb-tag nb-tag--red">{t("listing.expired")}</span>
            ) : null}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link className="nb-btn nb-btn--ghost" href="/marketplace">
            {t("listing.marketplace")}
          </Link>
          {listing.isMine ? (
            <Link className="nb-btn nb-btn--secondary" href="/marketplace/mine">
              {t("listing.myListings")}
            </Link>
          ) : null}
        </div>
      </header>

      {listing.status === "removed" ? (
        <p className="nb-alert">{t("listing.removedNote")}</p>
      ) : null}
      {listing.expired && listing.status !== "removed" ? (
        <p className="nb-alert">
          {t("listing.expiredNote")}
          {listing.isMine ? t("listing.expiredOwnerSuffix") : ""}
        </p>
      ) : null}

      <section className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-3 lg:col-span-2">
          {listing.images.length === 0 ? (
            <div className="flex h-64 items-center justify-center border-2 border-nb-black bg-nb-yellow/40 font-bold">
              {t("listing.noPhotos")}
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
                  <ListingPhoto
                    src={image.url}
                    alt={t("listing.photoAlt", { title: listing.title, index: index + 1 })}
                    className="max-h-96 w-full border-2 border-nb-black object-cover"
                  />
                </a>
              ))}
            </div>
          )}

          <Card>
            <CardHeader>
              <CardTitle>{t("listing.description")}</CardTitle>
            </CardHeader>
            <CardContent className="whitespace-pre-wrap text-sm">{listing.description}</CardContent>
          </Card>
        </div>

        <div className="space-y-3">
          <Card className="nb-card--paper">
            <CardHeader>
              <CardTitle>{t("listing.price")}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-1">
              <p className="text-3xl font-bold">{formatMoney(listing.price)}</p>
              <p className="text-xs text-muted-foreground">{t("listing.noPayments")}</p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>{t("listing.seller")}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-1 text-sm">
              <p className="font-bold">{listing.sellerName ?? t("market.student")}</p>
              <p>{t("listing.blockName", { code: listing.hostelCode, name: listing.hostelName })}</p>
              <p className="text-xs text-muted-foreground">
                {t("listing.listed", { date: formatDate(listing.createdAt, locale) })}
              </p>
              <p className="text-xs text-muted-foreground">
                {listing.expired
                  ? t("listing.expiredDate", { date: formatDate(listing.expiresAt, locale) })
                  : t("listing.expiresDate", { date: formatDate(listing.expiresAt, locale) })}
              </p>
            </CardContent>
          </Card>

          {!listing.isMine && listing.status !== "removed" ? (
            <Card>
              <CardHeader>
                <CardTitle>{t("listing.contactSeller")}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                <p className="text-muted-foreground">{t("listing.privateChat")}</p>
                {listing.threadId ? (
                  <Link
                    className="nb-btn nb-btn--primary"
                    href={`/marketplace/chats/${listing.threadId}`}
                  >
                    {t("listing.openChat")}
                  </Link>
                ) : (
                  <Button
                    type="button"
                    disabled={contact.isPending}
                    onClick={() => contact.mutate({ listingId: listing.id })}
                  >
                    {contact.isPending ? t("listing.opening") : t("listing.messageSeller")}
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
