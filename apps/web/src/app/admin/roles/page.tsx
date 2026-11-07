"use client";

import { useState } from "react";
import { Button, Card, CardContent, CardHeader, CardTitle, Input, Label } from "@hostel/ui";
import { AdminGate, AdminHeader } from "@/components/admin-gate";
import { trpc } from "@/lib/trpc";

const ROLE_LABEL: Record<string, string> = {
  student: "Student",
  allocator: "Allocator",
  warden: "Warden",
  rector: "Rector",
  mess_manager: "Mess Manager",
  mess_staff: "Mess Staff",
  accountant: "Accountant",
  watchman: "Watchman",
  administrator: "Administrator",
};

type ManagedRole =
  | "allocator"
  | "warden"
  | "rector"
  | "mess_manager"
  | "mess_staff"
  | "accountant"
  | "watchman"
  | "administrator";

function formatDate(value: string | Date) {
  return new Date(value).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function AssignForm({ userId, onDone }: { userId: string; onDone: (text: string) => void }) {
  const utils = trpc.useUtils();
  const options = trpc.admin.scopeOptions.useQuery();
  const [role, setRole] = useState<ManagedRole>("warden");
  const [scopeId, setScopeId] = useState("");

  const assign = trpc.admin.assignRole.useMutation({
    onSuccess: () => {
      onDone(`${ROLE_LABEL[role]} role assigned.`);
      setScopeId("");
      utils.admin.users.invalidate();
    },
  });

  const scope = options.data?.roles.find((row) => row.role === role)?.scope ?? "global";
  const scopeChoices =
    scope === "hostel"
      ? (options.data?.hostels ?? []).map((row) => ({ id: row.id, label: `Block ${row.code}` }))
      : scope === "mess"
        ? (options.data?.messes ?? []).map((row) => ({ id: row.id, label: row.name }))
        : scope === "zone"
          ? (options.data?.zones ?? []).map((row) => ({ id: row.id, label: row.name }))
          : [];

  return (
    <form
      className="flex flex-wrap items-end gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        assign.mutate({
          userId,
          role,
          hostelId: scope === "hostel" ? scopeId || undefined : undefined,
          messId: scope === "mess" ? scopeId || undefined : undefined,
          zoneId: scope === "zone" ? scopeId || undefined : undefined,
        });
      }}
    >
      <div className="space-y-1">
        <Label htmlFor={`role-${userId}`}>Add role</Label>
        <select
          id={`role-${userId}`}
          className="nb-input"
          value={role}
          onChange={(event) => {
            setRole(event.target.value as ManagedRole);
            setScopeId("");
          }}
        >
          {(options.data?.roles ?? []).map((row) => (
            <option key={row.role} value={row.role}>
              {ROLE_LABEL[row.role]}
            </option>
          ))}
        </select>
      </div>
      {scope !== "global" ? (
        <div className="space-y-1">
          <Label htmlFor={`scope-${userId}`}>
            {scope === "hostel" ? "Block" : scope === "mess" ? "Mess" : "Zone"}
          </Label>
          <select
            id={`scope-${userId}`}
            className="nb-input"
            value={scopeId}
            onChange={(event) => setScopeId(event.target.value)}
            required
          >
            <option value="">Choose...</option>
            {scopeChoices.map((choice) => (
              <option key={choice.id} value={choice.id}>
                {choice.label}
              </option>
            ))}
          </select>
        </div>
      ) : (
        <p className="pb-2 text-xs text-muted-foreground">Applies to all hostels.</p>
      )}
      <Button type="submit" className="nb-btn--sm" disabled={assign.isPending}>
        {assign.isPending ? "Assigning..." : "Assign"}
      </Button>
      {assign.error ? <p className="nb-alert w-full">{assign.error.message}</p> : null}
    </form>
  );
}

