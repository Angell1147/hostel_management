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
import { ExportLinks } from "@/components/export-links";

const TABS = [
  ["attendance", "Attendance"],
  ["outpass", "Outpasses"],
  ["visitors", "Visitors"],
  ["staff", "Staff leave"],
  ["delegation", "Delegation"],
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

function formatDateTime(value: string | Date | null) {
  if (!value) return "-";
  return new Date(value).toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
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
          <CardTitle>Nightly attendance board</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="attendanceDate">Night date</Label>
              <Input
                id="attendanceDate"
                type="date"
                value={date}
                onChange={(event) => setDate(event.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="attendanceHostel">Hostel</Label>
              <select
                id="attendanceHostel"
                className="nb-input"
                value={hostelId}
                onChange={(event) => setHostelId(event.target.value)}
              >
                <option value="">All my hostels</option>
                {board.data?.hostels.map((hostel) => (
                  <option key={hostel.hostelId} value={hostel.hostelId}>
                    {hostel.hostelCode} - {hostel.hostelName}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            Approved outpasses are pre-marked ON OUT. Save each hostel separately.
          </p>
          {save.error ? <p className="nb-alert">{save.error.message}</p> : null}
          {board.error ? <p className="nb-alert">{board.error.message}</p> : null}

          {board.isLoading ? <p className="text-sm">Loading board...</p> : null}
          {board.data?.hostels.length === 0 ? (
            <p className="text-sm text-muted-foreground">No active residents found.</p>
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
                    {hostel.hostelCode} - {hostel.hostelName}
                  </p>
                  <span className={hostel.marked ? "nb-tag nb-tag--green" : "nb-tag nb-tag--orange"}>
                    {hostel.marked ? "saved" : "not saved"}
                  </span>
                </div>
                <div className="space-y-1">
                  {hostel.students.map((student) => (
                    <div key={student.studentId} className="nb-row gap-3 text-sm">
                      <div className="min-w-0">
                        <p className="truncate font-bold">{student.studentName}</p>
                        <p className="truncate text-xs text-muted-foreground">
                          {student.rollNumber} · {student.roomNumber}/{student.bedLabel}
                          {student.autoOnOut ? " · auto on-out" : ""}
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
                        <option value="present">present</option>
                        <option value="absent">absent</option>
                        <option value="on_out">on out</option>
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
                    {save.isPending ? "Saving..." : "Save attendance"}
                  </Button>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    View only. Nightly attendance is marked by the Warden.
                  </p>
                )}
              </div>
            );
          })}
        </CardContent>
      </Card>

      <Card className="nb-card--paper">
        <CardHeader>
          <CardTitle>Monthly attendance report</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="max-w-xs space-y-1">
            <Label htmlFor="reportMonth">Month</Label>
            <Input
              id="reportMonth"
              type="month"
              value={month}
              onChange={(event) => setMonth(event.target.value)}
            />
          </div>
          {report.error ? <p className="nb-alert">{report.error.message}</p> : null}
          {report.data?.rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">No attendance records for this month.</p>
          ) : null}
          {report.data?.rows.map((row) => (
            <div key={row.studentId} className="nb-row flex-wrap gap-2 text-sm">
              <div>
                <p className="font-bold">{row.studentName}</p>
                <p className="text-xs text-muted-foreground">
                  {row.rollNumber} · {row.hostelCode}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="nb-tag nb-tag--green">{row.present} present</span>
                <span className="nb-tag nb-tag--red">{row.absent} absent</span>
                <span className="nb-tag nb-tag--yellow">{row.onOut} on out</span>
                {row.flagged ? (
                  <span className="nb-tag nb-tag--red">3+ absence flag</span>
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
              {pass.studentName} · {pass.rollNumber}
            </p>
            <p className="text-xs text-muted-foreground">
              {pass.hostelCode} · {pass.destination} · stay: {pass.placeOfStay}
            </p>
            <p className="text-xs">
              Leave {formatDateTime(pass.leaveAt)} · return {formatDateTime(pass.expectedReturnAt)}
            </p>
            <p className="text-xs text-muted-foreground">
              {pass.reason} · guardian {pass.guardianName} ({pass.guardianPhone})
            </p>
          </div>
          <span className={statusClass(pass.status)}>{pass.status}</span>
        </div>
        {isOverdue ? (
          <p className="nb-alert">Expected return has passed. Contact the student.</p>
        ) : (
          <>
            <Input
              value={remarks[pass.id] ?? ""}
              onChange={(event) =>
                setRemarks((current) => ({ ...current, [pass.id]: event.target.value }))
              }
              placeholder="Decision remark (optional)"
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
                Approve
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
                Reject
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
          <CardTitle>Pending approval</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {decide.error ? <p className="nb-alert">{decide.error.message}</p> : null}
          {pending.data?.length === 0 ? (
            <p className="text-sm text-muted-foreground">No pending outpasses.</p>
          ) : null}
          {pending.data?.map((pass) => requestRow(pass))}
        </CardContent>
      </Card>
      <Card className="nb-card--paper">
        <CardHeader>
          <CardTitle>Overdue returns</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {overdue.data?.length === 0 ? (
            <p className="text-sm text-muted-foreground">No overdue outpasses.</p>
          ) : null}
          {overdue.data?.map((pass) => requestRow(pass, true))}
        </CardContent>
      </Card>
    </div>
  );
}

function VisitorsTab() {
  const inside = trpc.security.visitor.inside.useQuery(undefined, { retry: false });
  const logs = trpc.security.visitor.list.useQuery({}, { retry: false });

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>Currently inside</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          {inside.error ? <p className="nb-alert">{inside.error.message}</p> : null}
          {inside.data?.length === 0 ? (
            <p className="text-muted-foreground">No visitors inside.</p>
          ) : null}
          {inside.data?.map((visitor) => (
            <div key={visitor.id} className="nb-row flex-wrap">
              <div>
                <p className="font-bold">{visitor.name}</p>
                <p className="text-xs text-muted-foreground">
                  {visitor.zoneCode} · host {visitor.hostName ?? "not linked"} ·{" "}
                  {visitor.idProofNumber}
                </p>
              </div>
              <span className="text-xs">{formatDateTime(visitor.inAt)}</span>
            </div>
          ))}
        </CardContent>
      </Card>
      <Card className="nb-card--paper">
        <CardHeader>
          <CardTitle>Visitor log</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          {logs.data?.length === 0 ? (
            <p className="text-muted-foreground">No visitor entries.</p>
          ) : null}
          {logs.data?.map((visitor) => (
            <div key={visitor.id} className="nb-row flex-wrap">
              <div>
                <p className="font-bold">{visitor.name}</p>
                <p className="text-xs text-muted-foreground">
                  {visitor.zoneCode} · in {formatDateTime(visitor.inAt)} · out{" "}
                  {formatDateTime(visitor.outAt)}
                </p>
              </div>
              <span className={visitor.outAt ? "nb-tag" : "nb-tag nb-tag--orange"}>
                {visitor.outAt ? "left" : "inside"}
              </span>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}

function StaffTab() {
  const utils = trpc.useUtils();
  const list = trpc.security.staffLeave.list.useQuery({ status: "pending" }, { retry: false });
  const decide = trpc.security.staffLeave.decide.useMutation({
    onSuccess: () => utils.security.staffLeave.list.invalidate(),
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>Pending staff leave</CardTitle>
      </CardHeader>
      <CardContent className="space-y-2 text-sm">
        {decide.error ? <p className="nb-alert">{decide.error.message}</p> : null}
        {list.error ? <p className="nb-alert">{list.error.message}</p> : null}
        {list.data?.length === 0 ? (
          <p className="text-muted-foreground">No pending staff leave.</p>
        ) : null}
        {list.data?.map((request) => (
          <div key={request.id} className="space-y-2 border-2 border-nb-black bg-white p-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="font-bold">{request.userName}</p>
                <p className="text-xs text-muted-foreground">{request.userEmail}</p>
                <p className="text-xs">
                  {request.fromDate} to {request.toDate} · level {request.level}
                </p>
                <p className="text-xs text-muted-foreground">{request.reason ?? "No reason"}</p>
              </div>
              <span className={statusClass(request.status)}>{request.status}</span>
            </div>
            <div className="flex gap-2">
              <Button
                type="button"
                className="nb-btn--green"
                disabled={decide.isPending}
                onClick={() => decide.mutate({ requestId: request.id, approve: true })}
              >
                Approve
              </Button>
              <Button
                type="button"
                className="nb-btn--red"
                disabled={decide.isPending}
                onClick={() => decide.mutate({ requestId: request.id, approve: false })}
              >
                Reject
              </Button>
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

function DelegationTab() {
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
          <CardTitle>Delegate outpass approval</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <p className="text-muted-foreground">
            Any staff member can be delegated for a limited period.
          </p>
          <select
            className="nb-input"
            value={delegateId}
            onChange={(event) => setDelegateId(event.target.value)}
          >
            <option value="">Choose staff member</option>
            {options.data?.map((option) => (
              <option key={option.id} value={option.id}>
                {option.name} ({option.roles.join(", ")})
              </option>
            ))}
          </select>
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="delegateStart">Starts</Label>
              <Input
                id="delegateStart"
                type="datetime-local"
                value={startsAt}
                onChange={(event) => setStartsAt(event.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="delegateEnd">Ends</Label>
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
            {create.isPending ? "Saving..." : "Create delegation"}
          </Button>
        </CardContent>
      </Card>
      <Card className="nb-card--paper">
        <CardHeader>
          <CardTitle>My delegations</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          {remove.error ? <p className="nb-alert">{remove.error.message}</p> : null}
          {delegations.data?.length === 0 ? (
            <p className="text-muted-foreground">No delegations.</p>
          ) : null}
          {delegations.data?.map((delegation) => (
            <div key={delegation.id} className="nb-row flex-wrap">
              <div>
                <p className="font-bold">{delegation.delegateName}</p>
                <p className="text-xs text-muted-foreground">
                  {formatDateTime(delegation.startsAt)} to {formatDateTime(delegation.endsAt)}
                </p>
              </div>
              <Button
                type="button"
                className="nb-btn--red nb-btn--sm"
                disabled={remove.isPending}
                onClick={() => remove.mutate({ delegationId: delegation.id })}
              >
                Remove
              </Button>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}

export default function SecurityPage() {
  const me = trpc.auth.me.useQuery(undefined, { retry: false });
  const [tab, setTab] = useState<Tab>("attendance");
  const roles = me.data?.assignments.map((assignment) => assignment.role) ?? [];
  const canView =
    roles.includes("warden") || roles.includes("rector") || roles.includes("administrator");
  const canStaff = roles.includes("rector") || roles.includes("administrator");

  if (me.isLoading) {
    return <main className="mx-auto max-w-5xl px-6 py-12">Checking access...</main>;
  }

  if (me.error || !canView) {
    return (
      <main className="mx-auto max-w-3xl space-y-6 px-6 py-12">
        <Card>
          <CardHeader>
            <CardTitle>{me.error ? "Sign in required" : "Security desk access required"}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p>This desk is limited to Wardens, Rectors and Administrators.</p>
            <Link className="nb-btn nb-btn--primary" href={me.error ? "/login" : "/dashboard"}>
              {me.error ? "Go to sign in" : "Back to dashboard"}
            </Link>
          </CardContent>
        </Card>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-6xl space-y-6 px-6 py-12">
      <header className="space-y-2">
        <p className="nb-tag nb-tag--yellow">M4 - Security</p>
        <h1 className="text-3xl font-bold tracking-tight">Security desk</h1>
        <p className="text-sm font-medium text-muted-foreground">
          Nightly attendance, outpass approvals, visitor records, staff leave and delegation.
        </p>
        <div className="flex flex-wrap gap-3 text-sm">
          <Link className="nb-link" href="/dashboard">
            Back to dashboard
          </Link>
          <Link className="nb-link" href="/gate">
            Gate register
          </Link>
          <Link className="nb-link" href="/staff">
            My staff leave
          </Link>
        </div>
      </header>

      {canStaff ? (
        <Card>
          <CardHeader>
            <CardTitle>CSV exports</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p className="text-muted-foreground">
              Download the general reports for your hostels.
            </p>
            <ExportLinks
              links={[
                { type: "general", dataset: "occupancy", label: "Occupancy CSV" },
                { type: "general", dataset: "attendance", label: "Attendance CSV" },
                { type: "general", dataset: "movements", label: "In/out history CSV" },
              ]}
            />
          </CardContent>
        </Card>
      ) : null}

      <nav className="flex flex-wrap gap-2">
        {TABS.filter(([value]) => value !== "staff" || canStaff).map(([value, label]) => (
          <button
            key={value}
            type="button"
            className={tab === value ? "nb-btn nb-btn--yellow nb-btn--sm" : "nb-btn nb-btn--secondary nb-btn--sm"}
            onClick={() => setTab(value)}
          >
            {label}
          </button>
        ))}
      </nav>

      {tab === "attendance" ? <AttendanceTab canMark={roles.includes("warden")} /> : null}
      {tab === "outpass" ? <OutpassTab /> : null}
      {tab === "visitors" ? <VisitorsTab /> : null}
      {tab === "staff" && canStaff ? <StaffTab /> : null}
      {tab === "delegation" ? <DelegationTab /> : null}
    </main>
  );
}
