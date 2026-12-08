"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { Html5Qrcode } from "html5-qrcode";
import { Button, Card, CardContent, CardHeader, CardTitle, Input, Label } from "@hostel/ui";
import { trpc } from "@/lib/trpc";
import { useLocale } from "@/lib/locale";
import { formatDateTime, formatMoney } from "@/lib/format";
import { LoadError, isSignedOut } from "@/components/load-error";
import { enumLabel } from "@/lib/labels";

const QUEUE_KEY = "hostel.messScanQueue";
const MEALS = ["breakfast", "lunch", "dinner"] as const;
type Meal = (typeof MEALS)[number];

type QueuedScan = {
  scanId: string;
  cardToken: string;
  meal?: Meal;
  scannedAt: string;
  override: boolean;
  messId?: string;
};

type ScanResult = {
  scanId: string;
  status: string;
  counted: boolean;
  meal: Meal;
  scannedAt: string | Date;
  message: string;
  previousScanAt?: string | Date | null;
  replayed?: boolean;
  mess: { name: string; code: string } | null;
  user: {
    name: string;
    rollNumber?: string | null;
    photoUrl?: string | null;
    phone?: string | null;
  };
};

function readQueue(): QueuedScan[] {
  try {
    const raw = window.localStorage.getItem(QUEUE_KEY);
    return raw ? (JSON.parse(raw) as QueuedScan[]) : [];
  } catch {
    return [];
  }
}

function writeQueue(queue: QueuedScan[]) {
  window.localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
}