function RolesScreen() {
  const utils = trpc.useUtils();
  const [query, setQuery] = useState("");
  const [submittedQuery, setSubmittedQuery] = useState("");
  const [includeStudents, setIncludeStudents] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const users = trpc.admin.users.useQuery({
    query: submittedQuery,
    staffOnly: !includeStudents,
    limit: 50,
  });

  const revoke = trpc.admin.revokeRole.useMutation({
    onSuccess: () => {
      setMessage("Role revoked.");
      utils.admin.users.invalidate();
    },
  });
  const setDisabled = trpc.admin.setDisabled.useMutation({
    onSuccess: (_data, variables) => {
      setMessage(variables.disabled ? "Account disabled and signed out." : "Account re-enabled.");
      utils.admin.users.invalidate();
    },
  });

  const mutationError = revoke.error ?? setDisabled.error;

  return (
    <main className="mx-auto max-w-5xl space-y-6 px-6 py-12">
      <AdminHeader
        title="Roles & accounts"
        subtitle="Assign staff roles to existing accounts. Every change is audit-logged."
      />

      <Card>
        <CardHeader>
          <CardTitle>Find a person</CardTitle>
        </CardHeader>
        <CardContent>
          <form
            className="flex flex-wrap items-end gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              setSubmittedQuery(query.trim());
            }}
          >
            <div className="min-w-[16rem] flex-1 space-y-1">
              <Label htmlFor="userQuery">Name or email</Label>
              <Input
                id="userQuery"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="warden.a@vjti.ac.in"
              />
            </div>
            <label className="flex items-center gap-2 pb-2 text-sm font-medium">
              <input
                type="checkbox"
                checked={includeStudents}
                onChange={(event) => setIncludeStudents(event.target.checked)}
              />
              Include students
            </label>
            <Button type="submit">Search</Button>
          </form>
          <p className="pt-3 text-xs text-muted-foreground">
            Roles can only be given to accounts that already exist. Staff accounts currently come
            from the seed script. To give a student account a staff role, tick “Include students”.
          </p>
        </CardContent>
      </Card>

      {message ? (
        <p className="nb-alert nb-alert--success" role="status">
          {message}
        </p>
      ) : null}
      {mutationError ? <p className="nb-alert">{mutationError.message}</p> : null}
      {users.error ? <p className="nb-alert">{users.error.message}</p> : null}
      {users.isLoading ? <p className="text-sm">Loading people...</p> : null}
      {users.data?.length === 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>No matches</CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            Try a different name or email, or include students.
          </CardContent>
        </Card>
      ) : null}

      <section className="space-y-4">
        {users.data?.map((row) => (
          <Card key={row.id}>
            <CardHeader>
              <div className="flex flex-wrap items-center gap-2">
                {row.disabledAt ? (
                  <span className="nb-tag nb-tag--red">disabled</span>
                ) : (
                  <span className="nb-tag nb-tag--green">active</span>
                )}
                {row.isSelf ? <span className="nb-tag nb-tag--yellow">you</span> : null}
              </div>
              <CardTitle className="pt-1">{row.name}</CardTitle>
              <p className="text-sm text-muted-foreground">
                {row.email} · joined {formatDate(row.createdAt)}
                {row.disabledAt ? ` · disabled ${formatDate(row.disabledAt)}` : ""}
              </p>
            </CardHeader>
            <CardContent className="space-y-4 text-sm">
              <ul className="space-y-2">
                {row.assignments.length === 0 ? (
                  <li className="text-muted-foreground">No roles.</li>
                ) : null}
                {row.assignments.map((assignment) => (
                  <li
                    key={`${assignment.kind}-${assignment.id}`}
                    className="nb-row flex flex-wrap items-center justify-between gap-2"
                  >
                    <span>
                      <span className="nb-tag">{ROLE_LABEL[assignment.role]}</span>{" "}
                      <span className="font-medium">{assignment.scopeLabel}</span>
                    </span>
                    {assignment.role !== "student" ? (
                      <Button
                        type="button"
                        className="nb-btn--ghost nb-btn--sm"
                        disabled={revoke.isPending}
                        onClick={() => {
                          if (
                            window.confirm(
                              `Revoke ${ROLE_LABEL[assignment.role]} (${assignment.scopeLabel}) from ${row.name}?`,
                            )
                          ) {
                            setMessage(null);
                            revoke.mutate({ kind: assignment.kind, id: assignment.id });
                          }
                        }}
                      >
                        Revoke
                      </Button>
                    ) : null}
                  </li>
                ))}
              </ul>

              <AssignForm userId={row.id} onDone={setMessage} />

              {!row.isSelf ? (
                <Button
                  type="button"
                  className={row.disabledAt ? "nb-btn--green nb-btn--sm" : "nb-btn--red nb-btn--sm"}
                  disabled={setDisabled.isPending}
                  onClick={() => {
                    const disable = !row.disabledAt;
                    if (
                      !disable ||
                      window.confirm(`Disable ${row.name}? They will be signed out immediately.`)
                    ) {
                      setMessage(null);
                      setDisabled.mutate({ userId: row.id, disabled: disable });
                    }
                  }}
                >
                  {row.disabledAt ? "Re-enable account" : "Disable account"}
                </Button>
              ) : null}
            </CardContent>
          </Card>
        ))}
      </section>
    </main>
  );
}

export default function AdminRolesPage() {
  return (
    <AdminGate>
      <RolesScreen />
    </AdminGate>
  );
}
