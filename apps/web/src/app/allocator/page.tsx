"use client";

import Link from "next/link";
import { Button, Card, CardContent, CardHeader, CardTitle } from "@hostel/ui";
import { trpc } from "@/lib/trpc";

const STAFF_ROLES = ["allocator", "administrator", "warden", "rector"] as const;

export default function AllocatorPage() {
  const utils = trpc.useUtils();
  const me = trpc.auth.me.useQuery(undefined, { retry: false });
  const roles = me.data?.assignments.map((assignment) => assignment.role) ?? [];
  const canView = STAFF_ROLES.some((role) => roles.includes(role));
  const canManage = roles.includes("allocator") || roles.includes("administrator");

  const verification = trpc.students.verificationQueue.useQuery(undefined, {
    enabled: canManage,
    retry: false,
  });
  const status = trpc.ranklist.status.useQuery(undefined, { enabled: canView, retry: false });
  const ranklist = trpc.ranklist.list.useQuery(undefined, { enabled: canView, retry: false });
  const queue = trpc.offers.queue.useQuery(undefined, { enabled: canView, retry: false });
  const pending = trpc.offers.listAll.useQuery(undefined, { enabled: canView, retry: false });

  const refresh = () => {
    utils.students.verificationQueue.invalidate();
    utils.ranklist.status.invalidate();
    utils.ranklist.list.invalidate();
    utils.offers.queue.invalidate();
    utils.offers.listAll.invalidate();
    utils.students.myProfile.invalidate();
    utils.offers.mine.invalidate();
  };

  const verify = trpc.students.verifyApplication.useMutation({ onSuccess: refresh });
  const generate = trpc.ranklist.generate.useMutation({ onSuccess: refresh });
  const publish = trpc.ranklist.publish.useMutation({ onSuccess: refresh });
  const issue = trpc.offers.issue.useMutation({ onSuccess: refresh });
  const expire = trpc.offers.expireStale.useMutation({ onSuccess: refresh });

  if (me.isLoading) {
    return <main className="mx-auto max-w-4xl px-6 py-12">Checking access...</main>;
  }

  if (me.error) {
    return (
      <main className="mx-auto max-w-4xl space-y-6 px-6 py-12">
        <Card>
          <CardHeader>
            <CardTitle>Sign in required</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <p>Sign in with a staff account to use the allocator console.</p>
            <Link className="nb-btn nb-btn--primary" href="/login">
              Go to sign in
            </Link>
          </CardContent>
        </Card>
      </main>
    );
  }

  if (!canView) {
    return (
      <main className="mx-auto max-w-4xl space-y-6 px-6 py-12">
        <Card>
          <CardHeader>
            <CardTitle>Staff access required</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <p>This console is limited to allocators, wardens, rectors and administrators.</p>
            <Link className="nb-btn nb-btn--secondary" href="/dashboard">
              Back to dashboard
            </Link>
          </CardContent>
        </Card>
      </main>
    );
  }

  const mutationError =
    verify.error ?? generate.error ?? publish.error ?? issue.error ?? expire.error;

  return (
    <main className="mx-auto max-w-4xl space-y-6 px-6 py-12">
      <header className="space-y-2">
        <p className="nb-tag nb-tag--yellow">M1 - Allotment</p>
        <h1 className="text-3xl font-bold tracking-tight">Allocator console</h1>
        <p className="text-sm font-medium text-muted-foreground">
          Verify applications, generate the ranklist, publish it, then issue offers.
        </p>
        <div className="flex flex-wrap gap-3 text-sm">
          {canManage ? (
            <Link className="nb-link" href="/allocator/import">
              Import existing residents
            </Link>
          ) : null}
          {canManage ? (
            <Link className="nb-link" href="/allocator/reallotment">
              Year-end re-allotment
            </Link>
          ) : null}
          <Link className="nb-link" href="/dashboard">
            Back to dashboard
          </Link>
        </div>
      </header>

      {mutationError ? (
        <p className="nb-alert" role="alert">
          {mutationError.message}
        </p>
      ) : null}

      {canManage ? (
        <Card>
          <CardHeader>
            <CardTitle>Verification queue</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {verification.isLoading ? <p className="text-sm">Loading...</p> : null}
            {verification.error ? (
              <p className="nb-alert" role="alert">
                {verification.error.message}
              </p>
            ) : null}
            {verification.data && verification.data.length === 0 ? (
              <p className="text-sm text-muted-foreground">No applications waiting.</p>
            ) : null}
            {verification.data?.map((row) => (
              <div key={row.id} className="space-y-2 border-2 border-nb-black p-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-bold">
                    {row.student.name} - {row.student.rollNumber}
                  </p>
                  <span className="nb-tag">{row.status}</span>
                </div>
                <p className="text-muted-foreground">
                  {row.student.branch} - year {row.student.studyYear}
                  {row.student.isDsy ? " - DSY" : ""} - {row.student.gender}
                </p>
                <ul className="space-y-1">
                  {row.documents.length === 0 ? (
                    <li className="text-muted-foreground">No documents.</li>
                  ) : (
                    row.documents.map((document) => (
                      <li key={document.id} className="flex flex-wrap items-center gap-2">
                        <span className="capitalize">{document.type.replaceAll("_", " ")}</span>
                        {document.verified ? (
                          <span className="nb-tag nb-tag--green">verified</span>
                        ) : (
                          <span className="nb-tag">pending</span>
                        )}
                        <a className="nb-link" href={document.fileUrl} target="_blank" rel="noreferrer">
                          open
                        </a>
                      </li>
                    ))
                  )}
                </ul>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    disabled={verify.isPending}
                    onClick={() => verify.mutate({ applicationId: row.id, approved: true })}
                  >
                    Approve
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={verify.isPending}
                    onClick={() => verify.mutate({ applicationId: row.id, approved: false })}
                  >
                    Reject
                  </Button>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Ranklist</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {status.data ? (
            <p className="text-sm">
              {status.data.year.label} - {status.data.verified} verified - {status.data.generated}{" "}
              generated - {status.data.published} published
            </p>
          ) : null}
          {status.error ? (
            <p className="nb-alert" role="alert">
              {status.error.message}
            </p>
          ) : null}

          {canManage ? (
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                disabled={generate.isPending}
                onClick={() => generate.mutate()}
              >
                {generate.isPending ? "Generating..." : "Generate ranklist"}
              </Button>
              <Button
                type="button"
                variant="secondary"
                disabled={publish.isPending}
                onClick={() => publish.mutate()}
              >
                {publish.isPending ? "Publishing..." : "Publish ranklist"}
              </Button>
            </div>
          ) : null}

          {ranklist.error ? (
            <p className="nb-alert" role="alert">
              {ranklist.error.message}
            </p>
          ) : null}

          {ranklist.data && ranklist.data.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b-2 border-nb-black">
                    <th className="py-1 pr-2">Rank</th>
                    <th className="py-1 pr-2">Name</th>
                    <th className="py-1 pr-2">Roll</th>
                    <th className="py-1 pr-2">Score</th>
                    <th className="py-1 pr-2">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {ranklist.data.slice(0, 30).map((entry) => (
                    <tr key={entry.applicationId} className="border-b border-nb-black/20">
                      <td className="py-1 pr-2 font-bold">{entry.rank}</td>
                      <td className="py-1 pr-2">{entry.name}</td>
                      <td className="py-1 pr-2">{entry.rollNumber}</td>
                      <td className="py-1 pr-2">{entry.score}</td>
                      <td className="py-1 pr-2">
                        {entry.status}
                        {entry.published ? "" : " (preview)"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Offer queue</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-muted-foreground">
            Students in rank order without a pending offer or active allocation.
          </p>
          {queue.error ? (
            <p className="nb-alert" role="alert">
              {queue.error.message}
            </p>
          ) : null}
          {queue.data && queue.data.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nobody is waiting for an offer.</p>
          ) : null}
          {queue.data?.map((row) => (
            <div
              key={row.applicationId}
              className="flex flex-wrap items-center justify-between gap-2 border-2 border-nb-black p-3 text-sm"
            >
              <span>
                <span className="font-bold">#{row.rank}</span> {row.name} - {row.rollNumber} -{" "}
                {row.branch} (year {row.studyYear}) - score {row.score}
              </span>
              <Button
                type="button"
                size="sm"
                disabled={issue.isPending}
                onClick={() => issue.mutate({ applicationId: row.applicationId })}
              >
                {issue.isPending ? "Issuing..." : "Issue offer"}
              </Button>
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Pending offers</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <Button
            type="button"
            variant="secondary"
            disabled={expire.isPending}
            onClick={() => expire.mutate()}
          >
            {expire.isPending ? "Expiring..." : "Expire stale offers"}
          </Button>
          {pending.error ? (
            <p className="nb-alert" role="alert">
              {pending.error.message}
            </p>
          ) : null}
          {pending.data && pending.data.length === 0 ? (
            <p className="text-sm text-muted-foreground">No pending offers.</p>
          ) : null}
          {pending.data?.map((offer) => (
            <div key={offer.id} className="nb-row text-sm">
              <span>
                {offer.name} - {offer.rollNumber} - {offer.hostel.name} room {offer.room.number} bed{" "}
                {offer.bed.label}
              </span>
              <span className="text-muted-foreground">
                expires {new Date(offer.expiresAt).toLocaleString()}
              </span>
            </div>
          ))}
        </CardContent>
      </Card>
    </main>
  );
}
