"use client";

import Link from "next/link";
import { Button, Card, CardContent, CardHeader, CardTitle } from "@hostel/ui";
import { trpc } from "@/lib/trpc";
import { hasStaffRole, hasStudentRole } from "@/lib/roles";

const STATUS_TAG: Record<string, string> = {
  pending: "nb-tag nb-tag--yellow",
  accepted: "nb-tag nb-tag--green",
  declined: "nb-tag",
  expired: "nb-tag nb-tag--orange",
};

export default function OffersPage() {
  const utils = trpc.useUtils();
  const offersQuery = trpc.offers.mine.useQuery(undefined, { retry: false });
  const meQuery = trpc.auth.me.useQuery(undefined, { retry: false });

  const refresh = () => {
    utils.offers.mine.invalidate();
    utils.students.myProfile.invalidate();
  };

  const accept = trpc.offers.accept.useMutation({ onSuccess: refresh });
  const decline = trpc.offers.decline.useMutation({ onSuccess: refresh });

  if (offersQuery.isLoading) {
    return (
      <main className="mx-auto max-w-3xl px-6 py-12">Loading offers...</main>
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
              <CardTitle>Staff account</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <p>
                You are signed in as staff. Student allotment offers are only
                for student accounts.
              </p>
              <Link className="nb-btn nb-btn--primary" href="/dashboard">
                Back to dashboard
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
              {unauthorized ? "Sign in required" : "Could not load offers"}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <p>
              {unauthorized
                ? "Sign in with your student account to see allotment offers."
                : offersQuery.error.message}
            </p>
            <Link
              className="nb-btn nb-btn--primary"
              href={unauthorized ? "/login" : "/dashboard"}
            >
              {unauthorized ? "Go to sign in" : "Back to dashboard"}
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

  return (
    <main className="mx-auto max-w-3xl space-y-6 px-6 py-12">
      <header className="space-y-2">
        <p className="nb-tag nb-tag--yellow">M1 - Allotment</p>
        <h1 className="text-3xl font-bold tracking-tight">My offers</h1>
        <p className="text-sm font-medium text-muted-foreground">
          Accept before the expiry shown on the offer. Expired offers return you
          to the ranklist.
        </p>
        <Link className="nb-link text-sm" href="/dashboard">
          Back to dashboard
        </Link>
      </header>

      {error ? (
        <p className="nb-alert" role="alert">
          {error.message}
        </p>
      ) : null}
      {accept.isSuccess ? (
        <p className="nb-alert nb-alert--success" role="status">
          Offer accepted. Your allocation is now active.
        </p>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Pending offers</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {pending.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No pending offers right now.
            </p>
          ) : (
            pending.map((offer) => (
              <div
                key={offer.id}
                className="space-y-2 border-2 border-nb-black p-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-bold">
                    {offer.hostel.name} - room {offer.room.number} - bed{" "}
                    {offer.bed.label}
                  </p>
                  <span className={STATUS_TAG[offer.status] ?? "nb-tag"}>
                    {offer.status}
                  </span>
                </div>
                <p className="text-sm text-muted-foreground">
                  Expires {new Date(offer.expiresAt).toLocaleString()}
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    disabled={accept.isPending}
                    onClick={() => accept.mutate({ offerId: offer.id })}
                  >
                    {accept.isPending ? "Accepting..." : "Accept offer"}
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={decline.isPending}
                    onClick={() => decline.mutate({ offerId: offer.id })}
                  >
                    {decline.isPending ? "Declining..." : "Decline"}
                  </Button>
                </div>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Offer history</CardTitle>
        </CardHeader>
        <CardContent>
          {past.length === 0 ? (
            <p className="text-sm text-muted-foreground">No past offers.</p>
          ) : (
            <ul className="space-y-2">
              {past.map((offer) => (
                <li key={offer.id} className="nb-row text-sm">
                  <span>
                    {offer.hostel.name} - room {offer.room.number} - bed{" "}
                    {offer.bed.label}
                  </span>
                  <span className={STATUS_TAG[offer.status] ?? "nb-tag"}>
                    {offer.status}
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
