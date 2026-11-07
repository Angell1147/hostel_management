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
import { QrImage } from "@/components/qr-image";
import { trpc } from "@/lib/trpc";

const STATUS_CLASS: Record<string, string> = {
  pending: "nb-tag nb-tag--yellow",
  approved: "nb-tag nb-tag--green",
  rejected: "nb-tag nb-tag--red",
  out: "nb-tag nb-tag--orange",
  returned: "nb-tag nb-tag--green",
  overdue: "nb-tag nb-tag--red",
  cancelled: "nb-tag",
};

function statusClass(status: string) {
  return STATUS_CLASS[status] ?? "nb-tag";
}

function formatDateTime(value: string | Date | null) {
  if (!value) return "-";
  return new Date(value).toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function toInputValue(date: Date) {
  const offset = date.getTimezoneOffset();
  return new Date(date.getTime() - offset * 60_000).toISOString().slice(0, 16);
}

function defaultLeaveAt() {
  return toInputValue(new Date(Date.now() + 60 * 60 * 1000));
}

function defaultReturnAt() {
  return toInputValue(new Date(Date.now() + 24 * 60 * 60 * 1000));
}

export default function OutpassPage() {
  const utils = trpc.useUtils();
  const me = trpc.auth.me.useQuery(undefined, { retry: false });
  const mine = trpc.security.outpass.mine.useQuery(undefined, { retry: false });

  const [destination, setDestination] = useState("");
  const [placeOfStay, setPlaceOfStay] = useState("");
  const [reason, setReason] = useState("");
  const [guardianName, setGuardianName] = useState("");
  const [guardianPhone, setGuardianPhone] = useState("");
  const [leaveAt, setLeaveAt] = useState(defaultLeaveAt);
  const [expectedReturnAt, setExpectedReturnAt] = useState(defaultReturnAt);
  const [message, setMessage] = useState<string | null>(null);

  const create = trpc.security.outpass.create.useMutation({
    onSuccess: () => {
      setMessage("Outpass request submitted. A Warden or Rector must approve it before the gate scan.");
      setDestination("");
      setPlaceOfStay("");
      setReason("");
      utils.security.outpass.mine.invalidate();
    },
  });

  if (mine.isLoading || me.isLoading) {
    return <main className="mx-auto max-w-5xl px-6 py-12">Loading outpass account...</main>;
  }

  if (mine.error) {
    const unauthorized = mine.error.data?.code === "UNAUTHORIZED";
    return (
      <main className="mx-auto max-w-3xl space-y-6 px-6 py-12">
        <Card>
          <CardHeader>
            <CardTitle>{unauthorized ? "Sign in required" : "Could not load outpasses"}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <p>
              {unauthorized
                ? "Sign in with a student account to request an outpass."
                : mine.error.message}
            </p>
            <Link className="nb-btn nb-btn--primary" href={unauthorized ? "/login" : "/dashboard"}>
              {unauthorized ? "Go to sign in" : "Back to dashboard"}
            </Link>
          </CardContent>
        </Card>
      </main>
    );
  }

  const data = mine.data;
  if (!data) return null;

  const roles = me.data?.assignments.map((assignment) => assignment.role) ?? [];
  const isStaffOnly = roles.some((role) => role !== "student") && !roles.includes("student");

  return (
    <main className="mx-auto max-w-6xl space-y-6 px-6 py-12">
      <header className="space-y-2">
        <p className="nb-tag nb-tag--yellow">M4 - Security</p>
        <h1 className="text-3xl font-bold tracking-tight">Outpass & gate pass</h1>
        <p className="text-sm font-medium text-muted-foreground">
          Request a leave pass, show the signed QR at the gate, and return with the same code.
        </p>
        <div className="flex flex-wrap gap-3 text-sm">
          <Link className="nb-link" href="/dashboard">
            Back to dashboard
          </Link>
          {roles.includes("warden") || roles.includes("rector") || roles.includes("administrator") ? (
            <Link className="nb-link" href="/security">
              Security desk
            </Link>
          ) : null}
        </div>
      </header>

      {message ? (
        <p className="nb-alert nb-alert--success" role="status">
          {message}
        </p>
      ) : null}
      {create.error ? (
        <p className="nb-alert" role="alert">
          {create.error.message}
        </p>
      ) : null}

      <section className="grid gap-4 md:grid-cols-3">
        <Card className="nb-card--paper">
          <CardHeader>
            <CardTitle>Curfew</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 text-sm">
            <p className="text-2xl font-bold">{data.curfew.curfewTime}</p>
            <p className="font-medium">
              {data.curfew.isWeekend ? "Weekend" : "Weekday"} ({data.curfew.day})
            </p>
            <p className={data.curfew.afterCurfew ? "nb-tag nb-tag--red" : "nb-tag nb-tag--green"}>
              {data.curfew.afterCurfew ? "after curfew" : "inside curfew"}
            </p>
          </CardContent>
        </Card>
        <Card className="nb-card--paper">
          <CardHeader>
            <CardTitle>Last gate return</CardTitle>
          </CardHeader>
          <CardContent className="text-sm">
            <p className="font-bold">{formatDateTime(data.lastReturnAt)}</p>
            <p className="text-muted-foreground">The latest RETURN scan on record.</p>
          </CardContent>
        </Card>
        <Card className="nb-card--paper">
          <CardHeader>
            <CardTitle>Hostel</CardTitle>
          </CardHeader>
          <CardContent className="text-sm">
            <p className="font-bold">
              {data.hostel ? `${data.hostel.hostelCode} - ${data.hostel.hostelName}` : "No active allocation"}
            </p>
            <p className="text-muted-foreground">
              {data.active ? `Active pass: ${data.active.status}` : "No active outpass"}
            </p>
          </CardContent>
        </Card>
      </section>

      {isStaffOnly ? (
        <p className="nb-alert">Staff accounts do not request student outpasses.</p>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>New outpass request</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="destination">Destination</Label>
                <Input
                  id="destination"
                  value={destination}
                  onChange={(event) => setDestination(event.target.value)}
                  placeholder="City / area"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="placeOfStay">Place of stay</Label>
                <Input
                  id="placeOfStay"
                  value={placeOfStay}
                  onChange={(event) => setPlaceOfStay(event.target.value)}
                  placeholder="Address or hotel"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="guardianName">Guardian name</Label>
                <Input
                  id="guardianName"
                  value={guardianName}
                  onChange={(event) => setGuardianName(event.target.value)}
                  placeholder={data.guardian?.name ?? "Guardian name"}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="guardianPhone">Guardian phone</Label>
                <Input
                  id="guardianPhone"
                  value={guardianPhone}
                  onChange={(event) => setGuardianPhone(event.target.value)}
                  placeholder={data.guardian?.phone1 ?? "10-digit phone"}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="leaveAt">Leaving at</Label>
                <Input
                  id="leaveAt"
                  type="datetime-local"
                  value={leaveAt}
                  onChange={(event) => setLeaveAt(event.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="expectedReturnAt">Expected return</Label>
                <Input
                  id="expectedReturnAt"
                  type="datetime-local"
                  value={expectedReturnAt}
                  onChange={(event) => setExpectedReturnAt(event.target.value)}
                />
              </div>
              <div className="space-y-1 sm:col-span-2">
                <Label htmlFor="reason">Reason</Label>
                <textarea
                  id="reason"
                  className="nb-input min-h-24"
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  placeholder="Why are you leaving the hostel?"
                />
              </div>
            </div>
            <Button
              type="button"
              disabled={create.isPending}
              onClick={() =>
                create.mutate({
                  destination,
                  placeOfStay,
                  reason,
                  guardianName,
                  guardianPhone,
                  leaveAt: new Date(leaveAt),
                  expectedReturnAt: new Date(expectedReturnAt),
                })
              }
            >
              {create.isPending ? "Submitting..." : "Request outpass"}
            </Button>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>My outpasses</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {data.passes.length === 0 ? (
            <p className="text-sm text-muted-foreground">No outpasses yet.</p>
          ) : (
            data.passes.map((pass) => (
              <div key={pass.id} className="border-2 border-nb-black bg-white p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={statusClass(pass.status)}>{pass.status}</span>
                      <span className="text-sm font-bold">{pass.destination}</span>
                    </div>
                    <p className="text-sm">{pass.reason}</p>
                    <p className="text-xs font-medium text-muted-foreground">
                      Leave {formatDateTime(pass.leaveAt)} · Return {formatDateTime(pass.expectedReturnAt)}
                    </p>
                    <p className="text-xs font-medium text-muted-foreground">
                      Stay: {pass.placeOfStay} · Guardian: {pass.guardianName} ({pass.guardianPhone})
                    </p>
                    {pass.decisionRemark ? (
                      <p className="text-xs font-bold">Remark: {pass.decisionRemark}</p>
                    ) : null}
                  </div>
                  {pass.qrToken ? (
                    <div className="flex flex-col items-center gap-2">
                      <QrImage value={pass.qrToken} size={170} label="Outpass QR" />
                      <p className="max-w-44 break-all text-center text-[10px] text-muted-foreground">
                        {pass.qrToken}
                      </p>
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground">QR appears after approval.</p>
                  )}
                </div>
                {pass.gates.length > 0 ? (
                  <ul className="mt-3 space-y-1 border-t-2 border-nb-black pt-2 text-xs">
                    {pass.gates.map((gate) => (
                      <li key={gate.id} className="flex justify-between gap-2">
                        <span className="font-bold uppercase">{gate.direction}</span>
                        <span className="text-muted-foreground">{formatDateTime(gate.scannedAt)}</span>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </main>
  );
}
