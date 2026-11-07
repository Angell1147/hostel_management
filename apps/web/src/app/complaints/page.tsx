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
import {
  AttachmentEditor,
  type AttachmentDraft,
} from "@/components/attachment-editor";
import { trpc } from "@/lib/trpc";

const CATEGORIES = ["mess", "hygiene", "discipline", "maintenance", "other"] as const;
const STATUSES = ["open", "in_progress", "resolved", "closed", "spam"] as const;
const STAFF_ROLES = ["warden", "rector", "mess_manager", "administrator"];
type Category = (typeof CATEGORIES)[number];
type Status = (typeof STATUSES)[number];
type SavedTracker = { code: string; category: string; date: string };

const STATUS_CLASS: Record<string, string> = {
  open: "nb-tag nb-tag--yellow",
  in_progress: "nb-tag nb-tag--orange",
  resolved: "nb-tag nb-tag--green",
  closed: "nb-tag",
  spam: "nb-tag nb-tag--red",
};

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

export default function ComplaintsPage() {
  const utils = trpc.useUtils();
  const me = trpc.auth.me.useQuery(undefined, { retry: false });
  const roles = me.data?.assignments.map((assignment) => assignment.role) ?? [];
  const isStudent = roles.includes("student");
  const isStaff = roles.some((role) => STAFF_ROLES.includes(role));

  const [deviceId, setDeviceId] = useState("");
  const [saved, setSaved] = useState<SavedTracker[]>([]);
  const [category, setCategory] = useState<Category>("mess");
  const [body, setBody] = useState("");
  const [attachments, setAttachments] = useState<AttachmentDraft[]>([]);
  const [studentMessage, setStudentMessage] = useState<string | null>(null);
  const [trackCode, setTrackCode] = useState("");

  const [categoryFilter, setCategoryFilter] = useState<Category | "">("");
  const [statusFilter, setStatusFilter] = useState<Status | "">("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [replyBody, setReplyBody] = useState("");
  const [nextStatus, setNextStatus] = useState<Status>("in_progress");
  const [closeReason, setCloseReason] = useState("");

  useEffect(() => {
    let currentDevice = localStorage.getItem("hostel-device-id");
    if (!currentDevice) {
      currentDevice = crypto.randomUUID();
      localStorage.setItem("hostel-device-id", currentDevice);
    }
    setDeviceId(currentDevice);

    const stored = localStorage.getItem("complaint-trackers");
    if (stored) {
      try {
        setSaved(JSON.parse(stored) as SavedTracker[]);
      } catch {
        localStorage.removeItem("complaint-trackers");
      }
    }
  }, []);

  const track = trpc.complaints.track.useQuery(
    { code: trackCode },
    { enabled: trackCode.trim().length >= 6, retry: false },
  );
  const create = trpc.complaints.create.useMutation({
    onSuccess: (data) => {
      setStudentMessage(data.message);
      setBody("");
      setAttachments([]);
      setTrackCode(data.code);
      setSaved((current) => {
        const next = [
          { code: data.code, category, date: new Date().toISOString() },
          ...current,
        ].slice(0, 20);
        localStorage.setItem("complaint-trackers", JSON.stringify(next));
        return next;
      });
      utils.complaints.track.invalidate({ code: data.code });
    },
  });

  const list = trpc.complaints.list.useQuery(
    {
      category: categoryFilter || undefined,
      status: statusFilter || undefined,
      fromDate: fromDate || undefined,
      toDate: toDate || undefined,
    },
    { enabled: isStaff, retry: false },
  );
  const detail = trpc.complaints.detail.useQuery(
    { complaintId: selectedId ?? "00000000-0000-0000-0000-000000000000" },
    { enabled: Boolean(selectedId), retry: false },
  );
  const reply = trpc.complaints.reply.useMutation({
    onSuccess: () => {
      setReplyBody("");
      utils.complaints.list.invalidate();
      utils.complaints.detail.invalidate();
    },
  });
  const updateStatus = trpc.complaints.updateStatus.useMutation({
    onSuccess: () => {
      setCloseReason("");
      utils.complaints.list.invalidate();
      utils.complaints.detail.invalidate();
    },
  });

  if (me.isLoading) {
    return <main className="mx-auto max-w-6xl px-6 py-12">Loading complaints...</main>;
  }

  if (me.error) {
    return (
      <main className="mx-auto max-w-3xl space-y-6 px-6 py-12">
        <Card>
          <CardHeader>
            <CardTitle>Sign in required</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <p>Sign in to submit or manage complaints.</p>
            <Link className="nb-btn nb-btn--primary" href="/login">
              Go to sign in
            </Link>
          </CardContent>
        </Card>
      </main>
    );
  }

  function saveComplaint() {
    create.mutate({
      category,
      body,
      deviceId: deviceId || undefined,
      attachments: attachments
        .filter((attachment) => attachment.fileUrl.trim())
        .map((attachment) => ({
          ...attachment,
          sizeBytes: Math.max(1, attachment.sizeBytes),
        })),
    });
  }

  function selectComplaint(id: string) {
    setSelectedId(id);
    setReplyBody("");
    setNextStatus("in_progress");
    setCloseReason("");
  }

  const selected = detail.data;
  const complaintError = create.error ?? reply.error ?? updateStatus.error;
  const tracked = track.data;

  return (
    <main className="mx-auto max-w-6xl space-y-6 px-6 py-12">
      <header className="space-y-2">
        <p className="nb-tag nb-tag--yellow">M5 - Complaints & feedback</p>
        <h1 className="text-3xl font-bold tracking-tight">Complaints desk</h1>
        <p className="text-sm font-medium text-muted-foreground">
          Anonymous complaints, identified maintenance requests, staff replies and tracking codes.
        </p>
        <div className="flex flex-wrap gap-3 text-sm">
          <Link className="nb-link" href="/dashboard">
            Back to dashboard
          </Link>
          <Link className="nb-link" href="/feedback">
            Food & service feedback
          </Link>
          <Link className="nb-link" href="/notices">
            Notice board
          </Link>
        </div>
      </header>

      {studentMessage ? (
        <p className="nb-alert nb-alert--success" role="status">
          {studentMessage}
        </p>
      ) : null}
      {complaintError ? <p className="nb-alert">{complaintError.message}</p> : null}

      {!isStudent && !isStaff ? (
        <p className="nb-alert">Your account has no complaint or feedback access yet.</p>
      ) : null}

      {isStudent ? (
        <Card>
          <CardHeader>
            <CardTitle>Submit a complaint</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="complaintCategory">Category</Label>
                <select
                  id="complaintCategory"
                  className="nb-input"
                  value={category}
                  onChange={(event) => setCategory(event.target.value as Category)}
                >
                  {CATEGORIES.map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="complaintBody">What happened?</Label>
                <textarea
                  id="complaintBody"
                  className="nb-input min-h-24"
                  value={body}
                  onChange={(event) => setBody(event.target.value)}
                  placeholder="At least 20 characters"
                />
                <p className="text-xs text-muted-foreground">{body.trim().length}/2000</p>
              </div>
            </div>
            {category === "maintenance" ? (
              <p className="nb-alert">
                Maintenance complaints are identified and include your active room so staff can
                reach it.
              </p>
            ) : (
              <p className="text-xs text-muted-foreground">
                Other categories are anonymous. Staff cannot see your name.
              </p>
            )}
            <AttachmentEditor value={attachments} onChange={setAttachments} />
            <Button
              type="button"
              disabled={create.isPending || body.trim().length < 20}
              onClick={saveComplaint}
            >
              {create.isPending ? "Submitting..." : "Submit complaint"}
            </Button>
          </CardContent>
        </Card>
      ) : null}

      <Card className={isStaff ? "nb-card--paper" : undefined}>
        <CardHeader>
          <CardTitle>Track a complaint</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-48 flex-1 space-y-1">
              <Label htmlFor="trackCode">Tracking code</Label>
              <Input
                id="trackCode"
                value={trackCode}
                onChange={(event) => setTrackCode(event.target.value.toUpperCase())}
                placeholder="e.g. ABCD2345EF"
              />
            </div>
            {saved.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {saved.slice(0, 6).map((item) => (
                  <Button
                    key={item.code}
                    type="button"
                    className="nb-btn--secondary nb-btn--sm"
                    onClick={() => setTrackCode(item.code)}
                  >
                    {item.code}
                  </Button>
                ))}
              </div>
            ) : null}
          </div>

          {track.isFetching ? <p className="text-muted-foreground">Checking...</p> : null}
          {track.error ? <p className="nb-alert">{track.error.message}</p> : null}
          {tracked ? (
            <div className="space-y-3 border-2 border-nb-black bg-white p-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className={STATUS_CLASS[tracked.status] ?? "nb-tag"}>
                  {tracked.status}
                </span>
                <span className="nb-tag">{tracked.category}</span>
                {tracked.roomNumber ? (
                  <span className="nb-tag nb-tag--orange">
                    {tracked.hostelCode}-{tracked.roomNumber}
                  </span>
                ) : null}
              </div>
              <p className="whitespace-pre-wrap">{tracked.body}</p>
              <p className="text-xs text-muted-foreground">
                Submitted {formatDateTime(tracked.createdAt)}
                {tracked.closedAt ? ` · closed ${formatDateTime(tracked.closedAt)}` : ""}
              </p>
              {tracked.closeReason ? (
                <p className="text-xs font-bold">Close reason: {tracked.closeReason}</p>
              ) : null}
              {tracked.attachments.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {tracked.attachments.map((attachment) => (
                    <a
                      key={attachment.id}
                      className="nb-link text-xs"
                      href={attachment.fileUrl}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {attachment.fileName}
                    </a>
                  ))}
                </div>
              ) : null}
              <div className="space-y-2">
                <p className="font-bold">Updates</p>
                {tracked.replies.length === 0 ? (
                  <p className="text-xs text-muted-foreground">No replies yet.</p>
                ) : null}
                {tracked.replies.map((item) => (
                  <div key={item.id} className="border-l-4 border-nb-black pl-3 text-xs">
                    <p className="whitespace-pre-wrap">{item.body}</p>
                    <p className="text-muted-foreground">{formatDateTime(item.createdAt)}</p>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </CardContent>
      </Card>

      {isStaff ? (
        <Card>
          <CardHeader>
            <CardTitle>Staff complaint desk</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <div className="grid gap-2 sm:grid-cols-4">
              <div className="space-y-1">
                <Label htmlFor="complaintCategoryFilter">Category</Label>
                <select
                  id="complaintCategoryFilter"
                  className="nb-input"
                  value={categoryFilter}
                  onChange={(event) => setCategoryFilter(event.target.value as Category | "")}
                >
                  <option value="">All</option>
                  {CATEGORIES.map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="complaintStatusFilter">Status</Label>
                <select
                  id="complaintStatusFilter"
                  className="nb-input"
                  value={statusFilter}
                  onChange={(event) => setStatusFilter(event.target.value as Status | "")}
                >
                  <option value="">All</option>
                  {STATUSES.map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="complaintFrom">From</Label>
                <Input
                  id="complaintFrom"
                  type="date"
                  value={fromDate}
                  onChange={(event) => setFromDate(event.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="complaintTo">To</Label>
                <Input
                  id="complaintTo"
                  type="date"
                  value={toDate}
                  onChange={(event) => setToDate(event.target.value)}
                />
              </div>
            </div>

            {list.error ? <p className="nb-alert">{list.error.message}</p> : null}
            {list.data?.length === 0 ? (
              <p className="text-muted-foreground">No complaints match these filters.</p>
            ) : null}
            <div className="grid gap-4 lg:grid-cols-2">
              <div className="space-y-2">
                {list.data?.map((complaint) => (
                  <button
                    key={complaint.id}
                    type="button"
                    className="w-full space-y-1 border-2 border-nb-black bg-white p-3 text-left hover:bg-nb-yellow/30"
                    onClick={() => selectComplaint(complaint.id)}
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={STATUS_CLASS[complaint.status] ?? "nb-tag"}>
                        {complaint.status}
                      </span>
                      <span className="nb-tag">{complaint.category}</span>
                      {complaint.identified ? (
                        <span className="nb-tag nb-tag--orange">identified</span>
                      ) : (
                        <span className="nb-tag nb-tag--green">anonymous</span>
                      )}
                    </div>
                    <p className="line-clamp-2 font-bold">{complaint.body}</p>
                    <p className="text-xs text-muted-foreground">
                      {formatDateTime(complaint.createdAt)}
                      {complaint.roomNumber
                        ? ` · ${complaint.hostelCode}-${complaint.roomNumber}`
                        : ""}
                      {complaint.authorName ? ` · ${complaint.authorName}` : ""}
                    </p>
                  </button>
                ))}
              </div>

              <div className="space-y-3 border-2 border-nb-black bg-white p-3">
                {!selected ? (
                  <p className="text-muted-foreground">Select a complaint to reply or change status.</p>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={STATUS_CLASS[selected.status] ?? "nb-tag"}>
                        {selected.status}
                      </span>
                      <span className="nb-tag">{selected.category}</span>
                      {selected.identified ? (
                        <span className="nb-tag nb-tag--orange">
                          identified{selected.authorName ? `: ${selected.authorName}` : ""}
                        </span>
                      ) : (
                        <span className="nb-tag nb-tag--green">anonymous</span>
                      )}
                    </div>
                    <p className="whitespace-pre-wrap">{selected.body}</p>
                    <p className="text-xs text-muted-foreground">
                      Submitted {formatDateTime(selected.createdAt)}
                      {selected.roomNumber
                        ? ` · ${selected.hostelCode}-${selected.roomNumber}`
                        : ""}
                    </p>
                    {selected.attachments.length > 0 ? (
                      <div className="flex flex-wrap gap-2">
                        {selected.attachments.map((attachment) => (
                          <a
                            key={attachment.id}
                            className="nb-link text-xs"
                            href={attachment.fileUrl}
                            target="_blank"
                            rel="noreferrer"
                          >
                            {attachment.fileName}
                          </a>
                        ))}
                      </div>
                    ) : null}

                    <div className="space-y-2">
                      <p className="font-bold">Replies</p>
                      {selected.replies.length === 0 ? (
                        <p className="text-xs text-muted-foreground">No replies yet.</p>
                      ) : null}
                      {selected.replies.map((item) => (
                        <div key={item.id} className="border-l-4 border-nb-black pl-3 text-xs">
                          <p className="whitespace-pre-wrap">{item.body}</p>
                          <p className="text-muted-foreground">
                            {item.authorName ?? "Staff"} · {formatDateTime(item.createdAt)}
                          </p>
                        </div>
                      ))}
                    </div>

                    <div className="space-y-1">
                      <Label htmlFor="complaintReply">Reply</Label>
                      <textarea
                        id="complaintReply"
                        className="nb-input min-h-20"
                        value={replyBody}
                        onChange={(event) => setReplyBody(event.target.value)}
                      />
                      <Button
                        type="button"
                        disabled={reply.isPending || replyBody.trim().length < 2}
                        onClick={() =>
                          reply.mutate({ complaintId: selected.id, body: replyBody })
                        }
                      >
                        {reply.isPending ? "Sending..." : "Send reply"}
                      </Button>
                    </div>

                    <div className="grid gap-2 sm:grid-cols-2">
                      <div className="space-y-1">
                        <Label htmlFor="complaintStatus">Status</Label>
                        <select
                          id="complaintStatus"
                          className="nb-input"
                          value={nextStatus}
                          onChange={(event) => setNextStatus(event.target.value as Status)}
                        >
                          {STATUSES.map((option) => (
                            <option key={option} value={option}>
                              {option}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="complaintCloseReason">Close reason</Label>
                        <Input
                          id="complaintCloseReason"
                          value={closeReason}
                          onChange={(event) => setCloseReason(event.target.value)}
                          disabled={nextStatus !== "closed"}
                        />
                      </div>
                    </div>
                    <Button
                      type="button"
                      className="nb-btn--secondary"
                      disabled={updateStatus.isPending}
                      onClick={() =>
                        updateStatus.mutate({
                          complaintId: selected.id,
                          status: nextStatus,
                          closeReason: closeReason || undefined,
                        })
                      }
                    >
                      {updateStatus.isPending ? "Updating..." : "Update status"}
                    </Button>
                  </>
                )}
              </div>
            </div>
          </CardContent>
        </Card>
      ) : null}
    </main>
  );
}
