"use client";

import { useState } from "react";
import { Button, Card, CardContent, CardHeader, CardTitle, Input, Label } from "@hostel/ui";
import { AdminGate, AdminHeader } from "@/components/admin-gate";
import { trpc } from "@/lib/trpc";

function formatDate(value: string | Date) {
  return new Date(value).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function YearsScreen() {
  const utils = trpc.useUtils();
  const years = trpc.admin.years.useQuery();
  const [message, setMessage] = useState<string | null>(null);
  const [label, setLabel] = useState("");
  const [startsOn, setStartsOn] = useState("");
  const [endsOn, setEndsOn] = useState("");

  const create = trpc.admin.createYear.useMutation({
    onSuccess: (created) => {
      setMessage(`Academic year ${created.label} created. It is not active yet.`);
      setLabel("");
      setStartsOn("");
      setEndsOn("");
      utils.admin.years.invalidate();
    },
  });
  const activate = trpc.admin.activateYear.useMutation({
    onSuccess: (result) => {
      setMessage(
        `${result.label} is now the active year${result.previous ? `; ${result.previous} is archived` : ""}.`,
      );
      utils.invalidate();
    },
  });

  const mutationError = create.error ?? activate.error;

  return (
    <main className="mx-auto max-w-5xl space-y-6 px-6 py-12">
      <AdminHeader
        title="Academic years"
        subtitle="One year is active at a time. Switching is manual; there is no automatic rollover."
      />

      {message ? (
        <p className="nb-alert nb-alert--success" role="status">
          {message}
        </p>
      ) : null}
      {mutationError ? <p className="nb-alert">{mutationError.message}</p> : null}
      {years.error ? <p className="nb-alert">{years.error.message}</p> : null}

      <Card>
        <CardHeader>
          <CardTitle>What switching the year does</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          <p>
            Residents keep their beds and all their data carries forward. The previous year becomes a
            read-only archive of its applications, ranklist, offers and fees.
          </p>
          <p>
            Applications, the ranklist, fee assignments and the registration window start fresh for
            the new year. Set the new registration and fee window from the Fee manager after
            switching.
          </p>
          {years.data ? (
            <p className="font-bold">Current residents: {years.data.activeResidents}</p>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Create the next year</CardTitle>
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
              <Label htmlFor="yearLabel">Label</Label>
              <Input
                id="yearLabel"
                value={label}
                onChange={(event) => setLabel(event.target.value)}
                placeholder="2027-28"
                required
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="yearStart">Starts on</Label>
              <Input
                id="yearStart"
                type="date"
                value={startsOn}
                onChange={(event) => setStartsOn(event.target.value)}
                required
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="yearEnd">Ends on</Label>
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
                {create.isPending ? "Creating..." : "Create year"}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <section className="space-y-3">
        {years.isLoading ? <p className="text-sm">Loading years...</p> : null}
        {years.data?.years.map((year) => (
          <Card key={year.id}>
            <CardContent className="flex flex-wrap items-center justify-between gap-4 pt-6 text-sm">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xl font-bold">{year.label}</span>
                  {year.isActive ? (
                    <span className="nb-tag nb-tag--green">active</span>
                  ) : (
                    <span className="nb-tag">inactive</span>
                  )}
                </div>
                <p className="text-muted-foreground">
                  {formatDate(year.startsOn)} – {formatDate(year.endsOn)} · {year.applications}{" "}
                  applications · {year.allocations} allocations
                </p>
              </div>
              {!year.isActive ? (
                <Button
                  type="button"
                  className="nb-btn--yellow"
                  disabled={activate.isPending}
                  onClick={() => {
                    if (
                      window.confirm(
                        `Make ${year.label} the active academic year? The current year will be archived. Residents keep their beds.`,
                      )
                    ) {
                      setMessage(null);
                      activate.mutate({ yearId: year.id });
                    }
                  }}
                >
                  Make active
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
