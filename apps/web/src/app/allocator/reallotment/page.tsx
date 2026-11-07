"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Button, Card, CardContent, CardHeader, CardTitle, Input, Label } from "@hostel/ui";
import { trpc } from "@/lib/trpc";

const STATUS_CLASS: Record<string, string> = {
  forming: "nb-tag",
  retention_requested: "nb-tag nb-tag--yellow",
  retained: "nb-tag nb-tag--green",
  retention_denied: "nb-tag nb-tag--red",
};

export default function ReallotmentPage() {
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
      setMessage("Re-allotment settings saved.");
      refresh();
    },
  });
  const evaluate = trpc.reallotment.evaluate.useMutation({
    onSuccess: (result) => {
      setMessage(
        `Evaluated: ${result.retained} kept their room, ${result.denied} moved to the ranklist, ${result.waiting} waiting for verification.`,
      );
      refresh();
    },
  });
  const decide = trpc.reallotment.decide.useMutation({
    onSuccess: (_data, variables) => {
      setMessage(variables.approve ? "Room retained." : "Request denied; the group joins the ranklist.");
      refresh();
    },
  });
  const runVacate = trpc.reallotment.runVacate.useMutation({
    onSuccess: (result) => {
      setMessage(`${result.vacated} resident(s) vacated.`);
      refresh();
    },
  });

  if (me.isLoading) {
    return <main className="mx-auto max-w-5xl px-6 py-12">Checking access...</main>;
  }

  if (me.error || !canView) {
    return (
      <main className="mx-auto max-w-3xl space-y-6 px-6 py-12">
        <Card>
          <CardHeader>
            <CardTitle>{me.error ? "Sign in required" : "Allocator access required"}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <p>Year-end re-allotment is managed by the Allocator.</p>
            <Link className="nb-btn nb-btn--primary" href={me.error ? "/login" : "/dashboard"}>
              {me.error ? "Go to sign in" : "Back to dashboard"}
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
        <p className="nb-tag nb-tag--yellow">M7 - Re-allotment</p>
        <h1 className="text-3xl font-bold tracking-tight">Year-end re-allotment</h1>
        <p className="text-sm font-medium text-muted-foreground">
          {data ? `${data.year.label} · ` : ""}Carry-forward requests, retention threshold and the
          vacate date for residents who are not re-allotted.
        </p>
        <div className="flex flex-wrap gap-3 text-sm">
          <Link className="nb-link" href="/dashboard">
            Dashboard
          </Link>
          <Link className="nb-link" href="/allocator">
            Allocator console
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
          The vacate date has passed: {data.vacatedNow} resident(s) were vacated just now.
        </p>
      ) : null}
      {mutationError ? <p className="nb-alert">{mutationError.message}</p> : null}
      {overview.error ? <p className="nb-alert">{overview.error.message}</p> : null}
      {overview.isLoading ? <p className="text-sm">Loading re-allotment...</p> : null}

      {data ? (
        <>
          <section className="grid gap-4 sm:grid-cols-3">
            <Card>
              <CardHeader>
                <CardTitle>{data.carriedOver}</CardTitle>
              </CardHeader>
              <CardContent className="text-sm text-muted-foreground">
                Residents carried over and not yet re-allotted for {data.year.label}
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>{data.renewed}</CardTitle>
              </CardHeader>
              <CardContent className="text-sm text-muted-foreground">
                Residents allotted for {data.year.label} (kept or new rooms)
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>
                  {data.groups.filter((group) => group.status === "retention_requested").length}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-sm text-muted-foreground">
                Carry-forward requests waiting for a decision
              </CardContent>
            </Card>
          </section>

          <Card>
            <CardHeader>
              <CardTitle>Rules for this year</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 text-sm">
              <p className="text-muted-foreground">
                Carry-forward groups whose members are all verified are decided when you press
                Evaluate or generate the ranklist. Average CGPA at or above the threshold keeps the
                room; below it the group joins the ranklist. On the vacate date, everyone still
                carried over is vacated in bulk.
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
                  <Label htmlFor="retentionThreshold">Retention CGPA threshold</Label>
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
                  <Label htmlFor="vacateOn">Vacate date</Label>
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
                    {save.isPending ? "Saving..." : "Save"}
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
                    {evaluate.isPending ? "Evaluating..." : "Evaluate carry-forward requests"}
                  </Button>
                  <Button
                    type="button"
                    className="nb-btn--red"
                    disabled={runVacate.isPending || !data.vacateOn || data.carriedOver === 0}
                    onClick={() => {
                      if (
                        window.confirm(
                          `Vacate all ${data.carriedOver} resident(s) who were not re-allotted for ${data.year.label}?`,
                        )
                      ) {
                        setMessage(null);
                        runVacate.mutate();
                      }
                    }}
                  >
                    Vacate non-re-allotted residents now
                  </Button>
                </div>
              ) : null}
            </CardContent>
          </Card>

          <section className="space-y-3">
            <h2 className="text-xl font-bold">Carry-forward groups</h2>
            {data.groups.length === 0 ? (
              <Card>
                <CardContent className="pt-6 text-sm text-muted-foreground">
                  No carry-forward groups yet. Residents start one from their application page.
                </CardContent>
              </Card>
            ) : null}
            {data.groups.map((group) => (
              <Card key={group.id}>
                <CardHeader>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={STATUS_CLASS[group.status] ?? "nb-tag"}>
                      {group.status.replaceAll("_", " ")}
                    </span>
                    <span className="nb-tag">
                      avg CGPA {group.avgCgpa === null ? "missing" : group.avgCgpa.toFixed(2)}
                    </span>
                  </div>
                  <CardTitle className="pt-1">{group.room}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3 text-sm">
                  <ul className="space-y-2">
                    {group.members.map((member) => (
                      <li key={member.studentId} className="nb-row flex flex-wrap justify-between gap-2">
                        <span>
                          <span className="font-bold">{member.name}</span> · {member.rollNumber}
                        </span>
                        <span className="text-muted-foreground">
                          CGPA {member.cgpa ?? "—"} · application {member.applicationStatus}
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
                        Keep room (override)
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
                          Deny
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
