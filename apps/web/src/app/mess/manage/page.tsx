"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Button, Card, CardContent, CardHeader, CardTitle, Input, Label } from "@hostel/ui";
import { trpc } from "@/lib/trpc";
import { ExportLinks } from "@/components/export-links";
import { useLocale } from "@/lib/locale";
import { formatDate, formatMoney, formatMonth, formatTime } from "@/lib/format";
import { LoadError, isSignedOut } from "@/components/load-error";
import { enumLabel, nameWithRoll } from "@/lib/labels";

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const DAY_KEYS = [
  "messManage.monday",
  "messManage.tuesday",
  "messManage.wednesday",
  "messManage.thursday",
  "messManage.friday",
  "messManage.saturday",
  "messManage.sunday",
] as const;
const MEALS = ["breakfast", "lunch", "dinner"] as const;

type MenuItemState = Record<string, { name: string; isVeg: boolean }>;

function emptyMenuItems(): MenuItemState {
  const items: MenuItemState = {};
  for (let day = 0; day < 7; day++) {
    for (const meal of MEALS) {
      items[`${day}|${meal}`] = { name: "", isVeg: true };
    }
  }
  return items;
}

function previousMonth() {
  const date = new Date();
  date.setDate(1);
  date.setMonth(date.getMonth() - 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

export default function MessManagePage() {
  const { t, locale } = useLocale();
  const me = trpc.auth.me.useQuery(undefined, { retry: false });
  const roles = me.data?.assignments.map((assignment) => assignment.role) ?? [];
  const isAdmin = roles.includes("administrator");
  const canManage = roles.includes("mess_manager") || isAdmin;

  const messes = trpc.mess.list.useQuery(undefined, { enabled: canManage });
  const [selectedMess, setSelectedMess] = useState("");
  const messId = isAdmin ? selectedMess : undefined;
  const enabled = canManage && (!isAdmin || Boolean(messId));

  const overview = trpc.mess.managerOverview.useQuery(
    { messId },
    { enabled, retry: false },
  );
  const settings = trpc.mess.settingsGet.useQuery({ messId }, { enabled, retry: false });
  const menuList = trpc.mess.menuList.useQuery({ messId }, { enabled, retry: false });
  const leaves = trpc.mess.leavesList.useQuery({ messId }, { enabled, retry: false });
  const [billMonth, setBillMonth] = useState(previousMonth());
  const bills = trpc.mess.billsList.useQuery({ messId, month: billMonth }, { enabled, retry: false });
  const guestMeals = trpc.mess.guestMealsList.useQuery({ messId }, { enabled, retry: false });
  const utils = trpc.useUtils();

  const [rate, setRate] = useState("95");
  const [breakfastShare, setBreakfastShare] = useState("20");
  const [lunchShare, setLunchShare] = useState("40");
  const [dinnerShare, setDinnerShare] = useState("40");
  const [subscriptionOpen, setSubscriptionOpen] = useState(false);
  const [allowInterMess, setAllowInterMess] = useState(false);
  const [messOnlyIdentifier, setMessOnlyIdentifier] = useState("");
  const [slots, setSlots] = useState([
    { meal: "breakfast" as const, startTime: "07:30", endTime: "09:30" },
    { meal: "lunch" as const, startTime: "12:00", endTime: "14:30" },
    { meal: "dinner" as const, startTime: "19:00", endTime: "21:30" },
  ]);

  const [menuTitle, setMenuTitle] = useState(t("messManage.weeklyMenu"));
  const [weekStart, setWeekStart] = useState("");
  const [menuItems, setMenuItems] = useState<MenuItemState>(emptyMenuItems());
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!settings.data) return;
    setRate(String(settings.data.mess.dailyRate));
    setBreakfastShare(String(settings.data.mess.breakfastShare));
    setLunchShare(String(settings.data.mess.lunchShare));
    setDinnerShare(String(settings.data.mess.dinnerShare));
    setSubscriptionOpen(settings.data.mess.subscriptionOpen);
    setAllowInterMess(settings.data.allowInterMess);
    if (settings.data.slots.length === 3) {
      setSlots(
        settings.data.slots.map((slot) => ({
          meal: slot.meal,
          startTime: slot.startTime,
          endTime: slot.endTime,
        })),
      );
    }
  }, [settings.data]);

  useEffect(() => {
    const latest = menuList.data?.menus[0];
    if (!latest) return;
    const next = emptyMenuItems();
    for (const item of latest.items) {
      next[`${item.dayOfWeek}|${item.meal}`] = { name: item.name, isVeg: item.isVeg };
    }
    setMenuTitle(latest.title);
    setWeekStart(latest.weekStart ?? "");
    setMenuItems(next);
  }, [menuList.data]);

  const updateSettings = trpc.mess.settingsUpdate.useMutation({
    onSuccess: () => {
      setMessage(t("messManage.settingsSaved"));
      utils.mess.settingsGet.invalidate();
      utils.mess.managerOverview.invalidate();
      utils.mess.mine.invalidate();
    },
  });

  const updateSlots = trpc.mess.slotsUpdate.useMutation({
    onSuccess: () => {
      setMessage(t("messManage.mealWindowsSaved"));
      utils.mess.settingsGet.invalidate();
      utils.mess.mine.invalidate();
    },
  });

  const saveMenu = trpc.mess.menuSave.useMutation({
    onSuccess: () => {
      setMessage(t("messManage.menuSavedDraft"));
      utils.mess.menuList.invalidate();
      utils.mess.menuCurrent.invalidate();
    },
  });

  const publishMenu = trpc.mess.menuPublish.useMutation({
    onSuccess: () => {
      setMessage(t("messManage.menuPublished"));
      utils.mess.menuList.invalidate();
      utils.mess.menuCurrent.invalidate();
    },
  });

  const decideLeave = trpc.mess.leaveDecide.useMutation({
    onSuccess: () => {
      utils.mess.leavesList.invalidate();
      utils.mess.managerOverview.invalidate();
      utils.mess.mine.invalidate();
    },
  });

  const generateBills = trpc.mess.billsGenerate.useMutation({
    onSuccess: (data) => {
      setMessage(
        t("messManage.billsGenerated", {
          written: data.written,
          subscribers: data.subscribers,
        }),
      );
      utils.mess.billsList.invalidate();
      utils.mess.billsMine.invalidate();
      utils.mess.managerOverview.invalidate();
    },
  });

  const issueBills = trpc.mess.billsIssue.useMutation({
    onSuccess: (data) => {
      setMessage(t("messManage.billsIssued", { issued: data.issued }));
      utils.mess.billsList.invalidate();
      utils.mess.billsMine.invalidate();
      utils.mess.managerOverview.invalidate();
    },
  });

  const setBillStatus = trpc.mess.billsSetStatus.useMutation({
    onSuccess: () => {
      utils.mess.billsList.invalidate();
      utils.mess.billsMine.invalidate();
      utils.mess.managerOverview.invalidate();
    },
  });

  const enrollMessOnly = trpc.mess.enrollMessOnly.useMutation({
    onSuccess: (data) => {
      setMessage(`${nameWithRoll(data.name, data.rollNumber)} enabled as mess-only.`);
      setMessOnlyIdentifier("");
    },
  });

  if (me.isLoading) {
    return <main className="mx-auto max-w-5xl px-6 py-12">{t("messManage.checkingAccess")}</main>;
  }

  if (me.error && !isSignedOut(me.error)) {
    return <LoadError onRetry={() => void me.refetch()} />;
  }

  if (me.error) {
    return (
      <main className="mx-auto max-w-3xl space-y-6 px-6 py-12">
        <Card>
          <CardHeader>
            <CardTitle>{t("messManage.signInRequired")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p>{t("messManage.signInManagerNote")}</p>
            <Link className="nb-btn nb-btn--primary" href="/login">
              {t("messManage.goToSignIn")}
            </Link>
          </CardContent>
        </Card>
      </main>
    );
  }

  if (!canManage) {
    return (
      <main className="mx-auto max-w-3xl space-y-6 px-6 py-12">
        <Card>
          <CardHeader>
            <CardTitle>{t("messManage.accessRequired")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p>{t("messManage.accessNote")}</p>
            <Link className="nb-btn nb-btn--secondary" href="/dashboard">
              {t("messManage.backToDashboard")}
            </Link>
          </CardContent>
        </Card>
      </main>
    );
  }

  const error =
    overview.error ??
    settings.error ??
    menuList.error ??
    leaves.error ??
    bills.error ??
    updateSettings.error ??
    updateSlots.error ??
    saveMenu.error ??
    publishMenu.error ??
    decideLeave.error ??
    generateBills.error ??
    issueBills.error ??
    setBillStatus.error ??
    enrollMessOnly.error;

  const latestMenu = menuList.data?.menus[0];

  return (
    <main className="mx-auto max-w-6xl space-y-6 px-6 py-12">
      <header className="space-y-2">
        <p className="nb-tag nb-tag--yellow">{t("messManage.moduleTag")}</p>
        <h1 className="text-3xl font-bold tracking-tight">{t("messManage.consoleTitle")}</h1>
        <p className="text-sm font-medium text-muted-foreground">
          {t("messManage.consoleSubtitle")}
        </p>
        <Link className="nb-link text-sm" href="/dashboard">
          {t("messManage.backToDashboard")}
        </Link>
      </header>

      {isAdmin ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("messManage.selectMess")}</CardTitle>
          </CardHeader>
          <CardContent className="text-sm">
            <select
              className="nb-input max-w-md"
              value={selectedMess}
              onChange={(event) => setSelectedMess(event.target.value)}
            >
              <option value="">{t("messManage.chooseMess")}</option>
              {(messes.data ?? []).map((mess) => (
                <option key={mess.id} value={mess.id}>
                  {mess.name}
                </option>
              ))}
            </select>
          </CardContent>
        </Card>
      ) : null}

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

      {isAdmin && !messId ? (
        <p className="text-sm text-muted-foreground">{t("messManage.chooseMessNote")}</p>
      ) : null}

      {!isAdmin || messId ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("messManage.csvExports")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p className="text-muted-foreground">
              {t("messManage.csvDownloadNote", {
                month: formatMonth(billMonth, locale),
                scope: messId
                  ? t("messManage.thisMess")
                  : t("messManage.yourMess"),
              })}
            </p>
            <ExportLinks
              links={[
                { type: "mess", dataset: "scans", label: t("messManage.mealScansCsv"), month: billMonth, messId },
                {
                  type: "mess",
                  dataset: "subscriptions",
                  label: t("messManage.subscriptionsCsv"),
                  month: billMonth,
                  messId,
                },
                { type: "mess", dataset: "bills", label: t("messManage.billsCsv"), month: billMonth, messId },
              ]}
            />
          </CardContent>
        </Card>
      ) : null}

      {overview.data ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("messManage.todayAt", { mess: overview.data.mess.name })}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="grid gap-2 sm:grid-cols-3">
              <div className="border-2 border-nb-black p-3">
                <p className="text-muted-foreground">{t("messManage.subscribersThisMonth")}</p>
                <p className="text-2xl font-bold">{overview.data.subscriberCount}</p>
              </div>
              <div className="border-2 border-nb-black p-3">
                <p className="text-muted-foreground">{t("messManage.pendingLeaves")}</p>
                <p className="text-2xl font-bold">{overview.data.pendingLeaves}</p>
              </div>
              <div className="border-2 border-nb-black p-3">
                <p className="text-muted-foreground">{t("messManage.scansToday")}</p>
                <p className="text-2xl font-bold">
                  {overview.data.scansToday
                    .filter((row) => row.status === "ok" || row.status === "manual")
                    .reduce((total, row) => total + row.total, 0)}
                </p>
              </div>
            </div>

            <div className="space-y-1">
              <p className="font-bold">{t("messManage.scanBreakdown")}</p>
              {overview.data.scansToday.length === 0 ? (
                <p className="text-muted-foreground">{t("messManage.noScansToday")}</p>
              ) : (
                <ul className="space-y-1">
                  {overview.data.scansToday.map((row) => (
                    <li key={`${row.meal}-${row.status}`} className="nb-row">
                      <span className="capitalize">
                        {enumLabel(t, row.meal)} · {enumLabel(t, row.status)}
                      </span>
                      <span className="font-bold">{row.total}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="space-y-1">
              <p className="font-bold">{t("messManage.recentScans")}</p>
              {overview.data.recent.length === 0 ? (
                <p className="text-muted-foreground">{t("messManage.noScansRecorded")}</p>
              ) : (
                overview.data.recent.map((row) => (
                  <div key={row.scan.id} className="nb-row">
                    <span>
                      {row.name} {row.rollNumber ? `(${row.rollNumber})` : ""} · {enumLabel(t, row.scan.meal)}
                    </span>
                    <span className="text-muted-foreground">
                      {formatTime(row.scan.scannedAt, locale)} · {enumLabel(t, row.scan.status)}
                    </span>
                  </div>
                ))
              )}
            </div>
          </CardContent>
        </Card>
      ) : null}

      <section className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>{t("messManage.ratesAndSubscription")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="grid gap-2 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="rate">{t("messManage.dailyRate")}</Label>
                <Input id="rate" value={rate} onChange={(event) => setRate(event.target.value)} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="breakfast">{t("messManage.breakfastShare")}</Label>
                <Input
                  id="breakfast"
                  value={breakfastShare}
                  onChange={(event) => setBreakfastShare(event.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="lunch">{t("messManage.lunchShare")}</Label>
                <Input
                  id="lunch"
                  value={lunchShare}
                  onChange={(event) => setLunchShare(event.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="dinner">{t("messManage.dinnerShare")}</Label>
                <Input
                  id="dinner"
                  value={dinnerShare}
                  onChange={(event) => setDinnerShare(event.target.value)}
                />
              </div>
            </div>
            <label className="flex items-center gap-2 font-bold">
              <input
                type="checkbox"
                checked={subscriptionOpen}
                onChange={(event) => setSubscriptionOpen(event.target.checked)}
              />
              {t("messManage.subscriptionOpen")}
            </label>
            <label className="flex items-center gap-2 font-bold">
              <input
                type="checkbox"
                checked={allowInterMess}
                onChange={(event) => setAllowInterMess(event.target.checked)}
              />
              {t("messManage.allowInterMess")}
            </label>
            <Button
              type="button"
              disabled={updateSettings.isPending}
              onClick={() =>
                updateSettings.mutate({
                  messId,
                  dailyRate: Number(rate),
                  breakfastShare: Number(breakfastShare),
                  lunchShare: Number(lunchShare),
                  dinnerShare: Number(dinnerShare),
                  subscriptionOpen,
                  allowInterMess,
                })
              }
            >
              {updateSettings.isPending ? t("messManage.saving") : t("messManage.saveRates")}
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t("messManage.mealWindows")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            {slots.map((slot, index) => (
              <div key={slot.meal} className="grid grid-cols-3 items-end gap-2">
                <p className="font-bold capitalize">{enumLabel(t, slot.meal)}</p>
                <Input
                  type="time"
                  value={slot.startTime}
                  onChange={(event) =>
                    setSlots((current) =>
                      current.map((row, rowIndex) =>
                        rowIndex === index ? { ...row, startTime: event.target.value } : row,
                      ),
                    )
                  }
                />
                <Input
                  type="time"
                  value={slot.endTime}
                  onChange={(event) =>
                    setSlots((current) =>
                      current.map((row, rowIndex) =>
                        rowIndex === index ? { ...row, endTime: event.target.value } : row,
                      ),
                    )
                  }
                />
              </div>
            ))}
            <Button
              type="button"
              variant="secondary"
              disabled={updateSlots.isPending}
              onClick={() => updateSlots.mutate({ messId, slots })}
            >
              {updateSlots.isPending ? t("messManage.saving") : t("messManage.saveMealWindows")}
            </Button>
          </CardContent>
        </Card>
      </section>

      <Card>
        <CardHeader>
          <CardTitle>{t("messManage.weeklyMenu")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="menu-title">{t("messManage.menuTitle")}</Label>
              <Input
                id="menu-title"
                value={menuTitle}
                onChange={(event) => setMenuTitle(event.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="week-start">{t("messManage.weekStartOptional")}</Label>
              <Input
                id="week-start"
                type="date"
                value={weekStart}
                onChange={(event) => setWeekStart(event.target.value)}
              />
            </div>
          </div>

          <div className="space-y-2">
            {DAYS.map((day, dayIndex) => (
              <div key={day} className="border-2 border-nb-black p-2">
                <p className="font-bold">{t(DAY_KEYS[dayIndex]!)}</p>
                <div className="grid gap-2 md:grid-cols-3">
                  {MEALS.map((meal) => {
                    const key = `${dayIndex}|${meal}`;
                    const item = menuItems[key] ?? { name: "", isVeg: true };
                    return (
                      <div key={meal} className="space-y-1">
                        <Label htmlFor={key} className="capitalize">
                          {meal}
                        </Label>
                        <Input
                          id={key}
                          placeholder={t("messManage.dishName")}
                          value={item.name}
                          onChange={(event) =>
                            setMenuItems((current) => ({
                              ...current,
                              [key]: { ...item, name: event.target.value },
                            }))
                          }
                        />
                        <label className="flex items-center gap-1 text-xs">
                          <input
                            type="checkbox"
                            checked={item.isVeg}
                            onChange={(event) =>
                              setMenuItems((current) => ({
                                ...current,
                                [key]: { ...item, isVeg: event.target.checked },
                              }))
                            }
                          />
                          {t("messManage.vegetarian")}
                        </label>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              disabled={saveMenu.isPending}
              onClick={() => {
                const items = Object.entries(menuItems)
                  .filter(([, item]) => item.name.trim())
                  .map(([key, item]) => {
                    const [day, meal] = key.split("|");
                    return {
                      dayOfWeek: Number(day),
                      meal: meal as (typeof MEALS)[number],
                      name: item.name.trim(),
                      isVeg: item.isVeg,
                    };
                  });

                saveMenu.mutate({
                  messId,
                  menuId: latestMenu?.id,
                  title: menuTitle,
                  weekStart: weekStart || null,
                  items,
                });
              }}
            >
              {saveMenu.isPending ? t("messManage.saving") : t("messManage.saveMenuDraft")}
            </Button>
            {latestMenu && !latestMenu.publishedAt ? (
              <Button
                type="button"
                variant="secondary"
                disabled={publishMenu.isPending}
                onClick={() => publishMenu.mutate({ menuId: latestMenu.id })}
              >
                {publishMenu.isPending ? t("messManage.publishing") : t("messManage.publishMenu")}
              </Button>
            ) : null}
            {latestMenu?.publishedAt ? (
              <span className="nb-tag nb-tag--green">
                {t("messManage.published", {
                  date: formatDate(latestMenu.publishedAt, locale),
                })}
              </span>
            ) : null}
          </div>
        </CardContent>
      </Card>

      <section className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>{t("messManage.leaveRequests")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {(leaves.data ?? []).length === 0 ? (
              <p className="text-muted-foreground">{t("messManage.noLeaveRequests")}</p>
            ) : (
              (leaves.data ?? []).map((row) => (
                <div key={row.leave.id} className="space-y-1 border-2 border-nb-black p-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold">
                      {row.name} {row.rollNumber ? `(${row.rollNumber})` : ""}
                    </span>
                    <span className="nb-tag">{enumLabel(t, row.leave.status)}</span>
                  </div>
                  <p>
                    {t("messManage.dateRange", {
                      from: formatDate(row.leave.fromDate, locale),
                      to: formatDate(row.leave.toDate, locale),
                    })}
                  </p>
                  {row.leave.reason ? (
                    <p className="text-muted-foreground">{row.leave.reason}</p>
                  ) : null}
                  {row.leave.status === "pending" ? (
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        size="sm"
                        disabled={decideLeave.isPending}
                        onClick={() =>
                          decideLeave.mutate({ leaveId: row.leave.id, decision: "approve" })
                        }
                      >
                        {t("messManage.approve")}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        disabled={decideLeave.isPending}
                        onClick={() =>
                          decideLeave.mutate({ leaveId: row.leave.id, decision: "reject" })
                        }
                      >
                        {t("messManage.reject")}
                      </Button>
                    </div>
                  ) : null}
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t("messManage.monthlyBills")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="flex flex-wrap items-end gap-2">
              <div className="space-y-1">
                <Label htmlFor="bill-month">{t("messManage.month")}</Label>
                <Input
                  id="bill-month"
                  type="month"
                  value={billMonth}
                  onChange={(event) => setBillMonth(event.target.value)}
                />
              </div>
              <Button
                type="button"
                disabled={generateBills.isPending}
                onClick={() => generateBills.mutate({ messId, month: billMonth })}
              >
                {generateBills.isPending ? t("messManage.generating") : t("messManage.generateDrafts")}
              </Button>
              <Button
                type="button"
                variant="secondary"
                disabled={issueBills.isPending}
                onClick={() => issueBills.mutate({ messId, month: billMonth })}
              >
                {issueBills.isPending ? t("messManage.issuing") : t("messManage.issueBills")}
              </Button>
            </div>

            {(bills.data ?? []).length === 0 ? (
              <p className="text-muted-foreground">
                {t("messManage.noBillsFor", { month: formatMonth(billMonth, locale) })}
              </p>
            ) : (
              <div className="space-y-2">
                {(bills.data ?? []).map((row) => (
                  <div key={row.bill.id} className="space-y-1 border-2 border-nb-black p-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold">
                        {row.name} {row.rollNumber ? `(${row.rollNumber})` : ""}
                      </span>
                      <span className="nb-tag">{enumLabel(t, row.bill.status)}</span>
                    </div>
                    <p>
                      {t("messManage.billLine", {
                        payable: formatMoney(row.bill.payable),
                        refund: formatMoney(row.bill.refund),
                        days: row.bill.daysInMonth,
                      })}
                    </p>
                    {row.bill.status !== "paid" ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        disabled={setBillStatus.isPending}
                        onClick={() =>
                          setBillStatus.mutate({ billId: row.bill.id, status: "paid" })
                        }
                      >
                        {t("messManage.markPaid")}
                      </Button>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </section>

      <section className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>{t("messManage.enrollMessOnlyTitle")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p className="text-muted-foreground">{t("messManage.enrollMessOnlyNote")}</p>
            <div className="flex flex-wrap gap-2">
              <Input
                placeholder={t("messManage.enrollPlaceholder")}
                value={messOnlyIdentifier}
                onChange={(event) => setMessOnlyIdentifier(event.target.value)}
                className="max-w-xs"
              />
              <Button
                type="button"
                disabled={enrollMessOnly.isPending || messOnlyIdentifier.trim().length < 2}
                onClick={() => enrollMessOnly.mutate({ identifier: messOnlyIdentifier })}
              >
                {enrollMessOnly.isPending ? t("messManage.enrolling") : t("messManage.enrollButton")}
              </Button>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t("messManage.guestMealsTitle")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {(guestMeals.data ?? []).length === 0 ? (
              <p className="text-muted-foreground">{t("messManage.noGuestMeals")}</p>
            ) : (
              (guestMeals.data ?? []).map((row) => (
                <div key={row.id} className="nb-row">
                  <span>
                    <span className="font-bold">{row.guestName}</span> · {enumLabel(t, row.meal)} ({row.payerType})
                  </span>
                  <span className="font-bold">{formatMoney(row.amount)}</span>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </section>
    </main>
  );
}
