"use client";

import Link from "next/link";
import { Button, Card, CardContent, CardHeader, CardTitle } from "@hostel/ui";
import { trpc } from "@/lib/trpc";
import { hasStaffRole, hasStudentRole } from "@/lib/roles";
import { useLocale } from "@/lib/locale";
import { formatDateTime } from "@/lib/format";
import { enumLabel } from "@/lib/labels";

const STATUS_TAG: Record<string, string> = {
  pending: "nb-tag nb-tag--yellow",
  accepted: "nb-tag nb-tag--green",
  declined: "nb-tag",
  expired: "nb-tag nb-tag--orange",
};

export default function OffersPage() {
  const utils = trpc.useUtils();
  const { t, locale } = useLocale();
  const offersQuery = trpc.offers.mine.useQuery(undefined, { retry: false });
  const feeQuery = trpc.fees.mine.useQuery(undefined, { retry: false });
  const meQuery = trpc.auth.me.useQuery(undefined, { retry: false });

  const refresh = () => {
    utils.offers.mine.invalidate();
    utils.fees.mine.invalidate();
    utils.students.myProfile.invalidate();
  };

  const accept = trpc.offers.accept.useMutation({ onSuccess: refresh });
  const decline = trpc.offers.decline.useMutation({ onSuccess: refresh });

  if (offersQuery.isLoading) {
    return (
      <main className="mx-auto max-w-3xl px-6 py-12">
        {t("offers.loading")}
      </main>
    );
  }

  if (offersQuery.error) {
    const unauthorized = offersQuery.error.data?.code === "UNAUTHORIZED";
    const roles =
      meQuery.data?.assignments.map((assignment) => assignment.role) ?? [];
    const isStaff = hasStaffRole(roles) && !hasStudentRole(roles);

    if (isStaff && offersQuery.error.data?.code === "PRECONDITION_FAILED") {
      return (
        <main className="mx-auto max-w-3xl space-y-6 px-6 py-12">
          <Card>
            <CardHeader>
              <CardTitle>{t("offers.staffAccount")}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <p>
                {t("offers.staffNotice")}
              </p>
              <Link className="nb-btn nb-btn--primary" href="/dashboard">
                {t("offers.backToDashboard")}
              </Link>
            </CardContent>
          </Card>
        </main>
      );
    }

    return (
      <main className="mx-auto max-w-3xl space-y-6 px-6 py-12">
        <Card>
          <CardHeader>
            <CardTitle>
              {unauthorized
                ? t("offers.signInRequired")
                : t("offers.loadError")}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <p>
              {unauthorized
                ? t("offers.unauthorized")
                : offersQuery.error.message}
            </p>
            <Link
              className="nb-btn nb-btn--primary"
              href={unauthorized ? "/login" : "/dashboard"}
            >
              {unauthorized
                ? t("offers.goToSignIn")
                : t("offers.backToDashboard")}
            </Link>
          </CardContent>
        </Card>
      </main>
    );
  }

  const offers = offersQuery.data ?? [];
  const pending = offers.filter((offer) => offer.status === "pending");
  const past = offers.filter((offer) => offer.status !== "pending");
  const error = accept.error ?? decline.error;

  // Allotment first, then fee confirmation inside the same offer window (D-138).
  const fee = feeQuery.data;
  const allotted = offers.find(
    (offer) => offer.status === "accepted" && offer.academicYearId === fee?.year.id,
  );
  const feeStatus = fee?.assignment?.status ?? null;
  const feeStep = !allotted
    ? null
    : feeStatus === "verified"
      ? { tag: "nb-tag nb-tag--green", text: t("offers.feeVerified") }
      : feeStatus === "submitted"
        ? { tag: "nb-tag nb-tag--yellow", text: t("offers.feeSubmitted") }
        : !fee?.assignment
          ? { tag: "nb-tag nb-tag--orange", text: t("offers.feeNotAssigned") }
          : new Date(allotted.expiresAt).getTime() < Date.now()
            ? {
                tag: "nb-tag nb-tag--orange",
                text: t("offers.feeDeadlinePassed", {
                  date: formatDateTime(allotted.expiresAt, locale),
                }),
              }
            : {
                tag: "nb-tag nb-tag--yellow",
                text: t("offers.feeDueBy", {
                  date: formatDateTime(allotted.expiresAt, locale),
                }),
              };

  return (
    <main className="mx-auto max-w-3xl space-y-6 px-6 py-12">
      <header className="space-y-2">
        <p className="nb-tag nb-tag--yellow">{t("offers.tag")}</p>
        <h1 className="text-3xl font-bold tracking-tight">
          {t("offers.title")}
        </h1>
        <p className="text-sm font-medium text-muted-foreground">
          {t("offers.subtitle")}
        </p>
        <Link className="nb-link text-sm" href="/dashboard">
          {t("offers.backToDashboard")}
        </Link>
      </header>

      {error ? (
        <p className="nb-alert" role="alert">
          {error.message}
        </p>
      ) : null}
      {accept.isSuccess ? (
        <p className="nb-alert nb-alert--success" role="status">
          {t("offers.acceptedNotice")}
        </p>
      ) : null}

      {allotted && feeStep ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("offers.stepsTitle")}</CardTitle>
          </CardHeader>
          <CardContent>
            <ol className="space-y-3 text-sm">
              <li className="space-y-1 border-2 border-nb-black p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-bold">{t("offers.stepAllotment")}</p>
                  <span className="nb-tag nb-tag--green">{t("offers.stepDone")}</span>
                </div>
                <p>
                  {t("offers.roomBedSummary", {
                    hostel: allotted.hostel.name,
                    room: allotted.room.number,
                    bed: allotted.bed.label,
                  })}
                </p>
              </li>
              <li className="space-y-2 border-2 border-nb-black p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-bold">{t("offers.stepFee")}</p>
                  <span className={feeStep.tag}>
                    {enumLabel(t, feeStatus ?? "pending")}
                  </span>
                </div>
                <p>{feeStep.text}</p>
                {feeStatus !== "verified" ? (
                  <Link className="nb-btn nb-btn--primary" href="/fees">
                    {feeStatus === "submitted" ? t("offers.viewFees") : t("offers.goToFees")}
                  </Link>
                ) : null}
              </li>
            </ol>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>{t("offers.pendingTitle")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {pending.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {t("offers.emptyPending")}
            </p>
          ) : (
            pending.map((offer) => (
              <div
                key={offer.id}
                className="space-y-2 border-2 border-nb-black p-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-bold">
                    {t("offers.roomBedSummary", {
                      hostel: offer.hostel.name,
                      room: offer.room.number,
                      bed: offer.bed.label,
                    })}
                  </p>
                  <span className={STATUS_TAG[offer.status] ?? "nb-tag"}>
                    {enumLabel(t, offer.status)}
                  </span>
                </div>
                <p className="text-sm text-muted-foreground">
                  {t("offers.expires", {
                    date: formatDateTime(offer.expiresAt, locale),
                  })}
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    disabled={accept.isPending}
                    onClick={() => accept.mutate({ offerId: offer.id })}
                  >
                    {accept.isPending
                      ? t("offers.accepting")
                      : t("offers.acceptOffer")}
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={decline.isPending}
                    onClick={() => decline.mutate({ offerId: offer.id })}
                  >
                    {decline.isPending
                      ? t("offers.declining")
                      : t("offers.decline")}
                  </Button>
                </div>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("offers.historyTitle")}</CardTitle>
        </CardHeader>
        <CardContent>
          {past.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {t("offers.emptyHistory")}
            </p>
          ) : (
            <ul className="space-y-2">
              {past.map((offer) => (
                <li key={offer.id} className="nb-row text-sm">
                  <span>
                    {t("offers.roomBedSummary", {
                      hostel: offer.hostel.name,
                      room: offer.room.number,
                      bed: offer.bed.label,
                    })}
                  </span>
                  <span className={STATUS_TAG[offer.status] ?? "nb-tag"}>
                    {enumLabel(t, offer.status)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </main>
  );
}
