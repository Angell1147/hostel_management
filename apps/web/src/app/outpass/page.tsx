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
import { useLocale } from "@/lib/locale";
import { formatDateTime } from "@/lib/format";
import { enumLabel, placeLabel } from "@/lib/labels";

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
  const { t, locale } = useLocale();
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
      setMessage(t("pass.submitted"));
      setDestination("");
      setPlaceOfStay("");
      setReason("");
      utils.security.outpass.mine.invalidate();
    },
  });

  if (mine.isLoading || me.isLoading) {
    return (
      <main className="mx-auto max-w-5xl px-6 py-12">{t("pass.loading")}</main>
    );
  }

  if (mine.error) {
    const unauthorized = mine.error.data?.code === "UNAUTHORIZED";
    return (
      <main className="mx-auto max-w-3xl space-y-6 px-6 py-12">
        <Card>
          <CardHeader>
            <CardTitle>
              {unauthorized ? t("shared.signInRequired") : t("pass.couldNotLoad")}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <p>
              {unauthorized
                ? t("pass.signInToRequest")
                : mine.error.message}
            </p>
            <Link className="nb-btn nb-btn--primary" href={unauthorized ? "/login" : "/dashboard"}>
              {unauthorized ? t("shared.goToSignIn") : t("shared.backToDashboard")}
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
        <p className="nb-tag nb-tag--yellow">{t("pass.tag")}</p>
        <h1 className="text-3xl font-bold tracking-tight">{t("pass.title")}</h1>
        <p className="text-sm font-medium text-muted-foreground">{t("pass.subtitle")}</p>
        <div className="flex flex-wrap gap-3 text-sm">
          <Link className="nb-link" href="/dashboard">
            {t("shared.backToDashboard")}
          </Link>
          {roles.includes("warden") || roles.includes("rector") || roles.includes("administrator") ? (
            <Link className="nb-link" href="/security">
              {t("pass.securityDesk")}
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
            <CardTitle>{t("pass.curfew")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 text-sm">
            <p className="text-2xl font-bold">{data.curfew.curfewTime}</p>
            <p className="font-medium">
              {data.curfew.isWeekend ? t("pass.weekend") : t("pass.weekday")} ({data.curfew.day})
            </p>
            <p className={data.curfew.afterCurfew ? "nb-tag nb-tag--red" : "nb-tag nb-tag--green"}>
              {data.curfew.afterCurfew ? t("pass.afterCurfew") : t("pass.insideCurfew")}
            </p>
          </CardContent>
        </Card>
        <Card className="nb-card--paper">
          <CardHeader>
            <CardTitle>{t("pass.lastGateReturn")}</CardTitle>
          </CardHeader>
          <CardContent className="text-sm">
            <p className="font-bold">{formatDateTime(data.lastReturnAt, locale, true)}</p>
            <p className="text-muted-foreground">{t("pass.latestReturn")}</p>
          </CardContent>
        </Card>
        <Card className="nb-card--paper">
          <CardHeader>
            <CardTitle>{t("shared.hostel")}</CardTitle>
          </CardHeader>
          <CardContent className="text-sm">
            <p className="font-bold">
              {data.hostel ? placeLabel(data.hostel.hostelName, data.hostel.hostelCode) : t("pass.noActiveAllocation")}
            </p>
            <p className="text-muted-foreground">
              {data.active ? t("pass.activePass", { status: enumLabel(t, data.active.status) }) : t("pass.noActiveOutpass")}
            </p>
          </CardContent>
        </Card>
      </section>

      {isStaffOnly ? (
        <p className="nb-alert">{t("pass.staffNoRequest")}</p>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>{t("pass.newRequest")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="destination">{t("pass.destination")}</Label>
                <Input
                  id="destination"
                  value={destination}
                  onChange={(event) => setDestination(event.target.value)}
                  placeholder={t("pass.destinationPlaceholder")}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="placeOfStay">{t("pass.placeOfStay")}</Label>
                <Input
                  id="placeOfStay"
                  value={placeOfStay}
                  onChange={(event) => setPlaceOfStay(event.target.value)}
                  placeholder={t("pass.placeOfStayPlaceholder")}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="guardianName">{t("pass.guardianName")}</Label>
                <Input
                  id="guardianName"
                  value={guardianName}
                  onChange={(event) => setGuardianName(event.target.value)}
                  placeholder={data.guardian?.name ?? t("pass.guardianName")}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="guardianPhone">{t("pass.guardianPhone")}</Label>
                <Input
                  id="guardianPhone"
                  value={guardianPhone}
                  onChange={(event) => setGuardianPhone(event.target.value)}
                  placeholder={data.guardian?.phone1 ?? t("pass.guardianPhonePlaceholder")}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="leaveAt">{t("pass.leaveAt")}</Label>
                <Input
                  id="leaveAt"
                  type="datetime-local"
                  value={leaveAt}
                  onChange={(event) => setLeaveAt(event.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="expectedReturnAt">{t("pass.expectedReturn")}</Label>
                <Input
                  id="expectedReturnAt"
                  type="datetime-local"
                  value={expectedReturnAt}
                  onChange={(event) => setExpectedReturnAt(event.target.value)}
                />
              </div>
              <div className="space-y-1 sm:col-span-2">
                <Label htmlFor="reason">{t("shared.reason")}</Label>
                <textarea
                  id="reason"
                  className="nb-input min-h-24"
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  placeholder={t("pass.reasonPlaceholder")}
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
              {create.isPending ? t("shared.submitting") : t("pass.requestOutpass")}
            </Button>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>{t("pass.myOutpasses")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {data.passes.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("pass.noneYet")}</p>
          ) : (
            data.passes.map((pass) => (
              <div key={pass.id} className="border-2 border-nb-black bg-white p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={statusClass(pass.status)}>{enumLabel(t, pass.status)}</span>
                      <span className="text-sm font-bold">{pass.destination}</span>
                    </div>
                    <p className="text-sm">{pass.reason}</p>
                    <p className="text-xs font-medium text-muted-foreground">
                      {t("pass.leaveReturn", {
                        leaveTime: formatDateTime(pass.leaveAt, locale),
                        returnTime: formatDateTime(pass.expectedReturnAt, locale),
                      })}
                    </p>
                    <p className="text-xs font-medium text-muted-foreground">
                      {t("pass.stayGuardian", {
                        place: pass.placeOfStay,
                        name: pass.guardianName,
                        phone: pass.guardianPhone,
                      })}
                    </p>
                    {pass.decisionRemark ? (
                      <p className="text-xs font-bold">
                        {t("pass.remark", { remark: pass.decisionRemark })}
                      </p>
                    ) : null}
                  </div>
                  {pass.qrToken ? (
                    <div className="flex flex-col items-center gap-2">
                      <QrImage value={pass.qrToken} size={170} label={t("pass.qrLabel")} />
                      {/* Fallback for a broken camera at the gate; hidden by default. */}
                      <details className="max-w-44 text-center text-xs">
                        <summary className="cursor-pointer font-bold">{t("pass.showCode")}</summary>
                        <p className="mt-1 select-all break-all text-[10px] text-muted-foreground">
                          {pass.qrToken}
                        </p>
                      </details>
                    </div>
                  ) : pass.status === "pending" ? (
                    <p className="text-xs text-muted-foreground">{t("pass.qrAfterApproval")}</p>
                  ) : null}
                </div>
                {pass.gates.length > 0 ? (
                  <ul className="mt-3 space-y-1 border-t-2 border-nb-black pt-2 text-xs">
                    {[...pass.gates]
                      .sort((a, b) => new Date(a.scannedAt).getTime() - new Date(b.scannedAt).getTime())
                      .map((gate) => (
                      <li key={gate.id} className="flex justify-between gap-2">
                        <span className="font-bold uppercase">{enumLabel(t, gate.direction)}</span>
                        <span className="text-muted-foreground">
                          {formatDateTime(gate.scannedAt, locale, true)}
                        </span>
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
