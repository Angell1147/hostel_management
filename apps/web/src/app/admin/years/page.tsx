"use client";

import { useState } from "react";
import { Button, Card, CardContent, CardHeader, CardTitle, Input, Label } from "@hostel/ui";
import { AdminGate, AdminHeader } from "@/components/admin-gate";
import { trpc } from "@/lib/trpc";
import { useLocale } from "@/lib/locale";
import { formatDate } from "@/lib/format";

function YearsScreen() {
  const { t, locale } = useLocale();
  const utils = trpc.useUtils();
  const years = trpc.admin.years.useQuery();
  const [message, setMessage] = useState<string | null>(null);
  const [label, setLabel] = useState("");
  const [startsOn, setStartsOn] = useState("");
  const [endsOn, setEndsOn] = useState("");

  const create = trpc.admin.createYear.useMutation({
    onSuccess: (created) => {
      setMessage(t("adminYears.created", { label: created.label }));
      setLabel("");
      setStartsOn("");
      setEndsOn("");
      utils.admin.years.invalidate();
    },
  });
  const activate = trpc.admin.activateYear.useMutation({
    onSuccess: (result) => {
      setMessage(
        result.previous
          ? t("adminYears.activatedArchived", {
              label: result.label,
              previous: result.previous,
            })
          : t("adminYears.activated", { label: result.label }),
      );
      utils.invalidate();
    },
  });

  const mutationError = create.error ?? activate.error;

  return (
    <main className="mx-auto max-w-5xl space-y-6 px-6 py-12">
      <AdminHeader title={t("adminYears.title")} subtitle={t("adminYears.subtitle")} />

      {message ? (
        <p className="nb-alert nb-alert--success" role="status">
          {message}
        </p>
      ) : null}
      {mutationError ? <p className="nb-alert">{mutationError.message}</p> : null}
      {years.error ? <p className="nb-alert">{years.error.message}</p> : null}

      <Card>
        <CardHeader>
          <CardTitle>{t("adminYears.whatTitle")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          <p>{t("adminYears.whatBody1")}</p>
          <p>{t("adminYears.whatBody2")}</p>
          {years.data ? (
            <p className="font-bold">
              {t("adminYears.residents", { count: years.data.activeResidents })}
            </p>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("adminYears.createTitle")}</CardTitle>
        </CardHeader>
        <CardContent>
          <form
            className="grid gap-3 sm:grid-cols-4"
            onSubmit={(event) => {
              event.preventDefault();
              setMessage(null);
              create.mutate({ label: label.trim(), startsOn, endsOn });
            }}
          >
            <div className="space-y-1">
              <Label htmlFor="yearLabel">{t("adminYears.label")}</Label>
              <Input
                id="yearLabel"
                value={label}
                onChange={(event) => setLabel(event.target.value)}
                placeholder="2027-28"
                required
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="yearStart">{t("adminYears.startsOn")}</Label>
              <Input
                id="yearStart"
                type="date"
                value={startsOn}
                onChange={(event) => setStartsOn(event.target.value)}
                required
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="yearEnd">{t("adminYears.endsOn")}</Label>
              <Input
                id="yearEnd"
                type="date"
                value={endsOn}
                onChange={(event) => setEndsOn(event.target.value)}
                required
              />
            </div>
            <div className="flex items-end">
              <Button type="submit" disabled={create.isPending}>
                {create.isPending ? t("adminYears.creating") : t("adminYears.create")}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <section className="space-y-3">
        {years.isLoading ? <p className="text-sm">{t("adminYears.loading")}</p> : null}
        {years.data?.years.map((year) => (
          <Card key={year.id}>
            <CardContent className="flex flex-wrap items-center justify-between gap-4 pt-6 text-sm">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xl font-bold">{year.label}</span>
                  {year.isActive ? (
                    <span className="nb-tag nb-tag--green">{t("adminYears.active")}</span>
                  ) : (
                    <span className="nb-tag">{t("adminYears.inactive")}</span>
                  )}
                </div>
                <p className="text-muted-foreground">
                  {t("adminYears.range", {
                    start: formatDate(year.startsOn, locale),
                    end: formatDate(year.endsOn, locale),
                  })}{" "}
                  ·{" "}
                  {t("adminYears.counts", {
                    applications: year.applications,
                    allocations: year.allocations,
                  })}
                </p>
              </div>
              {!year.isActive ? (
                <Button
                  type="button"
                  className="nb-btn--yellow"
                  disabled={activate.isPending}
                  onClick={() => {
                    if (window.confirm(t("adminYears.activateConfirm", { label: year.label }))) {
                      setMessage(null);
                      activate.mutate({ yearId: year.id });
                    }
                  }}
                >
                  {t("adminYears.makeActive")}
                </Button>
              ) : null}
            </CardContent>
          </Card>
        ))}
      </section>
    </main>
  );
}

export default function AdminYearsPage() {
  return (
    <AdminGate>
      <YearsScreen />
    </AdminGate>
  );
}
