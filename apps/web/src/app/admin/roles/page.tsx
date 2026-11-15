"use client";

import { useState } from "react";
import { Button, Card, CardContent, CardHeader, CardTitle, Input, Label } from "@hostel/ui";
import { AdminGate, AdminHeader } from "@/components/admin-gate";
import { trpc } from "@/lib/trpc";
import { useLocale } from "@/lib/locale";
import { formatDate } from "@/lib/format";

type ManagedRole =
  | "allocator"
  | "warden"
  | "rector"
  | "mess_manager"
  | "mess_staff"
  | "accountant"
  | "watchman"
  | "administrator";

function AssignForm({ userId, onDone }: { userId: string; onDone: (text: string) => void }) {
  const { t } = useLocale();
  const utils = trpc.useUtils();
  const options = trpc.admin.scopeOptions.useQuery();
  const [role, setRole] = useState<ManagedRole>("warden");
  const [scopeId, setScopeId] = useState("");

  function roleLabel(value: string) {
    if (value === "student") return t("adminRoles.roleStudent");
    if (value === "allocator") return t("adminRoles.roleAllocator");
    if (value === "warden") return t("adminRoles.roleWarden");
    if (value === "rector") return t("adminRoles.roleRector");
    if (value === "mess_manager") return t("adminRoles.roleMessManager");
    if (value === "mess_staff") return t("adminRoles.roleMessStaff");
    if (value === "accountant") return t("adminRoles.roleAccountant");
    if (value === "watchman") return t("adminRoles.roleWatchman");
    return t("adminRoles.roleAdministrator");
  }

  const assign = trpc.admin.assignRole.useMutation({
    onSuccess: () => {
      onDone(t("adminRoles.assigned", { role: roleLabel(role) }));
      setScopeId("");
      utils.admin.users.invalidate();
    },
  });

  const scope = options.data?.roles.find((row) => row.role === role)?.scope ?? "global";
  const scopeChoices =
    scope === "hostel"
      ? (options.data?.hostels ?? []).map((row) => ({
          id: row.id,
          label: `${t("adminRoles.block")} ${row.code}`,
        }))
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
        <Label htmlFor={`role-${userId}`}>{t("adminRoles.addRole")}</Label>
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
              {roleLabel(row.role)}
            </option>
          ))}
        </select>
      </div>
      {scope !== "global" ? (
        <div className="space-y-1">
          <Label htmlFor={`scope-${userId}`}>
            {scope === "hostel"
              ? t("adminRoles.block")
              : scope === "mess"
                ? t("adminRoles.mess")
                : t("adminRoles.zone")}
          </Label>
          <select
            id={`scope-${userId}`}
            className="nb-input"
            value={scopeId}
            onChange={(event) => setScopeId(event.target.value)}
            required
          >
            <option value="">{t("adminRoles.choose")}</option>
            {scopeChoices.map((choice) => (
              <option key={choice.id} value={choice.id}>
                {choice.label}
              </option>
            ))}
          </select>
        </div>
      ) : (
        <p className="pb-2 text-xs text-muted-foreground">{t("adminRoles.appliesAll")}</p>
      )}
      <Button type="submit" className="nb-btn--sm" disabled={assign.isPending}>
        {assign.isPending ? t("adminRoles.assigning") : t("adminRoles.assign")}
      </Button>
      {assign.error ? <p className="nb-alert w-full">{assign.error.message}</p> : null}
    </form>
  );
}

