"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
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
import { hasStaffRole, hasStudentRole } from "@/lib/roles";

const DAYS = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];

function MessQr({ token }: { token: string }) {
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    import("qrcode")
      .then((module) =>
        module.toDataURL(token, {
          margin: 1,
          width: 240,
          color: { dark: "#000000", light: "#FFFBEB" },
        }),
      )
      .then((url) => {
        if (active) setSrc(url);
      })
      .catch(() => setSrc(null));
    return () => {
      active = false;
    };
  }, [token]);

  if (!src) {
    return (
      <div className="grid h-60 w-60 place-items-center border-4 border-nb-black bg-nb-paper text-sm">
        Generating QR...
      </div>
    );
  }

  return (
    <img
      src={src}
      alt="Mess card QR"
      className="h-60 w-60 border-4 border-nb-black"
    />
  );
}

function todayClient() {
  return new Date().toLocaleDateString("en-CA");
}

export default function MessPage() {
  const mine = trpc.mess.mine.useQuery(undefined, { retry: false });
  const me = trpc.auth.me.useQuery(undefined, { retry: false });
  const menu = trpc.mess.menuCurrent.useQuery(undefined, { retry: false });
  const bills = trpc.mess.billsMine.useQuery(undefined, { retry: false });
  const utils = trpc.useUtils();

  const [leaveFrom, setLeaveFrom] = useState(todayClient());
  const [leaveTo, setLeaveTo] = useState(todayClient());
  const [leaveReason, setLeaveReason] = useState("");
  const [selectedMess, setSelectedMess] = useState("");
  const [message, setMessage] = useState<string | null>(null);

  const subscribe = trpc.mess.subscribe.useMutation({
    onSuccess: () => {
      setMessage("Mess subscription saved.");
      utils.mess.mine.invalidate();
    },
  });

  const createLeave = trpc.mess.leaveCreate.useMutation({
    onSuccess: (data) => {
      setMessage(data.note);
      setLeaveReason("");
      utils.mess.mine.invalidate();
      utils.mess.leaveMine.invalidate();
    },
  });

  const cancelLeave = trpc.mess.leaveCancel.useMutation({
    onSuccess: () => {
      utils.mess.mine.invalidate();
      utils.mess.leaveMine.invalidate();
    },
  });

  if (mine.isLoading || me.isLoading) {
    return (
      <main className="mx-auto max-w-5xl px-6 py-12">
        Loading mess account...
      </main>
    );
  }

  if (mine.error) {
    const unauthorized = mine.error.data?.code === "UNAUTHORIZED";
    const roles =
      me.data?.assignments.map((assignment) => assignment.role) ?? [];
    const isStaff = hasStaffRole(roles) && !hasStudentRole(roles);

    if (
      !unauthorized &&
      isStaff &&
      mine.error.data?.code === "PRECONDITION_FAILED"
    ) {
      return (
        <main className="mx-auto max-w-3xl space-y-6 px-6 py-12">
          <Card>
            <CardHeader>
              <CardTitle>Staff account</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <p>The mess card and subscriptions are for student accounts.</p>
              <div className="flex flex-wrap gap-2">
                <Link className="nb-btn nb-btn--primary" href="/dashboard">
                  Dashboard
                </Link>
                {roles.includes("mess_staff") ||
                roles.includes("mess_manager") ||
                roles.includes("administrator") ? (
                  <Link className="nb-btn nb-btn--secondary" href="/mess/scan">
                    Mess scanner
                  </Link>
                ) : null}
                {roles.includes("mess_manager") ||
                roles.includes("administrator") ? (
                  <Link
                    className="nb-btn nb-btn--secondary"
                    href="/mess/manage"
                  >
                    Mess manager
                  </Link>
                ) : null}
              </div>
            </CardContent>
          </Card>
        </main>
      );
    }

    return (
      <main className="mx-auto max-w-3xl space-y-6 px-6 py-12">
        <Card>
          <CardHeader>
            <CardTitle>
              {unauthorized
                ? "Sign in required"
                : "Could not load mess details"}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <p>
              {unauthorized
                ? "Sign in with your student account to see your mess card."
                : mine.error.message}
            </p>
            <Link
              className="nb-btn nb-btn--primary"
              href={unauthorized ? "/login" : "/dashboard"}
            >
              {unauthorized ? "Go to sign in" : "Back to dashboard"}
            </Link>
          </CardContent>
        </Card>
      </main>
    );
  }

  const data = mine.data;
  if (!data) return null;

  const currentMenu = menu.data;
  const error =
    subscribe.error ??
    createLeave.error ??
    cancelLeave.error ??
    menu.error ??
    bills.error;

  return (
    <main className="mx-auto max-w-5xl space-y-6 px-6 py-12">
      <header className="space-y-2">
        <p className="nb-tag nb-tag--yellow">M2 - Mess</p>
        <h1 className="text-3xl font-bold tracking-tight">Mess card</h1>
        <p className="text-sm font-medium text-muted-foreground">
          Show this QR at the mess counter. Your meal is recorded only when
          staff scans it.
        </p>
        <Link className="nb-link text-sm" href="/dashboard">
          Back to dashboard
        </Link>
      </header>

      {message ? (
        <p className="nb-alert nb-alert--success" role="status">
          {message}
        </p>
      ) : null}
      {error ? (
        <p className="nb-alert" role="alert">
          {error.message}
        </p>
      ) : null}

      <section className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Phone mess card</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col items-center gap-3 text-sm">
            <MessQr token={data.cardToken} />
            <p className="text-center text-lg font-bold">{data.profile.name}</p>
            <p className="text-muted-foreground">
              {data.profile.rollNumber}
              {data.profile.phone ? ` · ${data.profile.phone}` : ""}
            </p>
            <p className="text-center text-xs text-muted-foreground">
              QR contains only a signed student code. No room number is shown.
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Subscription</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="nb-row">
              <span>Month</span>
              <span className="font-bold">{data.month}</span>
            </div>
            <div className="nb-row">
              <span>Assigned mess</span>
              <span className="font-bold">
                {data.assignedMess?.name ?? "Mess-only / choose"}
              </span>
            </div>
            <div className="nb-row">
              <span>Subscription</span>
              <span
                className={
                  data.subscription
                    ? "nb-tag nb-tag--green"
                    : "nb-tag nb-tag--orange"
                }
              >
                {data.subscription
                  ? data.subscription.mess.name
                  : "not subscribed"}
              </span>
            </div>
            <div className="nb-row">
              <span>Rate</span>
              <span className="font-bold">
                {data.mess ? `₹${data.mess.dailyRate}/day` : "-"}
              </span>
            </div>
            <div className="nb-row">
              <span>Window</span>
              <span
                className={
                  data.mess?.subscriptionOpen
                    ? "nb-tag nb-tag--green"
                    : "nb-tag"
                }
              >
                {data.mess?.subscriptionOpen ? "open" : "closed"}
              </span>
            </div>

            {!data.subscription ? (
              <div className="space-y-2 border-t-2 border-nb-black pt-3">
                {!data.assignedMess && data.availableMesses.length > 0 ? (
                  <div className="space-y-1">
                    <Label htmlFor="mess-choice">Choose a mess</Label>
                    <select
                      id="mess-choice"
                      className="nb-input"
                      value={selectedMess}
                      onChange={(event) => setSelectedMess(event.target.value)}
                    >
                      <option value="">Select mess</option>
                      {data.availableMesses.map((mess) => (
                        <option key={mess.id} value={mess.id}>
                          {mess.name}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : null}
                <Button
                  type="button"
                  disabled={
                    subscribe.isPending || (!data.assignedMess && !selectedMess)
                  }
                  onClick={() =>
                    subscribe.mutate({
                      messId: data.assignedMess ? undefined : selectedMess,
                      month: data.month,
                    })
                  }
                >
                  {subscribe.isPending
                    ? "Saving..."
                    : "Subscribe for this month"}
                </Button>
                {!data.mess?.subscriptionOpen ? (
                  <p className="text-xs text-muted-foreground">
                    The Mess Manager must open the monthly subscription window
                    first.
                  </p>
                ) : null}
              </div>
            ) : null}
          </CardContent>
        </Card>
      </section>

      <section className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Next meal</CardTitle>
          </CardHeader>
          <CardContent className="text-sm">
            {data.nextMeal ? (
              <div className="space-y-2">
                <p className="text-2xl font-bold capitalize">
                  {data.nextMeal.meal}
                </p>
                <p>
                  {data.nextMeal.startTime} - {data.nextMeal.endTime}
                </p>
                <p>
                  {data.nextMeal.windowOpen
                    ? "Window is open now."
                    : `Starts in ${Math.floor(data.nextMeal.startsInMinutes / 60)}h ${data.nextMeal.startsInMinutes % 60}m.`}
                </p>
              </div>
            ) : (
              <p className="text-muted-foreground">
                Subscribe to a mess to see meal windows.
              </p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Today&apos;s scans</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {data.todayScans.length === 0 ? (
              <p className="text-muted-foreground">No scans recorded today.</p>
            ) : (
              data.todayScans.map((scan) => (
                <div key={scan.id} className="nb-row">
                  <span className="capitalize">{scan.meal}</span>
                  <span
                    className={
                      scan.counted
                        ? "nb-tag nb-tag--green"
                        : "nb-tag nb-tag--orange"
                    }
                  >
                    {scan.status}
                  </span>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </section>

      <section className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>This week&apos;s menu</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            {!currentMenu?.menu ? (
              <p className="text-muted-foreground">No menu published yet.</p>
            ) : (
              <>
                <p className="font-bold">
                  {currentMenu.menu.title}
                  {currentMenu.menu.weekStart
                    ? ` · week of ${currentMenu.menu.weekStart}`
                    : ""}
                </p>
                <div className="space-y-2">
                  {DAYS.map((day, index) => {
                    const dayItems = currentMenu.items.filter(
                      (item) => item.dayOfWeek === index,
                    );
                    if (dayItems.length === 0) return null;
                    return (
                      <div key={day} className="border-2 border-nb-black p-2">
                        <p className="font-bold">{day}</p>
                        <ul className="space-y-1">
                          {dayItems.map((item) => (
                            <li
                              key={item.id}
                              className="flex items-center justify-between gap-2"
                            >
                              <span>
                                <span className="capitalize text-muted-foreground">
                                  {item.meal}:{" "}
                                </span>
                                {item.name}
                              </span>
                              <span
                                className={
                                  item.isVeg
                                    ? "nb-tag nb-tag--green"
                                    : "nb-tag nb-tag--red"
                                }
                              >
                                {item.isVeg ? "veg" : "non-veg"}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Mess leaves</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="grid gap-2 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="leave-from">From</Label>
                <Input
                  id="leave-from"
                  type="date"
                  value={leaveFrom}
                  onChange={(event) => setLeaveFrom(event.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="leave-to">To</Label>
                <Input
                  id="leave-to"
                  type="date"
                  value={leaveTo}
                  onChange={(event) => setLeaveTo(event.target.value)}
                />
              </div>
            </div>
            <Input
              placeholder="Reason (optional)"
              value={leaveReason}
              onChange={(event) => setLeaveReason(event.target.value)}
            />
            <Button
              type="button"
              disabled={createLeave.isPending}
              onClick={() =>
                createLeave.mutate({
                  fromDate: leaveFrom,
                  toDate: leaveTo,
                  reason: leaveReason || undefined,
                })
              }
            >
              {createLeave.isPending ? "Submitting..." : "Apply for leave"}
            </Button>
            <p className="text-xs text-muted-foreground">
              Up to 5 leave days per month auto-approve. Beyond that the Mess
              Manager decides, and refunds stay capped.
            </p>

            <div className="space-y-2 border-t-2 border-nb-black pt-3">
              {data.leaves.length === 0 ? (
                <p className="text-muted-foreground">No leave requests.</p>
              ) : (
                data.leaves.map((leave) => (
                  <div
                    key={leave.id}
                    className="space-y-1 border-2 border-nb-black p-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold">
                        {leave.fromDate} to {leave.toDate}
                      </span>
                      <span className="nb-tag">{leave.status}</span>
                    </div>
                    {leave.reason ? (
                      <p className="text-muted-foreground">{leave.reason}</p>
                    ) : null}
                    {["pending", "auto"].includes(leave.status) &&
                    leave.fromDate >= todayClient() ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        disabled={cancelLeave.isPending}
                        onClick={() =>
                          cancelLeave.mutate({ leaveId: leave.id })
                        }
                      >
                        Cancel
                      </Button>
                    ) : null}
                  </div>
                ))
              )}
            </div>
          </CardContent>
        </Card>
      </section>

      <Card>
        <CardHeader>
          <CardTitle>Mess bills</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          {(bills.data ?? []).length === 0 ? (
            <p className="text-muted-foreground">No bills generated yet.</p>
          ) : (
            (bills.data ?? []).map((row) => (
              <div
                key={row.bill.id}
                className="space-y-1 border-2 border-nb-black p-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold">
                    {row.messName} · {row.bill.month}
                  </span>
                  <span
                    className={
                      row.bill.status === "paid"
                        ? "nb-tag nb-tag--green"
                        : row.bill.status === "issued"
                          ? "nb-tag nb-tag--yellow"
                          : "nb-tag"
                    }
                  >
                    {row.bill.status}
                  </span>
                </div>
                <p>
                  {row.bill.daysInMonth} days × ₹{row.bill.dailyRate} · refund ₹
                  {row.bill.refund}
                </p>
                <p className="text-lg font-bold">Payable ₹{row.bill.payable}</p>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => window.print()}
                >
                  Print bill
                </Button>
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </main>
  );
}
