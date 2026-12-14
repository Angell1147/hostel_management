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
import { formatDate, formatDateTime } from "@/lib/format";
import { ExportLinks } from "@/components/export-links";
import { LoadError, isSignedOut } from "@/components/load-error";
import { enumLabel, placeLabel, rollLabel } from "@/lib/labels";

const TABS = [
  ["attendance", "sec.tabAttendance"],
  ["outpass", "sec.tabOutpasses"],
  ["visitors", "sec.tabVisitors"],
  ["staff", "sec.tabStaffLeave"],
  ["delegation", "sec.tabDelegation"],
] as const;

type Tab = (typeof TABS)[number][0];

function todayClient() {
  return new Date().toLocaleDateString("en-CA");
}

function monthClient() {
  return new Date().toLocaleDateString("en-CA").slice(0, 7);
}

function toInputValue(date: Date) {
  const offset = date.getTimezoneOffset();
  return new Date(date.getTime() - offset * 60_000).toISOString().slice(0, 16);
}

function statusClass(status: string) {
  if (status === "absent" || status === "rejected" || status === "overdue") {
    return "nb-tag nb-tag--red";
  }
  if (status === "pending" || status === "on_out") return "nb-tag nb-tag--yellow";
  if (status === "present" || status === "approved" || status === "returned") {
    return "nb-tag nb-tag--green";
  }
  return "nb-tag";
}

