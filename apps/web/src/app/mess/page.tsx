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
import { useLocale } from "@/lib/locale";
import { enumLabel, rollLabel } from "@/lib/labels";
import { formatDate, formatMoney, formatMonth } from "@/lib/format";

const DAYS = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];

const DAY_KEYS = [
  "mess.monday",
  "mess.tuesday",
  "mess.wednesday",
  "mess.thursday",
  "mess.friday",
  "mess.saturday",
  "mess.sunday",
] as const;

function MessQr({ token }: { token: string }) {
  const { t } = useLocale();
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
      <div className="grid h-60 w-60 place-items-center rounded-xl border border-gray-200 bg-gray-50 text-sm text-gray-500">
        {t("mess.generatingQr")}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={t("mess.messCardQrAlt")}
      className="h-60 w-60 rounded-xl border border-gray-200 bg-white p-2"
    />
  );
}

function todayClient() {
  return new Date().toLocaleDateString("en-CA");
}

export default function MessPage() {
  const { t, locale } = useLocale();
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
      setMessage(t("mess.subscriptionSaved"));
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
        {t("mess.loadingMessAccount")}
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
              <CardTitle>{t("mess.staffAccount")}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <p>{t("mess.staffAccountNote")}</p>
              <div className="flex flex-wrap gap-2">
                <Link className="nb-btn nb-btn--primary" href="/dashboard">
                  {t("mess.dashboard")}
                </Link>
                {roles.includes("mess_staff") ||
                roles.includes("mess_manager") ||
                roles.includes("administrator") ? (
                  <Link className="nb-btn nb-btn--secondary" href="/mess/scan">
                    {t("mess.messScanner")}
                  </Link>
                ) : null}
                {roles.includes("mess_manager") ||
                roles.includes("administrator") ? (
                  <Link
                    className="nb-btn nb-btn--secondary"
                    href="/mess/manage"
                  >
                    {t("mess.messManager")}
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
                ? t("mess.signInRequired")
                : t("mess.loadError")}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <p>
              {unauthorized
                ? t("mess.signInStudentNote")
                : mine.error.message}
            </p>
            <Link
              className="nb-btn nb-btn--primary"
              href={unauthorized ? "/login" : "/dashboard"}
            >
              {unauthorized ? t("mess.goToSignIn") : t("mess.backToDashboard")}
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
        <p className="nb-tag nb-tag--yellow">{t("mess.moduleTag")}</p>
        <h1 className="text-3xl font-bold tracking-tight">{t("mess.messCard")}</h1>
        <p className="text-sm font-medium text-muted-foreground">
          {t("mess.messCardSubtitle")}
        </p>
        <Link className="nb-link text-sm" href="/dashboard">
          {t("mess.backToDashboard")}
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
            <CardTitle>{t("mess.phoneMessCard")}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col items-center gap-3 text-sm">
            <MessQr token={data.cardToken} />
            <p className="text-center text-lg font-bold">{data.profile.name}</p>
            <p className="text-muted-foreground">
              {rollLabel(t, data.profile.rollNumber)}
              {data.profile.phone ? ` · ${data.profile.phone}` : ""}
            </p>
            <p className="text-center text-xs text-muted-foreground">
              {t("mess.qrNote")}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t("mess.subscription")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="nb-row">
              <span>{t("mess.month")}</span>
              <span className="font-bold">{formatMonth(data.month, locale)}</span>
            </div>
            <div className="nb-row">
              <span>{t("mess.assignedMess")}</span>
              <span className="font-bold">
                {data.assignedMess?.name ?? t("mess.messOnlyChoose")}
              </span>
            </div>
            <div className="nb-row">
              <span>{t("mess.subscription")}</span>
              <span
                className={
                  data.subscription
                    ? "nb-tag nb-tag--green"
                    : "nb-tag nb-tag--orange"
                }
              >
                {data.subscription
                  ? data.subscription.mess.name
                  : t("mess.notSubscribed")}
              </span>
            </div>
            <div className="nb-row">
              <span>{t("mess.rate")}</span>
              <span className="font-bold">
                {data.mess
                  ? t("mess.rateValue", { rate: formatMoney(data.mess.dailyRate) })
                  : "-"}
              </span>
            </div>
            <div className="nb-row">
              <span>{t("mess.window")}</span>
              <span
                className={
                  data.mess?.subscriptionOpen
                    ? "nb-tag nb-tag--green"
                    : "nb-tag"
                }
              >
                {data.mess?.subscriptionOpen ? t("mess.open") : t("mess.closed")}
              </span>
            </div>

            {!data.subscription ? (
              <div className="space-y-2 border-t-2 border-nb-black pt-3">
                {!data.assignedMess && data.availableMesses.length > 0 ? (
                  <div className="space-y-1">
                    <Label htmlFor="mess-choice">{t("mess.chooseMess")}</Label>
                    <select
                      id="mess-choice"
                      className="nb-input"
                      value={selectedMess}
                      onChange={(event) => setSelectedMess(event.target.value)}
                    >
                      <option value="">{t("mess.selectMess")}</option>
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
                    ? t("mess.saving")
                    : t("mess.subscribeThisMonth")}
                </Button>
                {!data.mess?.subscriptionOpen ? (
                  <p className="text-xs text-muted-foreground">
                    {t("mess.subscriptionWindowNote")}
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
            <CardTitle>{t("mess.nextMeal")}</CardTitle>
          </CardHeader>
          <CardContent className="text-sm">
            {data.nextMeal ? (
              <div className="space-y-2">
                <p className="text-2xl font-bold capitalize">
                  {enumLabel(t, data.nextMeal.meal)}
                </p>
                <p>
                  {data.nextMeal.startTime} - {data.nextMeal.endTime}
                </p>
                <p>
                  {data.nextMeal.windowOpen
                    ? t("mess.windowOpenNow")
                    : t("mess.startsIn", {
                        hours: Math.floor(data.nextMeal.startsInMinutes / 60),
                        minutes: data.nextMeal.startsInMinutes % 60,
                      })}
                </p>
              </div>
            ) : (
              <p className="text-muted-foreground">
                {t("mess.subscribeToSeeMeals")}
              </p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t("mess.todaysScans")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {data.todayScans.length === 0 ? (
              <p className="text-muted-foreground">{t("mess.noScansToday")}</p>
            ) : (
              data.todayScans.map((scan) => (
                <div key={scan.id} className="nb-row">
                  <span className="capitalize">{enumLabel(t, scan.meal)}</span>
                  <span
                    className={
                      scan.counted
                        ? "nb-tag nb-tag--green"
                        : "nb-tag nb-tag--orange"
                    }
                  >
                    {enumLabel(t, scan.status)}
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
            <CardTitle>{t("mess.thisWeekMenu")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            {!currentMenu?.menu ? (
              <p className="text-muted-foreground">{t("mess.noMenuPublished")}</p>
            ) : (
              <>
                <p className="font-bold">
                  {currentMenu.menu.title}
                  {currentMenu.menu.weekStart
                    ? t("mess.weekOf", { date: formatDate(currentMenu.menu.weekStart, locale) })
                    : ""}
                </p>
                <div className="space-y-2">
                  {DAYS.map((day, index) => {
                    const dayItems = currentMenu.items.filter(
                      (item) => item.dayOfWeek === index,
                    );
                    if (dayItems.length === 0) return null;
                    return (
                      <div key={day} className="rounded-lg border border-gray-200 p-3">
                        <p className="font-bold">{t(DAY_KEYS[index]!)}</p>
                        <ul className="space-y-1">
                          {dayItems.map((item) => (
                            <li
                              key={item.id}
                              className="flex items-center justify-between gap-2"
                            >
                              <span>
                                <span className="capitalize text-muted-foreground">
                                  {enumLabel(t, item.meal)}:{" "}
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
                                {item.isVeg ? t("mess.veg") : t("mess.nonVeg")}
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
            <CardTitle>{t("mess.messLeaves")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="grid gap-2 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="leave-from">{t("mess.from")}</Label>
                <Input
                  id="leave-from"
                  type="date"
                  value={leaveFrom}
                  onChange={(event) => setLeaveFrom(event.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="leave-to">{t("mess.to")}</Label>
                <Input
                  id="leave-to"
                  type="date"
                  value={leaveTo}
                  onChange={(event) => setLeaveTo(event.target.value)}
                />
              </div>
            </div>
            <Input
              placeholder={t("mess.reasonOptional")}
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
              {createLeave.isPending ? t("mess.submitting") : t("mess.applyForLeave")}
            </Button>
            <p className="text-xs text-muted-foreground">
              {t("mess.leavePolicyNote")}
            </p>

            <div className="space-y-2 border-t-2 border-nb-black pt-3">
              {data.leaves.length === 0 ? (
                <p className="text-muted-foreground">{t("mess.noLeaveRequests")}</p>
              ) : (
                data.leaves.map((leave) => (
                  <div
                    key={leave.id}
                    className="space-y-1 rounded-lg border border-gray-200 bg-gray-50/60 p-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold">
                        {t("mess.dateRange", {
                          from: formatDate(leave.fromDate, locale),
                          to: formatDate(leave.toDate, locale),
                        })}
                      </span>
                      <span className="nb-tag">{enumLabel(t, leave.status)}</span>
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
                        {t("mess.cancel")}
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
          <CardTitle>{t("mess.messBills")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          {(bills.data ?? []).length === 0 ? (
            <p className="text-muted-foreground">{t("mess.noBills")}</p>
          ) : (
            (bills.data ?? []).map((row) => (
              <div
                key={row.bill.id}
                className="space-y-1 rounded-lg border border-gray-200 bg-gray-50/60 p-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold">
                    {row.messName} · {formatMonth(row.bill.month, locale)}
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
                    {enumLabel(t, row.bill.status)}
                  </span>
                </div>
                <p>
                  {t("mess.billFormula", {
                    days: row.bill.daysInMonth,
                    rate: formatMoney(row.bill.dailyRate),
                    refund: formatMoney(row.bill.refund),
                  })}
                </p>
                <p className="text-lg font-bold">
                  {t("mess.payable", { amount: formatMoney(row.bill.payable) })}
                </p>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => window.print()}
                >
                  {t("mess.printBill")}
                </Button>
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </main>
  );
}