export default function MessScanPage() {
  const { t, locale } = useLocale();
  const me = trpc.auth.me.useQuery(undefined, { retry: false });
  const roles = me.data?.assignments.map((assignment) => assignment.role) ?? [];
  const isAdmin = roles.includes("administrator");
  const canScan =
    roles.includes("mess_staff") || roles.includes("mess_manager") || roles.includes("administrator");

  const messes = trpc.mess.list.useQuery(undefined, { enabled: canScan });
  const [selectedMess, setSelectedMess] = useState("");
  const messId = isAdmin ? selectedMess : undefined;
  const enabled = canScan && (!isAdmin || Boolean(messId));

  const utils = trpc.useUtils();
  const [scanResult, setScanResult] = useState<ScanResult | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [meal, setMeal] = useState<"auto" | Meal>("auto");
  const [override, setOverride] = useState(false);
  const [manualToken, setManualToken] = useState("");
  const [query, setQuery] = useState("");
  const [lookupQuery, setLookupQuery] = useState("");
  const [scanning, setScanning] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [pending, setPending] = useState(0);
  const [online, setOnline] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [guestName, setGuestName] = useState("");
  const [guestPhone, setGuestPhone] = useState("");
  const [guestType, setGuestType] = useState<"outside" | "student_extra">("outside");
  const [guestAmount, setGuestAmount] = useState("");
  const scannerRef = useRef<Html5Qrcode | null>(null);

  const lookup = trpc.mess.lookup.useQuery(
    { messId, query: lookupQuery },
    { enabled: enabled && lookupQuery.trim().length >= 2, retry: false },
  );

  const scan = trpc.mess.scan.useMutation({
    onSuccess: (data) => {
      setScanResult(data as ScanResult);
      setScanError(null);
      setManualToken("");
      utils.mess.managerOverview.invalidate();
      utils.mess.mine.invalidate();
    },
    onError: (error) => {
      if (!error.data) {
        setNotice(t("scan.networkUnavailable"));
      } else {
        setScanError(error.message);
        setScanResult(null);
      }
    },
  });

  const manualMark = trpc.mess.manualMark.useMutation({
    onSuccess: (data) => {
      setScanResult(data as ScanResult);
      setScanError(null);
      setQuery("");
      setLookupQuery("");
      utils.mess.managerOverview.invalidate();
    },
    onError: (error) => {
      setScanError(error.message);
      setScanResult(null);
    },
  });

  const guestMeals = trpc.mess.guestMealsList.useQuery({ messId }, { enabled, retry: false });
  const recordGuestMeal = trpc.mess.guestMealCreate.useMutation({
    onSuccess: (created) => {
      setNotice(
        t("scan.guestRecorded", {
          meal: enumLabel(t, created.meal),
          name: created.guestName,
          amount: formatMoney(created.amount),
        }),
      );
      setScanError(null);
      setGuestName("");
      setGuestPhone("");
      setGuestAmount("");
      utils.mess.guestMealsList.invalidate();
    },
    onError: (error) => {
      setScanError(error.message);
    },
  });

  async function flushQueue() {
    const queue = readQueue();
    if (queue.length === 0) {
      setPending(0);
      return;
    }

    const remaining: QueuedScan[] = [];
    let synced = 0;

    for (const item of queue) {
      try {
        await utils.client.mess.scan.mutate(item);
        synced++;
      } catch {
        remaining.push(item);
      }
    }

    writeQueue(remaining);
    setPending(remaining.length);
    if (synced > 0) {
      setNotice(
        synced === 1
          ? t("scan.syncedOne", { count: synced })
          : t("scan.syncedMany", { count: synced }),
      );
      utils.mess.managerOverview.invalidate();
    }
  }

  useEffect(() => {
    setPending(readQueue().length);
    setOnline(window.navigator.onLine);

    const handleOnline = () => {
      setOnline(true);
      void flushQueue();
    };
    const handleOffline = () => setOnline(false);

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    void flushQueue();

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    return () => {
      void scannerRef.current?.stop().catch(() => undefined);
    };
  }, []);

  function submitToken(cardToken: string) {
    if (!cardToken.trim()) return;

    const payload: QueuedScan = {
      scanId: crypto.randomUUID(),
      cardToken: cardToken.trim(),
      meal: meal === "auto" ? undefined : meal,
      scannedAt: new Date().toISOString(),
      override,
      messId,
    };

    scan.mutate(payload, {
      onError: (error) => {
        if (!error.data) {
          const queue = readQueue();
          queue.push(payload);
          writeQueue(queue);
          setPending(queue.length);
          setNotice(t("scan.networkUnavailable"));
        }
      },
    });
  }

  async function startCamera() {
    setCameraError(null);
    try {
      const { Html5Qrcode } = await import("html5-qrcode");
      const scanner = new Html5Qrcode("mess-qr-reader");
      scannerRef.current = scanner;
      await scanner.start(
        { facingMode: "environment" },
        { fps: 10, qrbox: { width: 250, height: 250 } },
        (decodedText) => {
          void scanner.stop().catch(() => undefined);
          setScanning(false);
          submitToken(decodedText);
        },
        () => undefined,
      );
      setScanning(true);
    } catch (error) {
      setCameraError(error instanceof Error ? error.message : t("scan.cameraError"));
      setScanning(false);
    }
  }

  async function stopCamera() {
    await scannerRef.current?.stop().catch(() => undefined);
    setScanning(false);
  }

  if (me.isLoading) {
    return <main className="mx-auto max-w-4xl px-6 py-12">{t("scan.checkingAccess")}</main>;
  }

  if (me.error && !isSignedOut(me.error)) {
    return <LoadError onRetry={() => void me.refetch()} />;
  }

  if (me.error) {
    return (
      <main className="mx-auto max-w-3xl space-y-6 px-6 py-12">
        <Card>
          <CardHeader>
            <CardTitle>{t("scan.signInRequired")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p>{t("scan.signInStaffNote")}</p>
            <Link className="nb-btn nb-btn--primary" href="/login">
              {t("scan.goToSignIn")}
            </Link>
          </CardContent>
        </Card>
      </main>
    );
  }

  if (!canScan) {
    return (
      <main className="mx-auto max-w-3xl space-y-6 px-6 py-12">
        <Card>
          <CardHeader>
            <CardTitle>{t("scan.accessRequired")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p>{t("scan.accessNote")}</p>
            <Link className="nb-btn nb-btn--secondary" href="/dashboard">
              {t("scan.backToDashboard")}
            </Link>
          </CardContent>
        </Card>
      </main>
    );
  }

  const error = scanError ?? scan.error?.message ?? manualMark.error?.message ?? lookup.error?.message;

  return (
    <main className="mx-auto max-w-4xl space-y-6 px-6 py-12">
      <header className="space-y-2">
        <p className="nb-tag nb-tag--yellow">{t("scan.moduleTag")}</p>
        <h1 className="text-3xl font-bold tracking-tight">{t("scan.title")}</h1>
        <p className="text-sm font-medium text-muted-foreground">
          {t("scan.subtitle")}
        </p>
        <div className="flex flex-wrap gap-3 text-sm">
          <Link className="nb-link" href="/dashboard">
            {t("scan.backToDashboard")}
          </Link>
          <span className={online ? "nb-tag nb-tag--green" : "nb-tag nb-tag--orange"}>
            {online ? t("scan.online") : t("scan.offline")}
          </span>
          <span className="nb-tag">{t("scan.queued", { count: pending })}</span>
        </div>
      </header>

      {isAdmin ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("scan.selectMess")}</CardTitle>
          </CardHeader>
          <CardContent className="text-sm">
            <select
              className="nb-input max-w-md"
              value={selectedMess}
              onChange={(event) => setSelectedMess(event.target.value)}
            >
              <option value="">{t("scan.chooseMess")}</option>
              {(messes.data ?? []).map((mess) => (
                <option key={mess.id} value={mess.id}>
                  {mess.name}
                </option>
              ))}
            </select>
          </CardContent>
        </Card>
      ) : null}

      {notice ? (
        <p className="nb-alert nb-alert--success" role="status">
          {notice}
        </p>
      ) : null}
      {error ? (
        <p className="nb-alert" role="alert">
          {error}
        </p>
      ) : null}
      {cameraError ? (
        <p className="nb-alert" role="alert">
          {cameraError}
        </p>
      ) : null}

      <section className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>{t("scan.scanPhoneQr")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div
              id="mess-qr-reader"
              className="min-h-64 w-full border-4 border-nb-black bg-nb-paper"
            />
            <div className="flex flex-wrap gap-2">
              {!scanning ? (
                <Button type="button" onClick={() => void startCamera()} disabled={isAdmin && !messId}>
                  {t("scan.startCamera")}
                </Button>
              ) : (
                <Button type="button" variant="secondary" onClick={() => void stopCamera()}>
                  {t("scan.stopCamera")}
                </Button>
              )}
            </div>
            <div className="space-y-1 border-t-2 border-nb-black pt-3">
              <Label htmlFor="manual-token">{t("scan.pasteCardCode")}</Label>
              <Input
                id="manual-token"
                placeholder="student-id.signature"
                value={manualToken}
                onChange={(event) => setManualToken(event.target.value)}
              />
              <Button
                type="button"
                variant="secondary"
                disabled={scan.isPending || !manualToken.trim() || (isAdmin && !messId)}
                onClick={() => submitToken(manualToken)}
              >
                {scan.isPending ? t("scan.checking") : t("scan.submitCode")}
              </Button>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t("scan.scanOptions")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="space-y-1">
              <Label htmlFor="scan-meal">{t("scan.meal")}</Label>
              <select
                id="scan-meal"
                className="nb-input"
                value={meal}
                onChange={(event) => setMeal(event.target.value as "auto" | Meal)}
              >
                <option value="auto">{t("scan.autoFromTime")}</option>
                {MEALS.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </div>
            <label className="flex items-center gap-2 font-bold">
              <input
                type="checkbox"
                checked={override}
                onChange={(event) => setOverride(event.target.checked)}
              />
              {t("scan.overrideWarning")}
            </label>
            <Button
              type="button"
              variant="secondary"
              disabled={pending === 0}
              onClick={() => void flushQueue()}
            >
              {t("scan.syncQueuedScans")}
            </Button>
            <p className="text-xs text-muted-foreground">
              {t("scan.offlineNote")}
            </p>
          </CardContent>
        </Card>
      </section>

      {scanResult ? (
        <Card className={scanResult.counted ? "nb-card--paper" : ""}>
          <CardHeader>
            <CardTitle>
              {scanResult.status === "ok" || scanResult.status === "manual"
                ? t("scan.mealRecorded")
                : scanResult.status === "duplicate"
                  ? t("scan.duplicateScan")
                  : t("scan.scanRejected")}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <div className="flex flex-wrap items-center gap-3">
              {scanResult.user.photoUrl ? (
                <img
                  src={scanResult.user.photoUrl}
                  alt={scanResult.user.name}
                  className="h-20 w-20 border-4 border-nb-black object-cover"
                />
              ) : (
                <div className="grid h-20 w-20 place-items-center border-4 border-nb-black bg-nb-paper text-xs">
                  {t("scan.noPhoto")}
                </div>
              )}
              <div>
                <p className="text-xl font-bold">{scanResult.user.name}</p>
                <p className="text-muted-foreground">
                  {scanResult.user.rollNumber ?? t("scan.noRoll")}
                  {scanResult.user.phone ? ` · ${scanResult.user.phone}` : ""}
                </p>
              </div>
              <span
                className={
                  scanResult.counted
                    ? "nb-tag nb-tag--green"
                    : scanResult.status === "duplicate"
                      ? "nb-tag nb-tag--orange"
                      : "nb-tag nb-tag--red"
                }
              >
                {enumLabel(t, scanResult.status)}
              </span>
            </div>
            <p className="font-bold">{scanResult.message}</p>
            <p className="capitalize text-muted-foreground">
              {enumLabel(t, scanResult.meal)} · {formatDateTime(scanResult.scannedAt, locale)}
              {scanResult.mess ? ` · ${scanResult.mess.name}` : ""}
            </p>
            {scanResult.previousScanAt ? (
              <p className="text-muted-foreground">
                {t("scan.previousScan", {
                  date: formatDateTime(scanResult.previousScanAt, locale),
                })}
              </p>
            ) : null}
            {scanResult.replayed ? (
              <p className="nb-tag">{t("scan.replayed")}</p>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>{t("scan.manualLookup")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <div className="flex flex-wrap gap-2">
            <Input
              placeholder={t("scan.lookupPlaceholder")}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              className="max-w-sm"
            />
            <Button
              type="button"
              variant="secondary"
              disabled={query.trim().length < 2}
              onClick={() => setLookupQuery(query.trim())}
            >
              {t("scan.search")}
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            {t("scan.manualNote")}
          </p>

          {lookup.isFetching ? <p>{t("scan.searching")}</p> : null}
          {(lookup.data ?? []).length === 0 && lookupQuery ? (
            <p className="text-muted-foreground">{t("scan.noStudentFound")}</p>
          ) : (
            (lookup.data ?? []).map((row) => (
              <div key={row.studentId} className="space-y-2 border-2 border-nb-black p-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold">
                    {row.name} {row.rollNumber ? `(${row.rollNumber})` : ""}
                  </span>
                  <span className="nb-tag">{row.mess.name}</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {MEALS.map((item) => (
                    <Button
                      key={item}
                      type="button"
                      size="sm"
                      variant="secondary"
                      disabled={manualMark.isPending}
                      onClick={() =>
                        manualMark.mutate({
                          messId,
                          studentId: row.studentId,
                          meal: item,
                        })
                      }
                    >
                      {t("scan.markMeal", { meal: item })}
                    </Button>
                  ))}
                </div>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("scan.guestMealTitle")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <p className="text-xs text-muted-foreground">{t("scan.guestMealNote")}</p>
          <div className="grid gap-2 sm:grid-cols-4">
            <Input
              placeholder={t("scan.guestName")}
              value={guestName}
              onChange={(event) => setGuestName(event.target.value)}
            />
            <Input
              placeholder={t("scan.guestPhone")}
              value={guestPhone}
              onChange={(event) => setGuestPhone(event.target.value)}
            />
            <select
              className="nb-input"
              value={guestType}
              onChange={(event) => setGuestType(event.target.value as "outside" | "student_extra")}
            >
              <option value="outside">{t("scan.guestOutside")}</option>
              <option value="student_extra">{t("scan.guestStudentExtra")}</option>
            </select>
            <Input
              type="number"
              min="0"
              placeholder={t("scan.guestAmount")}
              value={guestAmount}
              onChange={(event) => setGuestAmount(event.target.value)}
            />
          </div>
          <Button
            type="button"
            disabled={!enabled || recordGuestMeal.isPending || guestName.trim().length < 2}
            onClick={() =>
              recordGuestMeal.mutate({
                messId,
                meal: meal === "auto" ? undefined : meal,
                guestName: guestName.trim(),
                guestPhone: guestPhone.trim() || undefined,
                payerType: guestType,
                amount: guestAmount.trim() === "" ? undefined : Number(guestAmount),
              })
            }
          >
            {recordGuestMeal.isPending ? t("scan.recordingGuest") : t("scan.recordGuestMeal")}
          </Button>
          {(guestMeals.data ?? []).length > 0 ? (
            <div className="space-y-1 border-t-2 border-nb-black pt-2">
              {(guestMeals.data ?? []).slice(0, 5).map((row) => (
                <div key={row.id} className="nb-row text-xs">
                  <span>
                    <span className="font-bold">{row.guestName}</span> · {enumLabel(t, row.meal)} ({row.payerType})
                  </span>
                  <span className="font-bold">{formatMoney(row.amount)}</span>
                </div>
              ))}
            </div>
          ) : null}
        </CardContent>
      </Card>
    </main>
  );
}
