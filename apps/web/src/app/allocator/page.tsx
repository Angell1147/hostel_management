"use client";

import Link from "next/link";
import { Button, Card, CardContent, CardHeader, CardTitle } from "@hostel/ui";
import { trpc } from "@/lib/trpc";
import { useLocale } from "@/lib/locale";
import { formatDateTime } from "@/lib/format";

const STAFF_ROLES = ["allocator", "administrator", "warden", "rector"] as const;

export default function AllocatorPage() {
  const { t, locale } = useLocale();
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
    return <main className="mx-auto max-w-4xl px-6 py-12">{t("alloc.checkingAccess")}</main>;
  }

  if (me.error) {
    return (
      <main className="mx-auto max-w-4xl space-y-6 px-6 py-12">
        <Card>
          <CardHeader>
            <CardTitle>{t("alloc.signInRequired")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <p>{t("alloc.signInStaff")}</p>
            <Link className="nb-btn nb-btn--primary" href="/login">
              {t("alloc.goToSignIn")}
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
            <CardTitle>{t("alloc.staffAccessRequired")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <p>{t("alloc.staffAccessBody")}</p>
            <Link className="nb-btn nb-btn--secondary" href="/dashboard">
              {t("alloc.backToDashboard")}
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
        <p className="nb-tag nb-tag--yellow">{t("alloc.tag")}</p>
        <h1 className="text-3xl font-bold tracking-tight">{t("alloc.title")}</h1>
        <p className="text-sm font-medium text-muted-foreground">
          {t("alloc.subtitle")}
        </p>
        <div className="flex flex-wrap gap-3 text-sm">
          {canManage ? (
            <Link className="nb-link" href="/allocator/import">
              {t("alloc.importResidents")}
            </Link>
          ) : null}
          {canManage ? (
            <Link className="nb-link" href="/allocator/reallotment">
              {t("alloc.yearEndReallotment")}
            </Link>
          ) : null}
          <Link className="nb-link" href="/dashboard">
            {t("alloc.backToDashboard")}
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
            <CardTitle>{t("alloc.verificationQueue")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {verification.isLoading ? <p className="text-sm">{t("alloc.loading")}</p> : null}
            {verification.error ? (
              <p className="nb-alert" role="alert">
                {verification.error.message}
              </p>
            ) : null}
            {verification.data && verification.data.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("alloc.noApplications")}</p>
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
                  {t("alloc.studentDetail", {
                    branch: row.student.branch,
                    year: row.student.studyYear,
                  })}
                  {row.student.isDsy ? " - DSY" : ""} - {row.student.gender}
                </p>
                <ul className="space-y-1">
                  {row.documents.length === 0 ? (
                    <li className="text-muted-foreground">{t("alloc.noDocuments")}</li>
                  ) : (
                    row.documents.map((document) => (
                      <li key={document.id} className="flex flex-wrap items-center gap-2">
                        <span className="capitalize">{document.type.replaceAll("_", " ")}</span>
                        {document.verified ? (
                          <span className="nb-tag nb-tag--green">{t("alloc.verified")}</span>
                        ) : (
                          <span className="nb-tag">{t("alloc.pending")}</span>
                        )}
                        <a className="nb-link" href={document.fileUrl} target="_blank" rel="noreferrer">
                          {t("alloc.openDocument")}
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
                    {t("alloc.approve")}
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={verify.isPending}
                    onClick={() => verify.mutate({ applicationId: row.id, approved: false })}
                  >
                    {t("alloc.reject")}
                  </Button>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>{t("alloc.ranklist")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {status.data ? (
            <p className="text-sm">
              {t("alloc.ranklistStatus", {
                year: status.data.year.label,
                verified: status.data.verified,
                generated: status.data.generated,
                published: status.data.published,
              })}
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
                {generate.isPending ? t("alloc.generating") : t("alloc.generateRanklist")}
              </Button>
              <Button
                type="button"
                variant="secondary"
                disabled={publish.isPending}
                onClick={() => publish.mutate()}
              >
                {publish.isPending ? t("alloc.publishing") : t("alloc.publishRanklist")}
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
                    <th className="py-1 pr-2">{t("alloc.rank")}</th>
                    <th className="py-1 pr-2">{t("alloc.name")}</th>
                    <th className="py-1 pr-2">{t("alloc.roll")}</th>
                    <th className="py-1 pr-2">{t("alloc.score")}</th>
                    <th className="py-1 pr-2">{t("alloc.status")}</th>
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
                        {entry.published ? "" : ` ${t("alloc.preview")}`}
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
          <CardTitle>{t("alloc.offerQueue")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-muted-foreground">
            {t("alloc.offerQueueBody")}
          </p>
          {queue.error ? (
            <p className="nb-alert" role="alert">
              {queue.error.message}
            </p>
          ) : null}
          {queue.data && queue.data.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("alloc.noOfferQueue")}</p>
          ) : null}
          {queue.data?.map((row) => (
            <div
              key={row.applicationId}
              className="flex flex-wrap items-center justify-between gap-2 border-2 border-nb-black p-3 text-sm"
            >
              <span>
                <span className="font-bold">#{row.rank}</span>{" "}
                {t("alloc.offerMeta", {
                  name: row.name,
                  roll: row.rollNumber,
                  branch: row.branch,
                  year: row.studyYear,
                  score: row.score,
                })}
              </span>
              <Button
                type="button"
                size="sm"
                disabled={issue.isPending}
                onClick={() => issue.mutate({ applicationId: row.applicationId })}
              >
                {issue.isPending ? t("alloc.issuing") : t("alloc.issueOffer")}
              </Button>
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("alloc.pendingOffers")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <Button
            type="button"
            variant="secondary"
            disabled={expire.isPending}
            onClick={() => expire.mutate()}
          >
            {expire.isPending ? t("alloc.expiring") : t("alloc.expireStale")}
          </Button>
          {pending.error ? (
            <p className="nb-alert" role="alert">
              {pending.error.message}
            </p>
          ) : null}
          {pending.data && pending.data.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("alloc.noPendingOffers")}</p>
          ) : null}
          {pending.data?.map((offer) => (
            <div key={offer.id} className="nb-row text-sm">
              <span>
                {t("alloc.pendingOfferMeta", {
                  name: offer.name,
                  roll: offer.rollNumber,
                  hostel: offer.hostel.name,
                  room: offer.room.number,
                  bed: offer.bed.label,
                })}
              </span>
              <span className="text-muted-foreground">
                {t("alloc.expires", { date: formatDateTime(offer.expiresAt, locale) })}
              </span>
            </div>
          ))}
        </CardContent>
      </Card>
    </main>
  );
}
