"use client";

import { useState } from "react";
import { Button, Card, CardContent, CardHeader, CardTitle, Input, Label } from "@hostel/ui";
import { AdminGate, AdminHeader } from "@/components/admin-gate";
import { trpc } from "@/lib/trpc";

const PAGE_SIZE = 50;

type Filters = {
  actor: string;
  entity: string;
  action: string;
  from: string;
  to: string;
};

const EMPTY_FILTERS: Filters = { actor: "", entity: "", action: "", from: "", to: "" };

function formatDateTime(value: string | Date) {
  return new Date(value).toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function AuditScreen() {
  const [draft, setDraft] = useState<Filters>(EMPTY_FILTERS);
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [page, setPage] = useState(0);
  const [openId, setOpenId] = useState<string | null>(null);

  const facets = trpc.admin.auditFacets.useQuery();
  const log = trpc.admin.auditLog.useQuery({
    actor: filters.actor,
    entity: filters.entity || undefined,
    action: filters.action || undefined,
    from: filters.from || undefined,
    to: filters.to || undefined,
    page,
    pageSize: PAGE_SIZE,
  });

  const total = log.data?.total ?? 0;
  const lastPage = Math.max(0, Math.ceil(total / PAGE_SIZE) - 1);

  return (
    <main className="mx-auto max-w-5xl space-y-6 px-6 py-12">
      <AdminHeader
        title="Audit log"
        subtitle="Every staff action, newest first. Anonymous complaints never record their author."
      />

      <Card>
        <CardHeader>
          <CardTitle>Filters</CardTitle>
        </CardHeader>
        <CardContent>
          <form
            className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
            onSubmit={(event) => {
              event.preventDefault();
              setPage(0);
              setFilters(draft);
            }}
          >
            <div className="space-y-1">
              <Label htmlFor="auditActor">Person (name or email)</Label>
              <Input
                id="auditActor"
                value={draft.actor}
                onChange={(event) => setDraft({ ...draft, actor: event.target.value })}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="auditEntity">Record type</Label>
              <select
                id="auditEntity"
                className="nb-input"
                value={draft.entity}
                onChange={(event) => setDraft({ ...draft, entity: event.target.value })}
              >
                <option value="">All</option>
                {facets.data?.entities.map((entity) => (
                  <option key={entity} value={entity}>
                    {entity}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="auditAction">Action</Label>
              <select
                id="auditAction"
                className="nb-input"
                value={draft.action}
                onChange={(event) => setDraft({ ...draft, action: event.target.value })}
              >
                <option value="">All</option>
                {facets.data?.actions.map((action) => (
                  <option key={action} value={action}>
                    {action}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="auditFrom">From</Label>
              <Input
                id="auditFrom"
                type="date"
                value={draft.from}
                onChange={(event) => setDraft({ ...draft, from: event.target.value })}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="auditTo">To</Label>
              <Input
                id="auditTo"
                type="date"
                value={draft.to}
                onChange={(event) => setDraft({ ...draft, to: event.target.value })}
              />
            </div>
            <div className="flex items-end gap-3">
              <Button type="submit">Apply</Button>
              <Button
                type="button"
                className="nb-btn--ghost"
                onClick={() => {
                  setDraft(EMPTY_FILTERS);
                  setFilters(EMPTY_FILTERS);
                  setPage(0);
                }}
              >
                Clear
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {log.error ? <p className="nb-alert">{log.error.message}</p> : null}
      {log.isLoading ? <p className="text-sm">Loading audit entries...</p> : null}

      {log.data ? (
        <Card>
          <CardHeader>
            <CardTitle>
              {total} entr{total === 1 ? "y" : "ies"}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            {log.data.rows.length === 0 ? (
              <p className="text-muted-foreground">No entries match these filters.</p>
            ) : null}
            <ul className="space-y-2">
              {log.data.rows.map((row) => (
                <li key={row.id} className="nb-row space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="nb-tag nb-tag--yellow">{row.action}</span>
                      <span className="font-medium">{row.entity}</span>
                      {row.entityId ? (
                        <span className="font-mono text-xs text-muted-foreground">
                          {row.entityId}
                        </span>
                      ) : null}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {formatDateTime(row.createdAt)}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span>
                      {row.actorName ? `${row.actorName} (${row.actorEmail})` : "System / deleted user"}
                    </span>
                    {row.metadata ? (
                      <Button
                        type="button"
                        className="nb-btn--link nb-btn--sm"
                        aria-expanded={openId === row.id}
                        onClick={() => setOpenId(openId === row.id ? null : row.id)}
                      >
                        {openId === row.id ? "Hide details" : "Details"}
                      </Button>
                    ) : null}
                  </div>
                  {openId === row.id && row.metadata ? (
                    <pre className="overflow-x-auto border-2 border-nb-black bg-nb-paper p-3 font-mono text-xs">
                      {JSON.stringify(row.metadata, null, 2)}
                    </pre>
                  ) : null}
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap items-center gap-3 pt-2">
              <Button
                type="button"
                className="nb-btn--secondary nb-btn--sm"
                disabled={page === 0 || log.isFetching}
                onClick={() => setPage(page - 1)}
              >
                Newer
              </Button>
              <span className="text-xs font-medium">
                Page {page + 1} of {lastPage + 1}
              </span>
              <Button
                type="button"
                className="nb-btn--secondary nb-btn--sm"
                disabled={page >= lastPage || log.isFetching}
                onClick={() => setPage(page + 1)}
              >
                Older
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : null}
    </main>
  );
}

export default function AdminAuditPage() {
  return (
    <AdminGate>
      <AuditScreen />
    </AdminGate>
  );
}
