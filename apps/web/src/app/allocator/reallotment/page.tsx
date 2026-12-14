"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Button, Card, CardContent, CardHeader, CardTitle, Input, Label } from "@hostel/ui";
import { trpc } from "@/lib/trpc";
import { useLocale } from "@/lib/locale";
import { LoadError, isSignedOut } from "@/components/load-error";
import { enumLabel, rollLabel } from "@/lib/labels";

const STATUS_CLASS: Record<string, string> = {
  forming: "nb-tag",
  retention_requested: "nb-tag nb-tag--yellow",
  retained: "nb-tag nb-tag--green",
  retention_denied: "nb-tag nb-tag--red",
};

export default function ReallotmentPage() {
  const { t } = useLocale();
  const utils = trpc.useUtils();
  const me = trpc.auth.me.useQuery(undefined, { retry: false });
  const roles = me.data?.assignments.map((assignment) => assignment.role) ?? [];
  const canView = roles.some((role) => ["allocator", "administrator", "rector"].includes(role));
  const canManage = roles.some((role) => ["allocator", "administrator"].includes(role));

  const overview = trpc.reallotment.overview.useQuery(undefined, {
    enabled: canView,
    retry: false,
  });
  const [threshold, setThreshold] = useState("");
  const [vacateOn, setVacateOn] = useState("");
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (overview.data) {
      setThreshold(String(overview.data.threshold));
      setVacateOn(overview.data.vacateOn ?? "");
    }
  }, [overview.data]);

  const refresh = () => utils.reallotment.overview.invalidate();
  const save = trpc.reallotment.updateSettings.useMutation({
    onSuccess: () => {
      setMessage(t("reallot.settingsSaved"));
      refresh();
    },
  });
  const evaluate = trpc.reallotment.evaluate.useMutation({
    onSuccess: (result) => {
      setMessage(
        t("reallot.evaluated", {
          retained: result.retained,
          denied: result.denied,
          waiting: result.waiting,
        }),
      );
      refresh();
    },
  });
  const decide = trpc.reallotment.decide.useMutation({
    onSuccess: (_data, variables) => {
      setMessage(
        variables.approve ? t("reallot.roomRetained") : t("reallot.requestDenied"),
      );
      refresh();
    },
  });
  const runVacate = trpc.reallotment.runVacate.useMutation({
    onSuccess: (result) => {
      setMessage(t("reallot.vacated", { count: result.vacated }));
      refresh();
    },
  });

  if (me.isLoading) {
    return <main className="mx-auto max-w-5xl px-6 py-12">{t("reallot.checkingAccess")}</main>;
  }

  if (me.error && !isSignedOut(me.error)) {
    return <LoadError onRetry={() => void me.refetch()} />;
  }

  if (me.error || !canView) {
    return (
      <main className="mx-auto max-w-3xl space-y-6 px-6 py-12">
        <Card>
          <CardHeader>
            <CardTitle>
              {me.error ? t("reallot.signInRequired") : t("reallot.allocatorAccessRequired")}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <p>{t("reallot.accessBody")}</p>
            <Link className="nb-btn nb-btn--primary" href={me.error ? "/login" : "/dashboard"}>
              {me.error ? t("reallot.goToSignIn") : t("reallot.backToDashboard")}
            </Link>
          </CardContent>
        </Card>
      </main>
    );
  }

  const data = overview.data;
  const mutationError = save.error ?? evaluate.error ?? decide.error ?? runVacate.error;

  return (
    <main className="mx-auto max-w-5xl space-y-6 px-6 py-12">
      <header className="space-y-2">
        <p className="nb-tag nb-tag--yellow">{t("reallot.tag")}</p>
        <h1 className="text-3xl font-bold tracking-tight">{t("reallot.title")}</h1>
        <p className="text-sm font-medium text-muted-foreground">
          {data ? `${data.year.label} · ` : ""}{t("reallot.subtitle")}
        </p>
        <div className="flex flex-wrap gap-3 text-sm">
          <Link className="nb-link" href="/dashboard">
            {t("reallot.dashboard")}
          </Link>
          <Link className="nb-link" href="/allocator">
            {t("reallot.allocatorConsole")}
          </Link>
        </div>
      </header>

      {message ? (
        <p className="nb-alert nb-alert--success" role="status">
          {message}
        </p>
      ) : null}
      {data && data.vacatedNow > 0 ? (
        <p className="nb-alert nb-alert--success" role="status">
          {t("reallot.vacatePassed", { count: data.vacatedNow })}
        </p>
      ) : null}
      {mutationError ? <p className="nb-alert">{mutationError.message}</p> : null}
      {overview.error ? <p className="nb-alert">{overview.error.message}</p> : null}
      {overview.isLoading ? <p className="text-sm">{t("reallot.loading")}</p> : null}

      {data ? (
        <>
          <section className="grid gap-4 sm:grid-cols-3">
            <Card>
              <CardHeader>
                <CardTitle>{data.carriedOver}</CardTitle>
              </CardHeader>
              <CardContent className="text-sm text-muted-foreground">
                {t("reallot.carriedOverBody", { year: data.year.label })}
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>{data.renewed}</CardTitle>
              </CardHeader>
              <CardContent className="text-sm text-muted-foreground">
                {t("reallot.renewedBody", { year: data.year.label })}
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>
                  {data.groups.filter((group) => group.status === "retention_requested").length}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-sm text-muted-foreground">
                {t("reallot.requestsWaiting")}
              </CardContent>
            </Card>
          </section>

          <Card>
            <CardHeader>
              <CardTitle>{t("reallot.rulesTitle")}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 text-sm">
              <p className="text-muted-foreground">
                {t("reallot.rulesBody")}
              </p>
              <form
                className="flex flex-wrap items-end gap-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  setMessage(null);
                  save.mutate({ threshold: Number(threshold), vacateOn: vacateOn || null });
                }}
              >
                <div className="space-y-1">
                  <Label htmlFor="retentionThreshold">{t("reallot.retentionThreshold")}</Label>
                  <Input
                    id="retentionThreshold"
                    type="number"
                    min={0}
                    max={10}
                    step="0.01"
                    value={threshold}
                    onChange={(event) => setThreshold(event.target.value)}
                    disabled={!canManage}
                    required
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="vacateOn">{t("reallot.vacateDate")}</Label>
                  <Input
                    id="vacateOn"
                    type="date"
                    value={vacateOn}
                    onChange={(event) => setVacateOn(event.target.value)}
                    disabled={!canManage}
                  />
                </div>
                {canManage ? (
                  <Button type="submit" disabled={save.isPending}>
                    {save.isPending ? t("reallot.saving") : t("reallot.save")}
                  </Button>
                ) : null}
              </form>
              {canManage ? (
                <div className="flex flex-wrap gap-3">
                  <Button
                    type="button"
                    className="nb-btn--yellow"
                    disabled={evaluate.isPending}
                    onClick={() => {
                      setMessage(null);
                      evaluate.mutate();
                    }}
                  >
                    {evaluate.isPending ? t("reallot.evaluating") : t("reallot.evaluate")}
                  </Button>
                  <Button
                    type="button"
                    className="nb-btn--red"
                    disabled={runVacate.isPending || !data.vacateOn || data.carriedOver === 0}
                    onClick={() => {
                      if (
                        window.confirm(
                          t("reallot.confirmVacate", {
                            count: data.carriedOver,
                            year: data.year.label,
                          }),
                        )
                      ) {
                        setMessage(null);
                        runVacate.mutate();
                      }
                    }}
                  >
                    {t("reallot.vacateNow")}
                  </Button>
                </div>
              ) : null}
            </CardContent>
          </Card>

          <section className="space-y-3">
            <h2 className="text-xl font-bold">{t("reallot.groupsTitle")}</h2>
            {data.groups.length === 0 ? (
              <Card>
                <CardContent className="pt-6 text-sm text-muted-foreground">
                  {t("reallot.noGroups")}
                </CardContent>
              </Card>
            ) : null}
            {data.groups.map((group) => (
              <Card key={group.id}>
                <CardHeader>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={STATUS_CLASS[group.status] ?? "nb-tag"}>
                      {enumLabel(t, group.status)}
                    </span>
                    <span className="nb-tag">
                      {t("reallot.avgCgpa", {
                        value:
                          group.avgCgpa === null
                            ? t("reallot.missing")
                            : group.avgCgpa.toFixed(2),
                      })}
                    </span>
                  </div>
                  <CardTitle className="pt-1">{group.room}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3 text-sm">
                  <ul className="space-y-2">
                    {group.members.map((member) => (
                      <li key={member.studentId} className="nb-row flex flex-wrap justify-between gap-2">
                        <span>
                          <span className="font-bold">{member.name}</span> · {rollLabel(t, member.rollNumber)}
                        </span>
                        <span className="text-muted-foreground">
                          {t("reallot.memberMeta", {
                            cgpa: member.cgpa ?? "—",
                            status: member.applicationStatus,
                          })}
                        </span>
                      </li>
                    ))}
                  </ul>
                  {canManage && ["retention_requested", "retention_denied"].includes(group.status) ? (
                    <div className="flex flex-wrap gap-3">
                      <Button
                        type="button"
                        className="nb-btn--green nb-btn--sm"
                        disabled={decide.isPending}
                        onClick={() => {
                          setMessage(null);
                          decide.mutate({ groupId: group.id, approve: true });
                        }}
                      >
                        {t("reallot.keepRoom")}
                      </Button>
                      {group.status === "retention_requested" ? (
                        <Button
                          type="button"
                          className="nb-btn--ghost nb-btn--sm"
                          disabled={decide.isPending}
                          onClick={() => {
                            setMessage(null);
                            decide.mutate({ groupId: group.id, approve: false });
                          }}
                        >
                          {t("reallot.deny")}
                        </Button>
                      ) : null}
                    </div>
                  ) : null}
                </CardContent>
              </Card>
            ))}
          </section>
        </>
      ) : null}
    </main>
  );
}
