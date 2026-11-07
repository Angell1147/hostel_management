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

function todayClient() {
  return new Date().toLocaleDateString("en-CA");
}

function statusClass(status: string) {
  if (status === "approved") return "nb-tag nb-tag--green";
  if (status === "rejected") return "nb-tag nb-tag--red";
  return "nb-tag nb-tag--yellow";
}

export default function StaffLeavePage() {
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
        request.level === 1
          ? "Leave submitted to the Rector."
          : "Leave submitted directly to the Administrator.",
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
    return <main className="mx-auto max-w-5xl px-6 py-12">Checking access...</main>;
  }

  if (me.error || !isStaff) {
    return (
      <main className="mx-auto max-w-3xl space-y-6 px-6 py-12">
        <Card>
          <CardHeader>
            <CardTitle>{me.error ? "Sign in required" : "Staff access required"}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p>Staff leave is available to Watchmen, Mess Managers and other hostel staff.</p>
            <Link className="nb-btn nb-btn--primary" href={me.error ? "/login" : "/dashboard"}>
              {me.error ? "Go to sign in" : "Back to dashboard"}
            </Link>
          </CardContent>
        </Card>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-5xl space-y-6 px-6 py-12">
      <header className="space-y-2">
        <p className="nb-tag nb-tag--yellow">M4 - Security</p>
        <h1 className="text-3xl font-bold tracking-tight">Staff leave</h1>
        <p className="text-sm font-medium text-muted-foreground">
          Watchman and Mess Manager requests go to the Rector. Rector requests go to the
          Administrator.
        </p>
        <div className="flex flex-wrap gap-3 text-sm">
          <Link className="nb-link" href="/dashboard">
            Back to dashboard
          </Link>
          {canApprove ? (
            <Link className="nb-link" href="/security">
              Security desk
            </Link>
          ) : null}
          {roles.includes("watchman") || isAdmin ? (
            <Link className="nb-link" href="/gate">
              Gate desk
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
            <CardTitle>Request leave</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="leaveFrom">From</Label>
                <Input
                  id="leaveFrom"
                  type="date"
                  value={fromDate}
                  onChange={(event) => setFromDate(event.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="leaveTo">To</Label>
                <Input
                  id="leaveTo"
                  type="date"
                  value={toDate}
                  onChange={(event) => setToDate(event.target.value)}
                />
              </div>
              <div className="space-y-1 sm:col-span-2">
                <Label htmlFor="leaveReason">Reason</Label>
                <textarea
                  id="leaveReason"
                  className="nb-input min-h-24"
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  placeholder="Optional"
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
              {create.isPending ? "Submitting..." : "Submit leave request"}
            </Button>
          </CardContent>
        </Card>
      ) : (
        <p className="nb-alert">
          Administrator leave is outside the staff leave flow. Other staff requests appear below.
        </p>
      )}

      <Card className="nb-card--paper">
        <CardHeader>
          <CardTitle>My leave</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          {mine.error ? <p className="nb-alert">{mine.error.message}</p> : null}
          {mine.data?.length === 0 ? (
            <p className="text-muted-foreground">No leave requests.</p>
          ) : null}
          {mine.data?.map((request) => (
            <div key={request.id} className="nb-row flex-wrap">
              <div>
                <p className="font-bold">
                  {request.fromDate} to {request.toDate}
                </p>
                <p className="text-xs text-muted-foreground">
                  Level {request.level} · {request.reason ?? "No reason"}
                </p>
              </div>
              <span className={statusClass(request.status)}>{request.status}</span>
            </div>
          ))}
        </CardContent>
      </Card>

      {canApprove ? (
        <Card>
          <CardHeader>
            <CardTitle>Pending approvals</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {decide.error ? <p className="nb-alert">{decide.error.message}</p> : null}
            {approvals.error ? <p className="nb-alert">{approvals.error.message}</p> : null}
            {approvals.data?.length === 0 ? (
              <p className="text-muted-foreground">No pending requests at your level.</p>
            ) : null}
            {approvals.data?.map((request) => (
              <div key={request.id} className="space-y-2 border-2 border-nb-black bg-white p-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="font-bold">{request.userName}</p>
                    <p className="text-xs text-muted-foreground">{request.userEmail}</p>
                    <p className="text-xs">
                      {request.fromDate} to {request.toDate} · level {request.level}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {request.reason ?? "No reason"}
                    </p>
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
      ) : null}
    </main>
  );
}
