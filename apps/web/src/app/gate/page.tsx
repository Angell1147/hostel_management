"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { Html5Qrcode } from "html5-qrcode";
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

function formatDateTime(value: string | Date | null) {
  if (!value) return "-";
  return new Date(value).toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function GateScanner() {
  const utils = trpc.useUtils();
  const [manualToken, setManualToken] = useState("");
  const [scanning, setScanning] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const scannerRef = useRef<Html5Qrcode | null>(null);

  const scan = trpc.security.outpass.scan.useMutation({
    onSuccess: () => {
      setManualToken("");
      utils.security.outpass.register.invalidate();
      utils.security.outpass.overdue.invalidate();
    },
  });

  useEffect(() => {
    return () => {
      void scannerRef.current?.stop().catch(() => undefined);
    };
  }, []);

  function submitToken(token: string) {
    if (!token.trim()) return;
    scan.mutate({ token: token.trim() });
  }

  async function startCamera() {
    setCameraError(null);
    try {
      const { Html5Qrcode } = await import("html5-qrcode");
      const scanner = new Html5Qrcode("gate-qr-reader");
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
      setCameraError(error instanceof Error ? error.message : "Camera could not start");
      setScanning(false);
    }
  }

  async function stopCamera() {
    await scannerRef.current?.stop().catch(() => undefined);
    setScanning(false);
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Outpass gate scanner</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-muted-foreground">
          First scan records OUT, second scan records RETURN. The signed QR is checked server-side.
        </p>
        <div id="gate-qr-reader" className="max-w-sm border-4 border-nb-black bg-white" />
        <div className="flex flex-wrap gap-2">
          {scanning ? (
            <Button type="button" className="nb-btn--red" onClick={() => void stopCamera()}>
              Stop camera
            </Button>
          ) : (
            <Button type="button" className="nb-btn--yellow" onClick={() => void startCamera()}>
              Start camera
            </Button>
          )}
        </div>
        {cameraError ? <p className="nb-alert">{cameraError}</p> : null}
        <div className="space-y-1">
          <Label htmlFor="manualOutpassToken">Manual QR token</Label>
          <Input
            id="manualOutpassToken"
            value={manualToken}
            onChange={(event) => setManualToken(event.target.value)}
            placeholder="Paste signed token if camera is unavailable"
          />
        </div>
        {scan.error ? <p className="nb-alert">{scan.error.message}</p> : null}
        {scan.data ? (
          <div className="border-2 border-nb-black bg-nb-paper p-3 text-sm">
            <p className="text-xl font-bold">{scan.data.message}</p>
            <p className="font-medium">
              {scan.data.outpass.studentName} · {scan.data.outpass.rollNumber}
            </p>
            <p className="text-xs text-muted-foreground">
              {scan.data.zone.code} · {scan.data.outpass.destination} ·{" "}
              {formatDateTime(scan.data.scannedAt)}
            </p>
          </div>
        ) : null}
        <Button
          type="button"
          className="nb-btn--secondary"
          disabled={scan.isPending || !manualToken.trim()}
          onClick={() => submitToken(manualToken)}
        >
          {scan.isPending ? "Recording..." : "Record scan"}
        </Button>
      </CardContent>
    </Card>
  );
}

function VisitorDesk() {
  const utils = trpc.useUtils();
  const zones = trpc.security.visitor.zones.useQuery(undefined, { retry: false });
  const inside = trpc.security.visitor.inside.useQuery(undefined, { retry: false });
  const [zoneId, setZoneId] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [photoUrl, setPhotoUrl] = useState("");
  const [idProofNumber, setIdProofNumber] = useState("");
  const [purpose, setPurpose] = useState("");
  const [hostQuery, setHostQuery] = useState("");
  const [hostStudentId, setHostStudentId] = useState("");
  const [hostLabel, setHostLabel] = useState("");

  const effectiveZoneId = zoneId || zones.data?.[0]?.id || "";
  const hostSearch = trpc.security.visitor.hostSearch.useQuery(
    { query: hostQuery, zoneId: effectiveZoneId || undefined },
    { enabled: hostQuery.trim().length >= 2, retry: false },
  );

  const create = trpc.security.visitor.create.useMutation({
    onSuccess: () => {
      setName("");
      setPhone("");
      setPhotoUrl("");
      setIdProofNumber("");
      setPurpose("");
      setHostQuery("");
      setHostStudentId("");
      setHostLabel("");
      utils.security.visitor.inside.invalidate();
      utils.security.visitor.list.invalidate();
    },
  });
  const checkout = trpc.security.visitor.checkout.useMutation({
    onSuccess: () => {
      utils.security.visitor.inside.invalidate();
      utils.security.visitor.list.invalidate();
    },
  });

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>New visitor entry</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <div className="space-y-1">
            <Label htmlFor="visitorZone">Security zone</Label>
            <select
              id="visitorZone"
              className="nb-input"
              value={effectiveZoneId}
              onChange={(event) => {
                setZoneId(event.target.value);
                setHostStudentId("");
                setHostLabel("");
              }}
            >
              {zones.data?.map((zone) => (
                <option key={zone.id} value={zone.id}>
                  {zone.code} - {zone.name}
                </option>
              ))}
            </select>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="visitorName">Visitor name</Label>
              <Input id="visitorName" value={name} onChange={(event) => setName(event.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="visitorPhone">Phone</Label>
              <Input id="visitorPhone" value={phone} onChange={(event) => setPhone(event.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="visitorId">ID proof number</Label>
              <Input
                id="visitorId"
                value={idProofNumber}
                onChange={(event) => setIdProofNumber(event.target.value)}
                placeholder="Aadhaar / ID"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="visitorPhoto">Photo URL</Label>
              <Input
                id="visitorPhoto"
                value={photoUrl}
                onChange={(event) => setPhotoUrl(event.target.value)}
                placeholder="Optional https://..."
              />
            </div>
          </div>
          <div className="space-y-1">
            <Label htmlFor="visitorHost">Host resident</Label>
            <Input
              id="visitorHost"
              value={hostQuery}
              onChange={(event) => {
                setHostQuery(event.target.value);
                setHostStudentId("");
                setHostLabel("");
              }}
              placeholder="Search name or roll number"
            />
            {hostSearch.data && hostSearch.data.length > 0 ? (
              <div className="max-h-40 space-y-1 overflow-auto">
                {hostSearch.data.map((student) => (
                  <button
                    key={student.studentId}
                    type="button"
                    className="block w-full border-2 border-nb-black bg-white px-2 py-1 text-left text-xs hover:bg-nb-yellow"
                    onClick={() => {
                      setHostStudentId(student.studentId);
                      setHostLabel(`${student.name} · ${student.rollNumber} · ${student.hostelCode}`);
                      setHostQuery(student.name);
                    }}
                  >
                    {student.name} · {student.rollNumber} · {student.hostelCode}
                  </button>
                ))}
              </div>
            ) : null}
            {hostLabel ? <p className="text-xs font-bold">{hostLabel}</p> : null}
          </div>
          <div className="space-y-1">
            <Label htmlFor="visitorPurpose">Purpose</Label>
            <Input
              id="visitorPurpose"
              value={purpose}
              onChange={(event) => setPurpose(event.target.value)}
              placeholder="Optional"
            />
          </div>
          {create.error ? <p className="nb-alert">{create.error.message}</p> : null}
          {zones.error ? <p className="nb-alert">{zones.error.message}</p> : null}
          <Button
            type="button"
            disabled={
              create.isPending ||
              !effectiveZoneId ||
              !name.trim() ||
              !phone.trim() ||
              !idProofNumber.trim()
            }
            onClick={() =>
              create.mutate({
                zoneId: effectiveZoneId,
                name,
                phone,
                photoUrl,
                idProofNumber,
                hostStudentId: hostStudentId || undefined,
                purpose,
              })
            }
          >
            {create.isPending ? "Saving..." : "Log visitor in"}
          </Button>
        </CardContent>
      </Card>

      <Card className="nb-card--paper">
        <CardHeader>
          <CardTitle>Visitors inside</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          {checkout.error ? <p className="nb-alert">{checkout.error.message}</p> : null}
          {inside.data?.length === 0 ? (
            <p className="text-muted-foreground">No visitors inside.</p>
          ) : null}
          {inside.data?.map((visitor) => (
            <div key={visitor.id} className="space-y-1 border-2 border-nb-black bg-white p-2">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-bold">{visitor.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {visitor.zoneCode} · {visitor.idProofNumber} · host{" "}
                    {visitor.hostName ?? "not linked"}
                  </p>
                  <p className="text-xs">In {formatDateTime(visitor.inAt)}</p>
                </div>
                <Button
                  type="button"
                  className="nb-btn--yellow nb-btn--sm"
                  disabled={checkout.isPending}
                  onClick={() => checkout.mutate({ visitorId: visitor.id })}
                >
                  Check out
                </Button>
              </div>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}

function GateRegister() {
  const [date, setDate] = useState(todayClient);
  const [direction, setDirection] = useState<"" | "in" | "out">("");
  const register = trpc.security.outpass.register.useQuery(
    { date, direction: direction || undefined },
    { retry: false },
  );

  return (
    <Card className="nb-card--paper">
      <CardHeader>
        <CardTitle>Gate register</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <Label htmlFor="gateDate">Date</Label>
            <Input
              id="gateDate"
              type="date"
              value={date}
              onChange={(event) => setDate(event.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="gateDirection">Direction</Label>
            <select
              id="gateDirection"
              className="nb-input"
              value={direction}
              onChange={(event) => setDirection(event.target.value as "" | "in" | "out")}
            >
              <option value="">All</option>
              <option value="out">OUT</option>
              <option value="in">RETURN</option>
            </select>
          </div>
        </div>
        {register.error ? <p className="nb-alert">{register.error.message}</p> : null}
        {register.data?.length === 0 ? (
          <p className="text-sm text-muted-foreground">No gate scans for this date.</p>
        ) : null}
        {register.data?.map((log) => (
          <div key={log.id} className="nb-row flex-wrap text-sm">
            <div>
              <p className="font-bold">
                {log.studentName} · {log.rollNumber}
              </p>
              <p className="text-xs text-muted-foreground">
                {log.hostelCode} · {log.destination} · expected {formatDateTime(log.expectedReturnAt)}
              </p>
            </div>
            <div className="text-right">
              <span className={log.direction === "out" ? "nb-tag nb-tag--orange" : "nb-tag nb-tag--green"}>
                {log.direction === "out" ? "OUT" : "RETURN"}
              </span>
              <p className="text-xs">{formatDateTime(log.scannedAt)}</p>
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

export default function GatePage() {
  const me = trpc.auth.me.useQuery(undefined, { retry: false });
  const roles = me.data?.assignments.map((assignment) => assignment.role) ?? [];
  const canScan = roles.includes("watchman") || roles.includes("administrator");
  const canView =
    canScan || roles.includes("warden") || roles.includes("rector");

  if (me.isLoading) {
    return <main className="mx-auto max-w-5xl px-6 py-12">Checking access...</main>;
  }

  if (me.error || !canView) {
    return (
      <main className="mx-auto max-w-3xl space-y-6 px-6 py-12">
        <Card>
          <CardHeader>
            <CardTitle>{me.error ? "Sign in required" : "Gate access required"}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p>Gate operations are limited to Watchmen, Wardens, Rectors and Administrators.</p>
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
        <h1 className="text-3xl font-bold tracking-tight">Gate desk</h1>
        <p className="text-sm font-medium text-muted-foreground">
          Scan outpass QR codes, log visitors and review gate movements.
        </p>
        <div className="flex flex-wrap gap-3 text-sm">
          <Link className="nb-link" href="/dashboard">
            Back to dashboard
          </Link>
          {canScan ? (
            <Link className="nb-link" href="/security">
              Security desk
            </Link>
          ) : null}
          <Link className="nb-link" href="/staff">
            My staff leave
          </Link>
        </div>
      </header>

      {canScan ? (
        <section className="grid gap-4 lg:grid-cols-2">
          <GateScanner />
          <VisitorDesk />
        </section>
      ) : (
        <VisitorDesk />
      )}
      <GateRegister />
    </main>
  );
}
