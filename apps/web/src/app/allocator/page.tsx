"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Button, Card, CardContent, CardHeader, CardTitle, Input, Label } from "@hostel/ui";
import { trpc } from "@/lib/trpc";
import { useLocale } from "@/lib/locale";
import { formatDateTime } from "@/lib/format";
import { LoadError, isSignedOut } from "@/components/load-error";
import { enumLabel, nameWithRoll, rollLabel } from "@/lib/labels";

const STAFF_ROLES = ["allocator", "administrator", "warden", "rector"] as const;

export default function AllocatorPage() {
  const { t, locale } = useLocale();
  const utils = trpc.useUtils();
  const me = trpc.auth.me.useQuery(undefined, { retry: false });
  const roles = me.data?.assignments.map((assignment) => assignment.role) ?? [];
  const canView = STAFF_ROLES.some((role) => roles.includes(role));
  const canManage = roles.includes("allocator") || roles.includes("administrator");

  const verification = trpc.students.verificationQueue.useQuery(undefined, {
    enabled: canManage,
    retry: false,
  });
  const status = trpc.ranklist.status.useQuery(undefined, { enabled: canView, retry: false });
  const quotas = trpc.ranklist.getQuotas.useQuery(undefined, { enabled: canView, retry: false });
  const ranklist = trpc.ranklist.list.useQuery(undefined, { enabled: canView, retry: false });
  const queue = trpc.offers.queue.useQuery(undefined, { enabled: canView, retry: false });
  const pending = trpc.offers.listAll.useQuery(undefined, { enabled: canView, retry: false });
  const chart = trpc.structure.occupancyChart.useQuery(undefined, {
    enabled: canView,
    retry: false,
  });

  const [quotaEnabled, setQuotaEnabled] = useState(true);
  const [quotaPcts, setQuotaPcts] = useState<Record<string, string>>({});
  const [quotaMessage, setQuotaMessage] = useState<string | null>(null);
  const [categoryFilter, setCategoryFilter] = useState("ALL");
  const [poolFilter, setPoolFilter] = useState("ALL");

  const [activeHostelId, setActiveHostelId] = useState<string>("");
  const [selectedAppId, setSelectedAppId] = useState<string | null>(null);
  const [selectedRoom, setSelectedRoom] = useState<{
    id: string;
    number: string;
    hostelId: string;
  } | null>(null);
  const [selectedBeds, setSelectedBeds] = useState<Array<{ id: string; label: string }>>([]);

  useEffect(() => {
    if (!quotas.data) return;
    setQuotaEnabled(quotas.data.enabled);
    const next: Record<string, string> = {};
    for (const cat of quotas.data.categories) {
      next[cat.code] = String(quotas.data.percentages[cat.code] ?? 0);
    }
    setQuotaPcts(next);
  }, [quotas.data]);

  useEffect(() => {
    if (!activeHostelId && chart.data && chart.data.length > 0) {
      setActiveHostelId(chart.data[0]!.id);
    }
  }, [activeHostelId, chart.data]);

  const refresh = () => {
    utils.students.verificationQueue.invalidate();
    utils.ranklist.status.invalidate();
    utils.ranklist.getQuotas.invalidate();
    utils.ranklist.list.invalidate();
    utils.offers.queue.invalidate();
    utils.offers.listAll.invalidate();
    utils.structure.occupancyChart.invalidate();
    utils.students.myProfile.invalidate();
    utils.offers.mine.invalidate();
  };

  const verify = trpc.students.verifyApplication.useMutation({ onSuccess: refresh });
  const generate = trpc.ranklist.generate.useMutation({ onSuccess: refresh });
  const publish = trpc.ranklist.publish.useMutation({ onSuccess: refresh });
  const saveQuotas = trpc.ranklist.setQuotas.useMutation({
    onSuccess: () => {
      setQuotaMessage(t("alloc.quotaSaved"));
      refresh();
    },
  });
  const issue = trpc.offers.issue.useMutation({
    onSuccess: () => {
      setSelectedAppId(null);
      setSelectedRoom(null);
      setSelectedBeds([]);
      refresh();
    },
  });
  const expire = trpc.offers.expireStale.useMutation({ onSuccess: refresh });

  if (me.isLoading) {
    return <main className="mx-auto max-w-5xl px-6 py-12">{t("alloc.checkingAccess")}</main>;
  }

  if (me.error && !isSignedOut(me.error)) {
    return <LoadError onRetry={() => void me.refetch()} />;
  }

  if (me.error) {
    return (
      <main className="mx-auto max-w-5xl space-y-6 px-6 py-12">
        <Card>
          <CardHeader>
            <CardTitle>{t("alloc.signInRequired")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <p>{t("alloc.signInStaff")}</p>
            <Link className="nb-btn nb-btn--primary" href="/login">
              {t("alloc.goToSignIn")}
            </Link>
          </CardContent>
        </Card>
      </main>
    );
  }

  if (!canView) {
    return (
      <main className="mx-auto max-w-5xl space-y-6 px-6 py-12">
        <Card>
          <CardHeader>
            <CardTitle>{t("alloc.staffAccessRequired")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <p>{t("alloc.staffAccessBody")}</p>
            <Link className="nb-btn nb-btn--secondary" href="/dashboard">
              {t("alloc.backToDashboard")}
            </Link>
          </CardContent>
        </Card>
      </main>
    );
  }

  const mutationError =
    verify.error ??
    generate.error ??
    publish.error ??
    saveQuotas.error ??
    issue.error ??
    expire.error;

  const selectedApplicant =
    queue.data?.find((row) => row.applicationId === selectedAppId) ?? null;

  const activeHostel =
    chart.data?.find((hostel) => hostel.id === activeHostelId) ?? chart.data?.[0] ?? null;

  const filteredRanklist = (ranklist.data ?? []).filter(
    (entry) =>
      (categoryFilter === "ALL" || entry.categoryCode === categoryFilter) &&
      (poolFilter === "ALL" ||
        (poolFilter === "LADIES" && entry.gender === "female") ||
        (poolFilter === "GENERAL" && entry.gender === "male")),
  );

  const filteredQueue = (queue.data ?? []).filter(
    (row) =>
      (categoryFilter === "ALL" || row.categoryCode === categoryFilter) &&
      (poolFilter === "ALL" ||
        (poolFilter === "LADIES" && row.gender === "female") ||
        (poolFilter === "GENERAL" && row.gender === "male")),
  );

  function toggleBed(
    hostel: NonNullable<typeof activeHostel>,
    room: NonNullable<typeof activeHostel>["floors"][number]["rooms"][number],
    bed: { id: string; label: string; status: "free" | "occupied" | "offered" },
  ) {
    if (bed.status !== "free") return;

    const needed = selectedApplicant?.groupSize ?? 1;
    if (selectedRoom?.id !== room.id) {
      setSelectedRoom({ id: room.id, number: room.number, hostelId: hostel.id });
      setSelectedBeds([{ id: bed.id, label: bed.label }]);
      return;
    }

    const exists = selectedBeds.some((b) => b.id === bed.id);
    if (exists) {
      const next = selectedBeds.filter((b) => b.id !== bed.id);
      setSelectedBeds(next);
      if (next.length === 0) setSelectedRoom(null);
      return;
    }

    if (needed === 1) {
      setSelectedBeds([{ id: bed.id, label: bed.label }]);
    } else if (selectedBeds.length < needed) {
      setSelectedBeds([...selectedBeds, { id: bed.id, label: bed.label }]);
    } else {
      setSelectedBeds([...selectedBeds.slice(1), { id: bed.id, label: bed.label }]);
    }
  }

  return (
    <main className="mx-auto max-w-6xl space-y-6 px-6 py-12">
      <header className="space-y-2">
        <p className="nb-tag nb-tag--yellow">{t("alloc.tag")}</p>
        <h1 className="text-3xl font-bold tracking-tight">{t("alloc.title")}</h1>
        <p className="text-sm font-medium text-muted-foreground">{t("alloc.subtitle")}</p>
        <div className="flex flex-wrap gap-3 text-sm">
          {canManage ? (
            <Link className="nb-link" href="/allocator/import">
              {t("alloc.importResidents")}
            </Link>
          ) : null}
          {canManage ? (
            <Link className="nb-link" href="/allocator/reallotment">
              {t("alloc.yearEndReallotment")}
            </Link>
          ) : null}
          <Link className="nb-link" href="/dashboard">
            {t("alloc.backToDashboard")}
          </Link>
        </div>
      </header>

      {mutationError ? (
        <p className="nb-alert" role="alert">
          {mutationError.message}
        </p>
      ) : null}
      {quotaMessage ? (
        <p className="nb-alert nb-alert--success" role="status">
          {quotaMessage}
        </p>
      ) : null}

      {canManage ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("alloc.verificationQueue")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {verification.isLoading ? <p className="text-sm">{t("alloc.loading")}</p> : null}
            {verification.error ? (
              <p className="nb-alert" role="alert">
                {verification.error.message}
              </p>
            ) : null}
            {verification.data && verification.data.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("alloc.noApplications")}</p>
            ) : null}
            {verification.data?.map((row) => (
              <div key={row.id} className="space-y-2 border-2 border-nb-black p-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-bold">
                    {row.student.name} - {rollLabel(t, row.student.rollNumber)}
                  </p>
                  <span className="nb-tag">{enumLabel(t, row.status)}</span>
                </div>
                <p className="text-muted-foreground">
                  {t("alloc.studentDetail", {
                    branch: row.student.branch,
                    year: row.student.studyYear,
                  })}
                  {row.student.isDsy ? " - DSY" : ""} - {row.student.gender}
                </p>
                <ul className="space-y-1">
                  {row.documents.length === 0 ? (
                    <li className="text-muted-foreground">{t("alloc.noDocuments")}</li>
                  ) : (
                    row.documents.map((document) => (
                      <li key={document.id} className="flex flex-wrap items-center gap-2">
                        <span className="capitalize">{enumLabel(t, document.type)}</span>
                        {document.verified ? (
                          <span className="nb-tag nb-tag--green">{t("alloc.verified")}</span>
                        ) : (
                          <span className="nb-tag">{t("alloc.pending")}</span>
                        )}
                        <a className="nb-link" href={document.fileUrl} target="_blank" rel="noreferrer">
                          {t("alloc.openDocument")}
                        </a>
                      </li>
                    ))
                  )}
                </ul>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    disabled={verify.isPending}
                    onClick={() => verify.mutate({ applicationId: row.id, approved: true })}
                  >
                    {t("alloc.approve")}
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={verify.isPending}
                    onClick={() => verify.mutate({ applicationId: row.id, approved: false })}
                  >
                    {t("alloc.reject")}
                  </Button>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>{t("alloc.quotaTitle")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <label className="flex items-center gap-2 font-bold">
            <input
              type="checkbox"
              checked={quotaEnabled}
              disabled={!canManage}
              onChange={(event) => setQuotaEnabled(event.target.checked)}
            />
            {t("alloc.quotaEnabled")}
          </label>
          <p className="text-xs text-muted-foreground">{t("alloc.quotaNote")}</p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-6">
            {(quotas.data?.categories ?? []).map((cat) => (
              <div key={cat.id} className="space-y-1 border-2 border-nb-black/30 p-2">
                <Label htmlFor={`quota-${cat.code}`}>
                  {cat.name} ({cat.code}) %
                </Label>
                <Input
                  id={`quota-${cat.code}`}
                  type="number"
                  min="0"
                  max="100"
                  disabled={!canManage}
                  value={quotaPcts[cat.code] ?? "0"}
                  onChange={(event) =>
                    setQuotaPcts((curr) => ({ ...curr, [cat.code]: event.target.value }))
                  }
                />
                <p className="text-[11px] text-muted-foreground">
                  {cat.hasLadiesSplit ? t("alloc.poolLadiesGeneral") : t("alloc.poolCombined")}
                </p>
              </div>
            ))}
          </div>
          {canManage ? (
            <Button
              type="button"
              size="sm"
              disabled={saveQuotas.isPending}
              onClick={() => {
                setQuotaMessage(null);
                const percentages: Record<string, number> = {};
                for (const [k, v] of Object.entries(quotaPcts)) {
                  const n = Number(v);
                  if (Number.isFinite(n) && n > 0) percentages[k] = n;
                }
                saveQuotas.mutate({ enabled: quotaEnabled, percentages });
              }}
            >
              {saveQuotas.isPending ? t("alloc.quotaSaving") : t("alloc.quotaSave")}
            </Button>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
          <CardTitle>{t("alloc.ranklist")}</CardTitle>
          <div className="flex flex-wrap gap-2">
            <select
              className="nb-input w-auto text-sm"
              value={poolFilter}
              onChange={(event) => setPoolFilter(event.target.value)}
              aria-label={t("alloc.allPools")}
            >
              <option value="ALL">{t("alloc.allPools")}</option>
              <option value="LADIES">{t("alloc.ladiesPool")}</option>
              <option value="GENERAL">{t("alloc.generalPool")}</option>
            </select>
            <select
              className="nb-input w-auto text-sm"
              value={categoryFilter}
              onChange={(event) => setCategoryFilter(event.target.value)}
              aria-label={t("alloc.category")}
            >
              <option value="ALL">{t("alloc.allCategories")}</option>
              {(quotas.data?.categories ?? []).map((cat) => (
                <option key={cat.id} value={cat.code}>
                  {cat.name} ({cat.code})
                </option>
              ))}
            </select>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          {status.data ? (
            <p className="text-sm">
              {t("alloc.ranklistStatus", {
                year: status.data.year.label,
                verified: status.data.verified,
                generated: status.data.generated,
                published: status.data.published,
              })}
            </p>
          ) : null}
          {status.error ? (
            <p className="nb-alert" role="alert">
              {status.error.message}
            </p>
          ) : null}

          {canManage ? (
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                disabled={generate.isPending}
                onClick={() => generate.mutate()}
              >
                {generate.isPending ? t("alloc.generating") : t("alloc.generateRanklist")}
              </Button>
              <Button
                type="button"
                variant="secondary"
                disabled={publish.isPending}
                onClick={() => publish.mutate()}
              >
                {publish.isPending ? t("alloc.publishing") : t("alloc.publishRanklist")}
              </Button>
            </div>
          ) : null}

          {ranklist.error ? (
            <p className="nb-alert" role="alert">
              {ranklist.error.message}
            </p>
          ) : null}

          {filteredRanklist.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b-2 border-nb-black">
                    <th className="py-1 pr-2">{t("alloc.rank")}</th>
                    <th className="py-1 pr-2">{t("alloc.name")}</th>
                    <th className="py-1 pr-2">{t("alloc.roll")}</th>
                    <th className="py-1 pr-2">{t("alloc.score")}</th>
                    <th className="py-1 pr-2">{t("alloc.category")}</th>
                    <th className="py-1 pr-2">{t("alloc.quotaSeat")}</th>
                    <th className="py-1 pr-2">{t("alloc.status")}</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRanklist.slice(0, 40).map((entry) => (
                    <tr key={entry.applicationId} className="border-b border-nb-black/20">
                      <td className="py-1 pr-2 font-bold">{entry.rank}</td>
                      <td className="py-1 pr-2">{entry.name}</td>
                      <td className="py-1 pr-2">{rollLabel(t, entry.rollNumber)}</td>
                      <td className="py-1 pr-2">
                        {entry.score} <span className="text-xs text-muted-foreground">({entry.prioritySource})</span>
                      </td>
                      <td className="py-1 pr-2">
                        <span className="nb-tag">{entry.categoryCode}</span>
                      </td>
                      <td className="py-1 pr-2">
                        <span
                          className={
                            entry.quotaBucket === "WAITLIST"
                              ? "nb-tag nb-tag--orange"
                              : "nb-tag nb-tag--yellow"
                          }
                        >
                          {entry.quotaBucket}
                        </span>
                      </td>
                      <td className="py-1 pr-2">
                        {enumLabel(t, entry.status)}
                        {entry.published ? "" : ` ${t("alloc.preview")}`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("alloc.offerQueue")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-muted-foreground">{t("alloc.offerQueueBody")}</p>
          {queue.error ? (
            <p className="nb-alert" role="alert">
              {queue.error.message}
            </p>
          ) : null}
          {filteredQueue.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("alloc.noOfferQueue")}</p>
          ) : null}
          {filteredQueue.map((row) => {
            const isPicked = selectedAppId === row.applicationId;
            const exactReady =
              isPicked &&
              selectedRoom &&
              selectedBeds.length === row.groupSize &&
              activeHostel?.type === (row.gender === "female" ? "girls" : "boys");

            return (
              <div
                key={row.applicationId}
                className={`flex flex-wrap items-center justify-between gap-2 border-2 border-nb-black p-3 text-sm ${
                  isPicked ? "bg-nb-yellow/40" : ""
                }`}
              >
                <div className="space-y-1">
                  <p>
                    <span className="font-bold">#{row.rank}</span>{" "}
                    {t("alloc.offerMeta", {
                      name: row.name,
                      roll: rollLabel(t, row.rollNumber),
                      branch: row.branch,
                      year: row.studyYear,
                      score: `${row.score} (${row.prioritySource})`,
                    })}
                  </p>
                  <div className="flex flex-wrap gap-2 text-xs">
                    <span className="nb-tag">{row.gender}</span>
                    <span className="nb-tag">{row.categoryCode}</span>
                    <span className="nb-tag nb-tag--yellow">Quota: {row.quotaBucket}</span>
                    {row.groupSize > 1 ? (
                      <span className="nb-tag">Group: {row.groupSize}</span>
                    ) : null}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant={isPicked ? "default" : "secondary"}
                    onClick={() => {
                      if (isPicked) {
                        setSelectedAppId(null);
                        setSelectedRoom(null);
                        setSelectedBeds([]);
                      } else {
                        setSelectedAppId(row.applicationId);
                        setSelectedRoom(null);
                        setSelectedBeds([]);
                        const expectedType = row.gender === "female" ? "girls" : "boys";
                        const matching = chart.data?.find((h) => h.type === expectedType);
                        if (matching) setActiveHostelId(matching.id);
                      }
                    }}
                  >
                    {isPicked ? t("alloc.clearSelection") : t("alloc.pickRoom")}
                  </Button>
                  {exactReady && selectedRoom ? (
                    <Button
                      type="button"
                      size="sm"
                      disabled={issue.isPending}
                      onClick={() =>
                        issue.mutate({
                          applicationId: row.applicationId,
                          roomId: selectedRoom.id,
                          bedIds: selectedBeds.map((b) => b.id),
                        })
                      }
                    >
                      {t("alloc.issueSelectedBed", {
                        room: selectedRoom.number,
                        beds: selectedBeds.map((b) => b.label).join("+"),
                      })}
                    </Button>
                  ) : null}
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={issue.isPending}
                    onClick={() => issue.mutate({ applicationId: row.applicationId })}
                  >
                    {issue.isPending ? t("alloc.issuing") : t("alloc.autoAllot")}
                  </Button>
                </div>
              </div>
            );
          })}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("alloc.roomChartTitle")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4 text-sm">
          <p className="text-muted-foreground">{t("alloc.roomChartNote")}</p>

          <div className="flex flex-wrap items-center gap-3 text-xs font-bold">
            <span className="border-2 border-nb-black bg-white px-2 py-1">
              {t("alloc.legendFree")}
            </span>
            <span className="border-2 border-nb-black bg-nb-yellow px-2 py-1">
              {t("alloc.legendOffered")}
            </span>
            <span className="border-2 border-nb-black bg-nb-black px-2 py-1 text-white">
              {t("alloc.legendOccupied")}
            </span>
          </div>

          {selectedApplicant ? (
            <div className="flex flex-wrap items-center justify-between gap-2 border-2 border-nb-black bg-nb-yellow p-3 font-bold">
              <span>
                {t("alloc.allottingFor", {
                  rank: selectedApplicant.rank,
                  name: selectedApplicant.name,
                  roll: rollLabel(t, selectedApplicant.rollNumber),
                  gender: selectedApplicant.gender,
                  beds: selectedApplicant.groupSize,
                })}
                {selectedRoom && selectedBeds.length > 0
                  ? ` → Room ${selectedRoom.number} (${selectedBeds.map((b) => b.label).join(", ")})`
                  : ""}
              </span>
              <div className="flex flex-wrap gap-2">
                {selectedRoom &&
                selectedBeds.length === selectedApplicant.groupSize &&
                activeHostel?.type ===
                  (selectedApplicant.gender === "female" ? "girls" : "boys") ? (
                  <Button
                    type="button"
                    size="sm"
                    disabled={issue.isPending}
                    onClick={() =>
                      issue.mutate({
                        applicationId: selectedApplicant.applicationId,
                        roomId: selectedRoom.id,
                        bedIds: selectedBeds.map((b) => b.id),
                      })
                    }
                  >
                    {t("alloc.issueSelectedBed", {
                      room: selectedRoom.number,
                      beds: selectedBeds.map((b) => b.label).join("+"),
                    })}
                  </Button>
                ) : null}
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setSelectedAppId(null);
                    setSelectedRoom(null);
                    setSelectedBeds([]);
                  }}
                >
                  {t("alloc.clearSelection")}
                </Button>
              </div>
            </div>
          ) : null}

          <div className="flex flex-wrap gap-2">
            {(chart.data ?? []).map((hostel) => (
              <Button
                key={hostel.id}
                type="button"
                size="sm"
                variant={activeHostel?.id === hostel.id ? "default" : "secondary"}
                onClick={() => {
                  setActiveHostelId(hostel.id);
                  setSelectedRoom(null);
                  setSelectedBeds([]);
                }}
              >
                {hostel.name} · {enumLabel(t, hostel.type)}
              </Button>
            ))}
          </div>

          {chart.isLoading ? <p>{t("alloc.loading")}</p> : null}

          {activeHostel ? (
            <div className="space-y-4">
              {activeHostel.floors.map((floor) => (
                <div key={floor.id} className="space-y-2 border-2 border-nb-black p-3">
                  <h3 className="font-bold">{t("alloc.floorLabel", { number: floor.number })}</h3>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 md:grid-cols-5">
                    {floor.rooms.map((room) => {
                      const roomFull = room.freeCount === 0;
                      const isRoomSelected = selectedRoom?.id === room.id;
                      return (
                        <div
                          key={room.id}
                          className={`space-y-2 border-2 border-nb-black p-2 ${
                            roomFull
                              ? "bg-black/10 opacity-75"
                              : isRoomSelected
                                ? "bg-nb-yellow/40"
                                : "bg-white"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1 text-xs font-bold">
                            <span>{t("alloc.roomLabel", { number: room.number })}</span>
                            <span className={roomFull ? "text-red-700" : "text-muted-foreground"}>
                              {t("alloc.freeCount", {
                                free: room.freeCount,
                                total: room.beds.length,
                              })}
                            </span>
                          </div>
                          <div className="grid grid-cols-2 gap-1">
                            {room.beds.map((bed) => {
                              const picked = selectedBeds.some((b) => b.id === bed.id);
                              const blocked = bed.status !== "free";
                              return (
                                <button
                                  key={bed.id}
                                  type="button"
                                  disabled={blocked}
                                  title={
                                    bed.occupant
                                      ? `${bed.label}: ${nameWithRoll(bed.occupant.name, bed.occupant.rollNumber)}`
                                      : `${bed.label}: Free`
                                  }
                                  onClick={() => toggleBed(activeHostel, room, bed)}
                                  className={`border-2 border-nb-black px-1.5 py-1 text-xs font-bold transition-colors ${
                                    bed.status === "occupied"
                                      ? "cursor-not-allowed bg-nb-black text-white line-through"
                                      : bed.status === "offered"
                                        ? "cursor-not-allowed bg-nb-yellow text-nb-black opacity-75"
                                        : picked
                                          ? "bg-nb-yellow ring-2 ring-nb-black"
                                          : "bg-white hover:bg-nb-yellow/50"
                                  }`}
                                >
                                  {bed.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("alloc.pendingOffers")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <Button
            type="button"
            variant="secondary"
            disabled={expire.isPending}
            onClick={() => expire.mutate()}
          >
            {expire.isPending ? t("alloc.expiring") : t("alloc.expireStale")}
          </Button>
          {pending.error ? (
            <p className="nb-alert" role="alert">
              {pending.error.message}
            </p>
          ) : null}
          {pending.data && pending.data.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("alloc.noPendingOffers")}</p>
          ) : null}
          {pending.data?.map((offer) => (
            <div key={offer.id} className="nb-row text-sm">
              <span>
                {t("alloc.pendingOfferMeta", {
                  name: offer.name,
                  roll: rollLabel(t, offer.rollNumber),
                  hostel: offer.hostel.name,
                  room: offer.room.number,
                  bed: offer.bed.label,
                })}
              </span>
              <span className="text-muted-foreground">
                {t("alloc.expires", { date: formatDateTime(offer.expiresAt, locale) })}
              </span>
            </div>
          ))}
        </CardContent>
      </Card>
    </main>
  );
}
