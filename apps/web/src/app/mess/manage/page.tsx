"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Button, Card, CardContent, CardHeader, CardTitle, Input, Label } from "@hostel/ui";
import { trpc } from "@/lib/trpc";
import { ExportLinks } from "@/components/export-links";

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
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
  const utils = trpc.useUtils();

  const [rate, setRate] = useState("95");
  const [breakfastShare, setBreakfastShare] = useState("20");
  const [lunchShare, setLunchShare] = useState("40");
  const [dinnerShare, setDinnerShare] = useState("40");
  const [subscriptionOpen, setSubscriptionOpen] = useState(false);
  const [slots, setSlots] = useState([
    { meal: "breakfast" as const, startTime: "07:30", endTime: "09:30" },
    { meal: "lunch" as const, startTime: "12:00", endTime: "14:30" },
    { meal: "dinner" as const, startTime: "19:00", endTime: "21:30" },
  ]);

  const [menuTitle, setMenuTitle] = useState("Weekly menu");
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
      setMessage("Mess settings saved.");
      utils.mess.settingsGet.invalidate();
      utils.mess.managerOverview.invalidate();
      utils.mess.mine.invalidate();
    },
  });

  const updateSlots = trpc.mess.slotsUpdate.useMutation({
    onSuccess: () => {
      setMessage("Meal windows saved.");
      utils.mess.settingsGet.invalidate();
      utils.mess.mine.invalidate();
    },
  });

  const saveMenu = trpc.mess.menuSave.useMutation({
    onSuccess: () => {
      setMessage("Menu saved as draft.");
      utils.mess.menuList.invalidate();
      utils.mess.menuCurrent.invalidate();
    },
  });

  const publishMenu = trpc.mess.menuPublish.useMutation({
    onSuccess: () => {
      setMessage("Menu published to students.");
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
      setMessage(`Generated ${data.written} draft bills for ${data.subscribers} subscribers.`);
      utils.mess.billsList.invalidate();
      utils.mess.billsMine.invalidate();
      utils.mess.managerOverview.invalidate();
    },
  });

  const issueBills = trpc.mess.billsIssue.useMutation({
    onSuccess: (data) => {
      setMessage(`Issued ${data.issued} bills.`);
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

  if (me.isLoading) {
    return <main className="mx-auto max-w-5xl px-6 py-12">Checking access...</main>;
  }

  if (me.error) {
    return (
      <main className="mx-auto max-w-3xl space-y-6 px-6 py-12">
        <Card>
          <CardHeader>
            <CardTitle>Sign in required</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p>Sign in with a Mess Manager or Administrator account.</p>
            <Link className="nb-btn nb-btn--primary" href="/login">
              Go to sign in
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
            <CardTitle>Mess Manager access required</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p>This console is limited to Mess Managers and Administrators.</p>
            <Link className="nb-btn nb-btn--secondary" href="/dashboard">
              Back to dashboard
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
    setBillStatus.error;

  const latestMenu = menuList.data?.menus[0];

  return (
    <main className="mx-auto max-w-6xl space-y-6 px-6 py-12">
      <header className="space-y-2">
        <p className="nb-tag nb-tag--yellow">M2 - Mess</p>
        <h1 className="text-3xl font-bold tracking-tight">Mess manager console</h1>
        <p className="text-sm font-medium text-muted-foreground">
          Menus, rates, subscriptions, leaves and monthly billing for your mess.
        </p>
        <Link className="nb-link text-sm" href="/dashboard">
          Back to dashboard
        </Link>
      </header>

      {isAdmin ? (
        <Card>
          <CardHeader>
            <CardTitle>Select mess</CardTitle>
          </CardHeader>
          <CardContent className="text-sm">
            <select
              className="nb-input max-w-md"
              value={selectedMess}
              onChange={(event) => setSelectedMess(event.target.value)}
            >
              <option value="">Choose a mess</option>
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
        <p className="text-sm text-muted-foreground">Choose a mess to load its console.</p>
      ) : null}

      {!isAdmin || messId ? (
        <Card>
          <CardHeader>
            <CardTitle>CSV exports</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p className="text-muted-foreground">
              Download {billMonth} data for {messId ? "this mess" : "your mess"}.
            </p>
            <ExportLinks
              links={[
                { type: "mess", dataset: "scans", label: "Meal scans CSV", month: billMonth, messId },
                {
                  type: "mess",
                  dataset: "subscriptions",
                  label: "Subscriptions CSV",
                  month: billMonth,
                  messId,
                },
                { type: "mess", dataset: "bills", label: "Bills CSV", month: billMonth, messId },
              ]}
            />
          </CardContent>
        </Card>
      ) : null}

      {overview.data ? (
        <Card>
          <CardHeader>
            <CardTitle>Today at {overview.data.mess.name}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="grid gap-2 sm:grid-cols-3">
              <div className="border-2 border-nb-black p-3">
                <p className="text-muted-foreground">Subscribers this month</p>
                <p className="text-2xl font-bold">{overview.data.subscriberCount}</p>
              </div>
              <div className="border-2 border-nb-black p-3">
                <p className="text-muted-foreground">Pending leaves</p>
                <p className="text-2xl font-bold">{overview.data.pendingLeaves}</p>
              </div>
              <div className="border-2 border-nb-black p-3">
                <p className="text-muted-foreground">Scans today</p>
                <p className="text-2xl font-bold">
                  {overview.data.scansToday
                    .filter((row) => row.status === "ok" || row.status === "manual")
                    .reduce((total, row) => total + row.total, 0)}
                </p>
              </div>
            </div>

            <div className="space-y-1">
              <p className="font-bold">Scan breakdown</p>
              {overview.data.scansToday.length === 0 ? (
                <p className="text-muted-foreground">No scans yet today.</p>
              ) : (
                <ul className="space-y-1">
                  {overview.data.scansToday.map((row) => (
                    <li key={`${row.meal}-${row.status}`} className="nb-row">
                      <span className="capitalize">
                        {row.meal} · {row.status}
                      </span>
                      <span className="font-bold">{row.total}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="space-y-1">
              <p className="font-bold">Recent scans</p>
              {overview.data.recent.length === 0 ? (
                <p className="text-muted-foreground">No scans recorded.</p>
              ) : (
                overview.data.recent.map((row) => (
                  <div key={row.scan.id} className="nb-row">
                    <span>
                      {row.name} {row.rollNumber ? `(${row.rollNumber})` : ""} · {row.scan.meal}
                    </span>
                    <span className="text-muted-foreground">
                      {new Date(row.scan.scannedAt).toLocaleTimeString()} · {row.scan.status}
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
            <CardTitle>Rates and subscription</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="grid gap-2 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="rate">Daily rate (₹)</Label>
                <Input id="rate" value={rate} onChange={(event) => setRate(event.target.value)} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="breakfast">Breakfast share (%)</Label>
                <Input
                  id="breakfast"
                  value={breakfastShare}
                  onChange={(event) => setBreakfastShare(event.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="lunch">Lunch share (%)</Label>
                <Input
                  id="lunch"
                  value={lunchShare}
                  onChange={(event) => setLunchShare(event.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="dinner">Dinner share (%)</Label>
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
              Monthly subscription window open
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
                })
              }
            >
              {updateSettings.isPending ? "Saving..." : "Save rates"}
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Meal windows</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            {slots.map((slot, index) => (
              <div key={slot.meal} className="grid grid-cols-3 items-end gap-2">
                <p className="font-bold capitalize">{slot.meal}</p>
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
              {updateSlots.isPending ? "Saving..." : "Save meal windows"}
            </Button>
          </CardContent>
        </Card>
      </section>

      <Card>
        <CardHeader>
          <CardTitle>Weekly menu</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="menu-title">Menu title</Label>
              <Input
                id="menu-title"
                value={menuTitle}
                onChange={(event) => setMenuTitle(event.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="week-start">Week start (optional)</Label>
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
                <p className="font-bold">{day}</p>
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
                          placeholder="Dish name"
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
                          Vegetarian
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
              {saveMenu.isPending ? "Saving..." : "Save menu draft"}
            </Button>
            {latestMenu && !latestMenu.publishedAt ? (
              <Button
                type="button"
                variant="secondary"
                disabled={publishMenu.isPending}
                onClick={() => publishMenu.mutate({ menuId: latestMenu.id })}
              >
                {publishMenu.isPending ? "Publishing..." : "Publish menu"}
              </Button>
            ) : null}
            {latestMenu?.publishedAt ? (
              <span className="nb-tag nb-tag--green">
                published {new Date(latestMenu.publishedAt).toLocaleDateString()}
              </span>
            ) : null}
          </div>
        </CardContent>
      </Card>

      <section className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Leave requests</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {(leaves.data ?? []).length === 0 ? (
              <p className="text-muted-foreground">No leave requests.</p>
            ) : (
              (leaves.data ?? []).map((row) => (
                <div key={row.leave.id} className="space-y-1 border-2 border-nb-black p-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold">
                      {row.name} {row.rollNumber ? `(${row.rollNumber})` : ""}
                    </span>
                    <span className="nb-tag">{row.leave.status}</span>
                  </div>
                  <p>
                    {row.leave.fromDate} to {row.leave.toDate}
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
                        Approve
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
                        Reject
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
            <CardTitle>Monthly bills</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="flex flex-wrap items-end gap-2">
              <div className="space-y-1">
                <Label htmlFor="bill-month">Month</Label>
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
                {generateBills.isPending ? "Generating..." : "Generate drafts"}
              </Button>
              <Button
                type="button"
                variant="secondary"
                disabled={issueBills.isPending}
                onClick={() => issueBills.mutate({ messId, month: billMonth })}
              >
                {issueBills.isPending ? "Issuing..." : "Issue bills"}
              </Button>
            </div>

            {(bills.data ?? []).length === 0 ? (
              <p className="text-muted-foreground">No bills for {billMonth}.</p>
            ) : (
              <div className="space-y-2">
                {(bills.data ?? []).map((row) => (
                  <div key={row.bill.id} className="space-y-1 border-2 border-nb-black p-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold">
                        {row.name} {row.rollNumber ? `(${row.rollNumber})` : ""}
                      </span>
                      <span className="nb-tag">{row.bill.status}</span>
                    </div>
                    <p>
                      payable ₹{row.bill.payable} · refund ₹{row.bill.refund} · {row.bill.daysInMonth}{" "}
                      days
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
                        Mark paid
                      </Button>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </section>
    </main>
  );
}
