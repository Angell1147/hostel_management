"use client";

import Link from "next/link";
import { useState } from "react";
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Input,
  Label,
} from "@hostel/ui";
import { trpc } from "@/lib/trpc";
import { useLocale } from "@/lib/locale";
import { LoadError, isSignedOut } from "@/components/load-error";
import { enumLabel } from "@/lib/labels";
import { formatDate } from "@/lib/format";

function todayClient() {
  return new Date().toLocaleDateString("en-CA");
}

function statusClass(status: string) {
  if (status === "approved") return "nb-tag nb-tag--green";
  if (status === "rejected") return "nb-tag nb-tag--red";
  return "nb-tag nb-tag--yellow";
}

export default function StaffLeavePage() {
  const { t, locale } = useLocale();
  const utils = trpc.useUtils();
  const me = trpc.auth.me.useQuery(undefined, { retry: false });
  const roles = me.data?.assignments.map((assignment) => assignment.role) ?? [];
  const isStaff = roles.some((role) => role !== "student");
  const isAdmin = roles.includes("administrator");
  const canApprove = roles.includes("rector") || isAdmin;

  const mine = trpc.security.staffLeave.mine.useQuery(undefined, {
    enabled: isStaff,
    retry: false,
  });
  const approvals = trpc.security.staffLeave.list.useQuery(
    { status: "pending" },
    { enabled: canApprove, retry: false },
  );

  const [fromDate, setFromDate] = useState(todayClient);
  const [toDate, setToDate] = useState(todayClient);
  const [reason, setReason] = useState("");
  const [message, setMessage] = useState<string | null>(null);

  const create = trpc.security.staffLeave.create.useMutation({
    onSuccess: (request) => {
      setMessage(
        request.level === 1 ? t("staff.submittedRector") : t("staff.submittedAdmin"),
      );
      setReason("");
      utils.security.staffLeave.mine.invalidate();
      utils.security.staffLeave.list.invalidate();
    },
  });
  const decide = trpc.security.staffLeave.decide.useMutation({
    onSuccess: () => {
      utils.security.staffLeave.list.invalidate();
      utils.security.staffLeave.mine.invalidate();
    },
  });

  if (me.isLoading) {
    return <main className="mx-auto max-w-5xl px-6 py-12">{t("shared.checkingAccess")}</main>;
  }

  if (me.error && !isSignedOut(me.error)) {
    return <LoadError onRetry={() => void me.refetch()} />;
  }

  if (me.error || !isStaff) {
    return (
      <main className="mx-auto max-w-3xl space-y-6 px-6 py-12">
        <Card>
          <CardHeader>
            <CardTitle>
              {me.error ? t("shared.signInRequired") : t("staff.accessRequired")}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p>{t("staff.accessBody")}</p>
            <Link className="nb-btn nb-btn--primary" href={me.error ? "/login" : "/dashboard"}>
              {me.error ? t("shared.goToSignIn") : t("shared.backToDashboard")}
            </Link>
          </CardContent>
        </Card>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-5xl space-y-6 px-6 py-12">
      <header className="space-y-2">
        <p className="nb-tag nb-tag--yellow">{t("staff.tag")}</p>
        <h1 className="text-3xl font-bold tracking-tight">{t("staff.title")}</h1>
        <p className="text-sm font-medium text-muted-foreground">{t("staff.subtitle")}</p>
        <div className="flex flex-wrap gap-3 text-sm">
          <Link className="nb-link" href="/dashboard">
            {t("shared.backToDashboard")}
          </Link>
          {canApprove ? (
            <Link className="nb-link" href="/security">
              {t("gate.securityDesk")}
            </Link>
          ) : null}
          {roles.includes("watchman") || isAdmin ? (
            <Link className="nb-link" href="/gate">
              {t("staff.gateDesk")}
            </Link>
          ) : null}
        </div>
      </header>

      {message ? (
        <p className="nb-alert nb-alert--success" role="status">
          {message}
        </p>
      ) : null}

      {!isAdmin ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("staff.requestLeave")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="leaveFrom">{t("shared.from")}</Label>
                <Input
                  id="leaveFrom"
                  type="date"
                  value={fromDate}
                  onChange={(event) => setFromDate(event.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="leaveTo">{t("shared.to")}</Label>
                <Input
                  id="leaveTo"
                  type="date"
                  value={toDate}
                  onChange={(event) => setToDate(event.target.value)}
                />
              </div>
              <div className="space-y-1 sm:col-span-2">
                <Label htmlFor="leaveReason">{t("shared.reason")}</Label>
                <textarea
                  id="leaveReason"
                  className="nb-input min-h-24"
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  placeholder={t("shared.optional")}
                />
              </div>
            </div>
            {create.error ? <p className="nb-alert">{create.error.message}</p> : null}
            <Button
              type="button"
              disabled={create.isPending}
              onClick={() =>
                create.mutate({
                  fromDate,
                  toDate,
                  reason,
                })
              }
            >
              {create.isPending ? t("shared.submitting") : t("staff.submitRequest")}
            </Button>
          </CardContent>
        </Card>
      ) : (
        <p className="nb-alert">{t("staff.adminNote")}</p>
      )}

      <Card className="nb-card--paper">
        <CardHeader>
          <CardTitle>{t("staff.myLeave")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          {mine.error ? <p className="nb-alert">{mine.error.message}</p> : null}
          {mine.data?.length === 0 ? (
            <p className="text-muted-foreground">{t("staff.noLeave")}</p>
          ) : null}
          {mine.data?.map((request) => (
            <div key={request.id} className="nb-row flex-wrap">
              <div>
                <p className="font-bold">
                  {t("staff.dateLevel", {
                    from: formatDate(request.fromDate, locale),
                    to: formatDate(request.toDate, locale),
                    level: request.level,
                  })}
                </p>
                <p className="text-xs text-muted-foreground">
                  {request.reason ?? t("shared.noReason")}
                </p>
              </div>
              <span className={statusClass(request.status)}>{enumLabel(t, request.status)}</span>
            </div>
          ))}
        </CardContent>
      </Card>

      {canApprove ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("staff.pendingApprovals")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {decide.error ? <p className="nb-alert">{decide.error.message}</p> : null}
            {approvals.error ? <p className="nb-alert">{approvals.error.message}</p> : null}
            {approvals.data?.length === 0 ? (
              <p className="text-muted-foreground">{t("staff.noPending")}</p>
            ) : null}
            {approvals.data?.map((request) => (
              <div key={request.id} className="space-y-2 border-2 border-nb-black bg-white p-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="font-bold">{request.userName}</p>
                    <p className="text-xs text-muted-foreground">{request.userEmail}</p>
                    <p className="text-xs">
                      {t("staff.dateLevel", {
                        from: formatDate(request.fromDate, locale),
                        to: formatDate(request.toDate, locale),
                        level: request.level,
                      })}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {request.reason ?? t("shared.noReason")}
                    </p>
                  </div>
                  <span className={statusClass(request.status)}>{enumLabel(t, request.status)}</span>
                </div>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    className="nb-btn--green"
                    disabled={decide.isPending}
                    onClick={() => decide.mutate({ requestId: request.id, approve: true })}
                  >
                    {t("shared.approve")}
                  </Button>
                  <Button
                    type="button"
                    className="nb-btn--red"
                    disabled={decide.isPending}
                    onClick={() => decide.mutate({ requestId: request.id, approve: false })}
                  >
                    {t("shared.reject")}
                  </Button>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}
    </main>
  );
}