function AttendanceTab({ canMark }: { canMark: boolean }) {
  const { t } = useLocale();
  const utils = trpc.useUtils();
  const [date, setDate] = useState(todayClient);
  const [hostelId, setHostelId] = useState("");
  const [month, setMonth] = useState(monthClient);
  const [edits, setEdits] = useState<Record<string, "present" | "absent" | "on_out">>({});

  const board = trpc.security.attendance.board.useQuery(
    { date, hostelId: hostelId || undefined },
    { retry: false },
  );
  const report = trpc.security.attendance.report.useQuery(
    { month, hostelId: hostelId || undefined },
    { retry: false },
  );
  const save = trpc.security.attendance.save.useMutation({
    onSuccess: () => {
      utils.security.attendance.board.invalidate();
      utils.security.attendance.report.invalidate();
      utils.security.attendance.flagged.invalidate();
    },
  });

  function keyFor(hostel: string, student: string) {
    return `${date}:${hostel}:${student}`;
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>{t("sec.attendanceBoard")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="attendanceDate">{t("sec.nightDate")}</Label>
              <Input
                id="attendanceDate"
                type="date"
                value={date}
                onChange={(event) => setDate(event.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="attendanceHostel">{t("shared.hostel")}</Label>
              <select
                id="attendanceHostel"
                className="nb-input"
                value={hostelId}
                onChange={(event) => setHostelId(event.target.value)}
              >
                <option value="">{t("sec.allMyHostels")}</option>
                {board.data?.hostels.map((hostel) => (
                  <option key={hostel.hostelId} value={hostel.hostelId}>
                    {placeLabel(hostel.hostelName, hostel.hostelCode)}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <p className="text-xs text-muted-foreground">{t("sec.attendanceHint")}</p>
          {save.error ? <p className="nb-alert">{save.error.message}</p> : null}
          {board.error ? <p className="nb-alert">{board.error.message}</p> : null}

          {board.isLoading ? <p className="text-sm">{t("sec.loadingBoard")}</p> : null}
          {board.data?.hostels.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("sec.noResidents")}</p>
          ) : null}

          {board.data?.hostels.map((hostel) => {
            const records = hostel.students.map((student) => ({
              studentId: student.studentId,
              status:
                edits[keyFor(hostel.hostelId, student.studentId)] ?? student.status,
              note: student.note ?? undefined,
            }));
            return (
              <div key={hostel.hostelId} className="space-y-2 border-2 border-nb-black bg-white p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-bold">
                    {placeLabel(hostel.hostelName, hostel.hostelCode)}
                  </p>
                  <span className={hostel.marked ? "nb-tag nb-tag--green" : "nb-tag nb-tag--orange"}>
                    {hostel.marked ? t("sec.saved") : t("sec.notSaved")}
                  </span>
                </div>
                <div className="space-y-1">
                  {hostel.students.map((student) => (
                    <div key={student.studentId} className="nb-row gap-3 text-sm">
                      <div className="min-w-0">
                        <p className="truncate font-bold">{student.studentName}</p>
                        <p className="truncate text-xs text-muted-foreground">
                          {rollLabel(t, student.rollNumber)} · {student.roomNumber}/{student.bedLabel}
                          {student.autoOnOut ? ` · ${t("sec.autoOnOut")}` : ""}
                        </p>
                      </div>
                      <select
                        className="border-2 border-nb-black bg-white px-2 py-1 text-xs font-bold uppercase"
                        value={edits[keyFor(hostel.hostelId, student.studentId)] ?? student.status}
                        onChange={(event) =>
                          setEdits((current) => ({
                            ...current,
                            [keyFor(hostel.hostelId, student.studentId)]: event.target.value as
                              | "present"
                              | "absent"
                              | "on_out",
                          }))
                        }
                      >
                        <option value="present">{t("sec.present")}</option>
                        <option value="absent">{t("sec.absent")}</option>
                        <option value="on_out">{t("sec.onOut")}</option>
                      </select>
                    </div>
                  ))}
                </div>
                {canMark ? (
                  <Button
                    type="button"
                    disabled={save.isPending || records.length === 0}
                    onClick={() =>
                      save.mutate({
                        date,
                        hostelId: hostel.hostelId,
                        records,
                      })
                    }
                  >
                    {save.isPending ? t("shared.saving") : t("sec.saveAttendance")}
                  </Button>
                ) : (
                  <p className="text-xs text-muted-foreground">{t("sec.viewOnly")}</p>
                )}
              </div>
            );
          })}
        </CardContent>
      </Card>

      <Card className="nb-card--paper">
        <CardHeader>
          <CardTitle>{t("sec.monthlyReport")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="max-w-xs space-y-1">
            <Label htmlFor="reportMonth">{t("shared.month")}</Label>
            <Input
              id="reportMonth"
              type="month"
              value={month}
              onChange={(event) => setMonth(event.target.value)}
            />
          </div>
          {report.error ? <p className="nb-alert">{report.error.message}</p> : null}
          {report.data?.rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("sec.noRecords")}</p>
          ) : null}
          {report.data?.rows.map((row) => (
            <div key={row.studentId} className="nb-row flex-wrap gap-2 text-sm">
              <div>
                <p className="font-bold">{row.studentName}</p>
                <p className="text-xs text-muted-foreground">
                  {rollLabel(t, row.rollNumber)} · {row.hostelCode}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="nb-tag nb-tag--green">
                  {t("sec.presentCount", { count: row.present })}
                </span>
                <span className="nb-tag nb-tag--red">
                  {t("sec.absentCount", { count: row.absent })}
                </span>
                <span className="nb-tag nb-tag--yellow">
                  {t("sec.onOutCount", { count: row.onOut })}
                </span>
                {row.flagged ? (
                  <span className="nb-tag nb-tag--red">{t("sec.absenceFlag")}</span>
                ) : null}
              </div>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}

function OutpassTab() {
  const { t, locale } = useLocale();
  const utils = trpc.useUtils();
  const [remarks, setRemarks] = useState<Record<string, string>>({});
  const pending = trpc.security.outpass.list.useQuery({ status: "pending" }, { retry: false });
  const overdue = trpc.security.outpass.overdue.useQuery(undefined, { retry: false });
  const decide = trpc.security.outpass.decide.useMutation({
    onSuccess: () => {
      utils.security.outpass.list.invalidate();
      utils.security.outpass.overdue.invalidate();
    },
  });

  function requestRow(pass: NonNullable<typeof pending.data>[number], isOverdue = false) {
    return (
      <div key={pass.id} className="space-y-2 border-2 border-nb-black bg-white p-3 text-sm">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="font-bold">
              {pass.studentName} · {rollLabel(t, pass.rollNumber)}
            </p>
            <p className="text-xs text-muted-foreground">
              {pass.hostelCode} · {pass.destination} ·{" "}
              {t("sec.stay", { place: pass.placeOfStay })}
            </p>
            <p className="text-xs">
              {t("sec.leaveReturn", {
                leaveTime: formatDateTime(pass.leaveAt, locale),
                returnTime: formatDateTime(pass.expectedReturnAt, locale),
              })}
            </p>
            <p className="text-xs text-muted-foreground">
              {t("sec.reasonGuardian", {
                reason: pass.reason,
                name: pass.guardianName,
                phone: pass.guardianPhone,
              })}
            </p>
          </div>
          <span className={statusClass(pass.status)}>{enumLabel(t, pass.status)}</span>
        </div>
        {isOverdue ? (
          <p className="nb-alert">{t("sec.overdueHint")}</p>
        ) : (
          <>
            <Input
              value={remarks[pass.id] ?? ""}
              onChange={(event) =>
                setRemarks((current) => ({ ...current, [pass.id]: event.target.value }))
              }
              placeholder={t("sec.decisionRemark")}
            />
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                className="nb-btn--green"
                disabled={decide.isPending}
                onClick={() =>
                  decide.mutate({
                    outpassId: pass.id,
                    approve: true,
                    remark: remarks[pass.id],
                  })
                }
              >
                {t("shared.approve")}
              </Button>
              <Button
                type="button"
                className="nb-btn--red"
                disabled={decide.isPending}
                onClick={() =>
                  decide.mutate({
                    outpassId: pass.id,
                    approve: false,
                    remark: remarks[pass.id],
                  })
                }
              >
                {t("shared.reject")}
              </Button>
            </div>
          </>
        )}
      </div>
    );
  }

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>{t("sec.pendingApproval")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {decide.error ? <p className="nb-alert">{decide.error.message}</p> : null}
          {pending.data?.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("sec.noPendingOutpasses")}</p>
          ) : null}
          {pending.data?.map((pass) => requestRow(pass))}
        </CardContent>
      </Card>
      <Card className="nb-card--paper">
        <CardHeader>
          <CardTitle>{t("sec.overdueReturns")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {overdue.data?.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("sec.noOverdue")}</p>
          ) : null}
          {overdue.data?.map((pass) => requestRow(pass, true))}
        </CardContent>
      </Card>
    </div>
  );
}

function VisitorsTab() {
  const { t, locale } = useLocale();
  const inside = trpc.security.visitor.inside.useQuery(undefined, { retry: false });
  const logs = trpc.security.visitor.list.useQuery({}, { retry: false });

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>{t("sec.currentlyInside")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          {inside.error ? <p className="nb-alert">{inside.error.message}</p> : null}
          {inside.data?.length === 0 ? (
            <p className="text-muted-foreground">{t("sec.noVisitorsInside")}</p>
          ) : null}
          {inside.data?.map((visitor) => (
            <div key={visitor.id} className="nb-row flex-wrap">
              <div>
                <p className="font-bold">{visitor.name}</p>
                <p className="text-xs text-muted-foreground">
                  {visitor.zoneCode} ·{" "}
                  {t("sec.host", { name: visitor.hostName ?? t("shared.notLinked") })} ·{" "}
                  {visitor.idProofNumber}
                </p>
              </div>
              <span className="text-xs">{formatDateTime(visitor.inAt, locale)}</span>
            </div>
          ))}
        </CardContent>
      </Card>
      <Card className="nb-card--paper">
        <CardHeader>
          <CardTitle>{t("sec.visitorLog")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          {logs.data?.length === 0 ? (
            <p className="text-muted-foreground">{t("sec.noVisitorEntries")}</p>
          ) : null}
          {logs.data?.map((visitor) => (
            <div key={visitor.id} className="nb-row flex-wrap">
              <div>
                <p className="font-bold">{visitor.name}</p>
                <p className="text-xs text-muted-foreground">
                  {visitor.zoneCode} ·{" "}
                  {t("sec.inOut", {
                    inTime: formatDateTime(visitor.inAt, locale),
                    outTime: formatDateTime(visitor.outAt, locale),
                  })}
                </p>
              </div>
              <span className={visitor.outAt ? "nb-tag" : "nb-tag nb-tag--orange"}>
                {visitor.outAt ? t("sec.left") : t("sec.inside")}
              </span>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}

function StaffTab() {
  const { t, locale } = useLocale();
  const utils = trpc.useUtils();
  const list = trpc.security.staffLeave.list.useQuery({ status: "pending" }, { retry: false });
  const decide = trpc.security.staffLeave.decide.useMutation({
    onSuccess: () => utils.security.staffLeave.list.invalidate(),
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("sec.pendingStaffLeave")}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-2 text-sm">
        {decide.error ? <p className="nb-alert">{decide.error.message}</p> : null}
        {list.error ? <p className="nb-alert">{list.error.message}</p> : null}
        {list.data?.length === 0 ? (
          <p className="text-muted-foreground">{t("sec.noPendingStaffLeave")}</p>
        ) : null}
        {list.data?.map((request) => (
          <div key={request.id} className="space-y-2 border-2 border-nb-black bg-white p-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="font-bold">{request.userName}</p>
                <p className="text-xs text-muted-foreground">{request.userEmail}</p>
                <p className="text-xs">
                  {t("sec.dateRange", {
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
  );
}

function DelegationTab() {
  const { t, locale } = useLocale();
  const utils = trpc.useUtils();
  const options = trpc.security.outpass.staffOptions.useQuery(undefined, { retry: false });
  const delegations = trpc.security.outpass.delegations.useQuery(undefined, { retry: false });
  const [delegateId, setDelegateId] = useState("");
  const [startsAt, setStartsAt] = useState(() => toInputValue(new Date()));
  const [endsAt, setEndsAt] = useState(() =>
    toInputValue(new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)),
  );
  const create = trpc.security.outpass.createDelegation.useMutation({
    onSuccess: () => utils.security.outpass.delegations.invalidate(),
  });
  const remove = trpc.security.outpass.removeDelegation.useMutation({
    onSuccess: () => utils.security.outpass.delegations.invalidate(),
  });

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>{t("sec.delegateTitle")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <p className="text-muted-foreground">{t("sec.delegateBody")}</p>
          <select
            className="nb-input"
            value={delegateId}
            onChange={(event) => setDelegateId(event.target.value)}
          >
            <option value="">{t("sec.chooseStaff")}</option>
            {options.data?.map((option) => (
              <option key={option.id} value={option.id}>
                {option.name} ({option.roles.join(", ")})
              </option>
            ))}
          </select>
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="delegateStart">{t("sec.starts")}</Label>
              <Input
                id="delegateStart"
                type="datetime-local"
                value={startsAt}
                onChange={(event) => setStartsAt(event.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="delegateEnd">{t("sec.ends")}</Label>
              <Input
                id="delegateEnd"
                type="datetime-local"
                value={endsAt}
                onChange={(event) => setEndsAt(event.target.value)}
              />
            </div>
          </div>
          {create.error ? <p className="nb-alert">{create.error.message}</p> : null}
          <Button
            type="button"
            disabled={create.isPending || !delegateId}
            onClick={() =>
              create.mutate({
                delegateId,
                startsAt: new Date(startsAt),
                endsAt: new Date(endsAt),
              })
            }
          >
            {create.isPending ? t("shared.saving") : t("sec.createDelegation")}
          </Button>
        </CardContent>
      </Card>
      <Card className="nb-card--paper">
        <CardHeader>
          <CardTitle>{t("sec.myDelegations")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          {remove.error ? <p className="nb-alert">{remove.error.message}</p> : null}
          {delegations.data?.length === 0 ? (
            <p className="text-muted-foreground">{t("sec.noDelegations")}</p>
          ) : null}
          {delegations.data?.map((delegation) => (
            <div key={delegation.id} className="nb-row flex-wrap">
              <div>
                <p className="font-bold">{delegation.delegateName}</p>
                <p className="text-xs text-muted-foreground">
                  {formatDateTime(delegation.startsAt, locale)} –{" "}
                  {formatDateTime(delegation.endsAt, locale)}
                </p>
              </div>
              <Button
                type="button"
                className="nb-btn--red nb-btn--sm"
                disabled={remove.isPending}
                onClick={() => remove.mutate({ delegationId: delegation.id })}
              >
                {t("shared.remove")}
              </Button>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}

export default function SecurityPage() {
  const { t } = useLocale();
  const me = trpc.auth.me.useQuery(undefined, { retry: false });
  const [tab, setTab] = useState<Tab>("attendance");
  const roles = me.data?.assignments.map((assignment) => assignment.role) ?? [];
  const hasSecurityRole =
    roles.includes("warden") || roles.includes("rector") || roles.includes("administrator");
  const delegation = trpc.security.outpass.hasActiveDelegation.useQuery(undefined, {
    enabled: Boolean(me.data) && !hasSecurityRole,
    retry: false,
  });
  const isDelegatedOnly = !hasSecurityRole && Boolean(delegation.data?.active);
  const canView = hasSecurityRole || isDelegatedOnly;
  const canStaff = roles.includes("rector") || roles.includes("administrator");

  if (me.isLoading || (!hasSecurityRole && Boolean(me.data) && delegation.isLoading)) {
    return (
      <main className="mx-auto max-w-5xl px-6 py-12">{t("shared.checkingAccess")}</main>
    );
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
              {me.error ? t("shared.signInRequired") : t("sec.accessRequired")}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p>{t("sec.accessBody")}</p>
            <Link className="nb-btn nb-btn--primary" href={me.error ? "/login" : "/dashboard"}>
              {me.error ? t("shared.goToSignIn") : t("shared.backToDashboard")}
            </Link>
          </CardContent>
        </Card>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-6xl space-y-6 px-6 py-12">
      <header className="space-y-2">
        <p className="nb-tag nb-tag--yellow">{t("sec.tag")}</p>
        <h1 className="text-3xl font-bold tracking-tight">{t("sec.title")}</h1>
        <p className="text-sm font-medium text-muted-foreground">{t("sec.subtitle")}</p>
        <div className="flex flex-wrap gap-3 text-sm">
          <Link className="nb-link" href="/dashboard">
            {t("shared.backToDashboard")}
          </Link>
          <Link className="nb-link" href="/gate">
            {t("sec.gateRegister")}
          </Link>
          <Link className="nb-link" href="/staff">
            {t("sec.myStaffLeave")}
          </Link>
        </div>
      </header>

      {canStaff ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("sec.exportsTitle")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p className="text-muted-foreground">{t("sec.exportsBody")}</p>
            <ExportLinks
              links={[
                { type: "general", dataset: "occupancy", label: t("sec.occupancyCsv") },
                { type: "general", dataset: "attendance", label: t("sec.attendanceCsv") },
                { type: "general", dataset: "movements", label: t("sec.movementsCsv") },
              ]}
            />
          </CardContent>
        </Card>
      ) : null}

      <nav className="flex flex-wrap gap-2">
        {TABS.filter(([value]) => {
          if (isDelegatedOnly) return value === "outpass";
          return value !== "staff" || canStaff;
        }).map(([value, label]) => (
          <button
            key={value}
            type="button"
            className={tab === value ? "nb-btn nb-btn--yellow nb-btn--sm" : "nb-btn nb-btn--secondary nb-btn--sm"}
            onClick={() => setTab(value)}
          >
            {t(label)}
          </button>
        ))}
      </nav>

      {isDelegatedOnly ? <OutpassTab /> : null}
      {!isDelegatedOnly && tab === "attendance" ? <AttendanceTab canMark={roles.includes("warden")} /> : null}
      {!isDelegatedOnly && tab === "outpass" ? <OutpassTab /> : null}
      {!isDelegatedOnly && tab === "visitors" ? <VisitorsTab /> : null}
      {!isDelegatedOnly && tab === "staff" && canStaff ? <StaffTab /> : null}
      {!isDelegatedOnly && tab === "delegation" ? <DelegationTab /> : null}
    </main>
  );
}