function RolesScreen() {
  const { t, locale } = useLocale();
  const utils = trpc.useUtils();
  const [query, setQuery] = useState("");
  const [submittedQuery, setSubmittedQuery] = useState("");
  const [includeStudents, setIncludeStudents] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  function roleLabel(value: string) {
    if (value === "student") return t("adminRoles.roleStudent");
    if (value === "allocator") return t("adminRoles.roleAllocator");
    if (value === "warden") return t("adminRoles.roleWarden");
    if (value === "rector") return t("adminRoles.roleRector");
    if (value === "mess_manager") return t("adminRoles.roleMessManager");
    if (value === "mess_staff") return t("adminRoles.roleMessStaff");
    if (value === "accountant") return t("adminRoles.roleAccountant");
    if (value === "watchman") return t("adminRoles.roleWatchman");
    return t("adminRoles.roleAdministrator");
  }

  const users = trpc.admin.users.useQuery({
    query: submittedQuery,
    staffOnly: !includeStudents,
    limit: 50,
  });

  const revoke = trpc.admin.revokeRole.useMutation({
    onSuccess: () => {
      setMessage(t("adminRoles.revoked"));
      utils.admin.users.invalidate();
    },
  });
  const setDisabled = trpc.admin.setDisabled.useMutation({
    onSuccess: (_data, variables) => {
      setMessage(
        variables.disabled ? t("adminRoles.accountDisabled") : t("adminRoles.accountReenabled"),
      );
      utils.admin.users.invalidate();
    },
  });

  const mutationError = revoke.error ?? setDisabled.error;

  return (
    <main className="mx-auto max-w-5xl space-y-6 px-6 py-12">
      <AdminHeader title={t("adminRoles.title")} subtitle={t("adminRoles.subtitle")} />

      <Card>
        <CardHeader>
          <CardTitle>{t("adminRoles.findTitle")}</CardTitle>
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
              <Label htmlFor="userQuery">{t("adminRoles.nameOrEmail")}</Label>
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
              {t("adminRoles.includeStudents")}
            </label>
            <Button type="submit">{t("adminRoles.search")}</Button>
          </form>
          <p className="pt-3 text-xs text-muted-foreground">{t("adminRoles.seedNote")}</p>
        </CardContent>
      </Card>

      {message ? (
        <p className="nb-alert nb-alert--success" role="status">
          {message}
        </p>
      ) : null}
      {mutationError ? <p className="nb-alert">{mutationError.message}</p> : null}
      {users.error ? <p className="nb-alert">{users.error.message}</p> : null}
      {users.isLoading ? <p className="text-sm">{t("adminRoles.loading")}</p> : null}
      {users.data?.length === 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("adminRoles.noMatches")}</CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            {t("adminRoles.noMatchesBody")}
          </CardContent>
        </Card>
      ) : null}

      <section className="space-y-4">
        {users.data?.map((row) => (
          <Card key={row.id}>
            <CardHeader>
              <div className="flex flex-wrap items-center gap-2">
                {row.disabledAt ? (
                  <span className="nb-tag nb-tag--red">{t("adminRoles.disabled")}</span>
                ) : (
                  <span className="nb-tag nb-tag--green">{t("adminRoles.active")}</span>
                )}
                {row.isSelf ? (
                  <span className="nb-tag nb-tag--yellow">{t("adminRoles.you")}</span>
                ) : null}
              </div>
              <CardTitle className="pt-1">{row.name}</CardTitle>
              <p className="text-sm text-muted-foreground">
                {row.email} · {t("adminRoles.joined", { date: formatDate(row.createdAt, locale) })}
                {row.disabledAt
                  ? ` · ${t("adminRoles.disabledOn", {
                      date: formatDate(row.disabledAt, locale),
                    })}`
                  : ""}
              </p>
            </CardHeader>
            <CardContent className="space-y-4 text-sm">
              <ul className="space-y-2">
                {row.assignments.length === 0 ? (
                  <li className="text-muted-foreground">{t("adminRoles.noRoles")}</li>
                ) : null}
                {row.assignments.map((assignment) => (
                  <li
                    key={`${assignment.kind}-${assignment.id}`}
                    className="nb-row flex flex-wrap items-center justify-between gap-2"
                  >
                    <span>
                      <span className="nb-tag">{roleLabel(assignment.role)}</span>{" "}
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
                              t("adminRoles.revokeConfirm", {
                                role: roleLabel(assignment.role),
                                scope: assignment.scopeLabel,
                                name: row.name,
                              }),
                            )
                          ) {
                            setMessage(null);
                            revoke.mutate({ kind: assignment.kind, id: assignment.id });
                          }
                        }}
                      >
                        {t("adminRoles.revoke")}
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
                      window.confirm(t("adminRoles.disableConfirm", { name: row.name }))
                    ) {
                      setMessage(null);
                      setDisabled.mutate({ userId: row.id, disabled: disable });
                    }
                  }}
                >
                  {row.disabledAt ? t("adminRoles.reenable") : t("adminRoles.disableAccount")}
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
