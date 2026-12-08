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
import { AttachmentEditor, type AttachmentDraft, toAttachmentInput } from "@/components/attachment-editor";
import { trpc } from "@/lib/trpc";
import { useLocale } from "@/lib/locale";
import { formatDateTime } from "@/lib/format";
import { LoadError, isSignedOut } from "@/components/load-error";
import { enumLabel, placeLabel } from "@/lib/labels";

const MANAGE_ROLES = ["administrator", "rector", "warden", "mess_manager"];
const CATEGORIES = ["general", "urgent", "mess", "fees", "curfew"] as const;
type Scope = "college" | "hostel" | "mess";
type Category = (typeof CATEGORIES)[number];

function toInputValue(date: Date) {
  const offset = date.getTimezoneOffset();
  return new Date(date.getTime() - offset * 60_000).toISOString().slice(0, 16);
}

export default function NoticeManagePage() {
  const { t, locale } = useLocale();
  const utils = trpc.useUtils();
  const me = trpc.auth.me.useQuery(undefined, { retry: false });
  const roles = me.data?.assignments.map((assignment) => assignment.role) ?? [];
  const canManage = roles.some((role) => MANAGE_ROLES.includes(role));
  const isAdmin = roles.includes("administrator");

  const [archived, setArchived] = useState(false);
  const notices = trpc.notices.manageList.useQuery(
    { archived },
    { enabled: canManage, retry: false },
  );
  const hostels = trpc.hostels.list.useQuery(undefined, { enabled: canManage });
  const messes = trpc.mess.list.useQuery(undefined, { enabled: canManage });

  const [editingId, setEditingId] = useState<string | null>(null);
  const [scope, setScope] = useState<Scope>("college");
  const [hostelId, setHostelId] = useState("");
  const [messId, setMessId] = useState("");
  const [category, setCategory] = useState<Category>("general");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [pinned, setPinned] = useState(false);
  const [publishAt, setPublishAt] = useState(() => toInputValue(new Date()));
  const [expiresAt, setExpiresAt] = useState("");
  const [attachments, setAttachments] = useState<AttachmentDraft[]>([]);
  const [message, setMessage] = useState<string | null>(null);

  const create = trpc.notices.create.useMutation({
    onSuccess: () => {
      setMessage(t("noticeManage.created"));
      resetForm();
      utils.notices.manageList.invalidate();
      utils.notices.list.invalidate();
      utils.notices.unreadCount.invalidate();
    },
  });
  const update = trpc.notices.update.useMutation({
    onSuccess: () => {
      setMessage(t("noticeManage.updated"));
      resetForm();
      utils.notices.manageList.invalidate();
      utils.notices.list.invalidate();
    },
  });
  const archive = trpc.notices.archive.useMutation({
    onSuccess: () => {
      setMessage(t("noticeManage.archived"));
      utils.notices.manageList.invalidate();
      utils.notices.list.invalidate();
    },
  });
  const restore = trpc.notices.restore.useMutation({
    onSuccess: () => {
      setMessage(t("noticeManage.restored"));
      utils.notices.manageList.invalidate();
      utils.notices.list.invalidate();
    },
  });

  const [curfewWeekday, setCurfewWeekday] = useState("22:00");
  const [curfewWeekend, setCurfewWeekend] = useState("23:00");
  const [sendCurfewNotice, setSendCurfewNotice] = useState(true);
  const curfew = trpc.settings.getCurfew.useQuery(undefined, { enabled: isAdmin });
  const updateCurfew = trpc.settings.updateCurfew.useMutation({
    onSuccess: (data) => {
      setMessage(
        data.noticeId
          ? t("noticeManage.curfewWithNotice")
          : t("noticeManage.curfewWithoutNotice"),
      );
      utils.settings.getCurfew.invalidate();
      utils.notices.manageList.invalidate();
      utils.notices.list.invalidate();
    },
  });

  useEffect(() => {
    if (curfew.data) {
      setCurfewWeekday(curfew.data.weekday);
      setCurfewWeekend(curfew.data.weekend);
    }
  }, [curfew.data]);

  function resetForm() {
    setEditingId(null);
    setScope("college");
    setHostelId("");
    setMessId("");
    setCategory("general");
    setTitle("");
    setBody("");
    setPinned(false);
    setPublishAt(toInputValue(new Date()));
    setExpiresAt("");
    setAttachments([]);
  }

  function editNotice(notice: NonNullable<typeof notices.data>[number]) {
    setEditingId(notice.id);
    setScope(notice.scope);
    setHostelId(notice.hostelId ?? "");
    setMessId(notice.messId ?? "");
    setCategory(notice.category);
    setTitle(notice.title);
    setBody(notice.body);
    setPinned(notice.pinned);
    setPublishAt(notice.publishAt ? toInputValue(new Date(notice.publishAt)) : "");
    setExpiresAt(notice.expiresAt ? toInputValue(new Date(notice.expiresAt)) : "");
    setAttachments(
      notice.attachments.map((attachment) => ({
        fileUrl: attachment.fileUrl,
        fileName: attachment.fileName,
        mimeType: attachment.mimeType,
        sizeBytes: attachment.sizeBytes,
      })),
    );
    setMessage(null);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function submit() {
    const payload = {
      scope,
      hostelId: scope === "hostel" ? hostelId : undefined,
      messId: scope === "mess" ? messId : undefined,
      category,
      title,
      body,
      pinned,
      publishAt: publishAt ? new Date(publishAt) : null,
      expiresAt: expiresAt ? new Date(expiresAt) : null,
      attachments: attachments
        .filter((attachment) => attachment.fileUrl.trim())
        .map(toAttachmentInput),
    };

    if (editingId) {
      update.mutate({ ...payload, noticeId: editingId });
    } else {
      create.mutate(payload);
    }
  }

  if (me.isLoading) {
    return <main className="mx-auto max-w-6xl px-6 py-12">{t("shared.checkingAccess")}</main>;
  }

  if (me.error && !isSignedOut(me.error)) {
    return <LoadError onRetry={() => void me.refetch()} />;
  }

  if (me.error || !canManage) {
    return (
      <main className="mx-auto max-w-3xl space-y-6 px-6 py-12">
        <Card>
          <CardHeader>
            <CardTitle>
              {me.error ? t("shared.signInRequired") : t("noticeManage.accessRequired")}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p>{t("noticeManage.accessBody")}</p>
            <Link className="nb-btn nb-btn--primary" href={me.error ? "/login" : "/dashboard"}>
              {me.error ? t("shared.goToSignIn") : t("shared.backToDashboard")}
            </Link>
          </CardContent>
        </Card>
      </main>
    );
  }

  const mutationError = create.error ?? update.error ?? archive.error ?? restore.error ?? updateCurfew.error;

  return (
    <main className="mx-auto max-w-6xl space-y-6 px-6 py-12">
      <header className="space-y-2">
        <p className="nb-tag nb-tag--yellow">{t("noticeManage.tag")}</p>
        <h1 className="text-3xl font-bold tracking-tight">{t("noticeManage.title")}</h1>
        <p className="text-sm font-medium text-muted-foreground">{t("noticeManage.subtitle")}</p>
        <div className="flex flex-wrap gap-3 text-sm">
          <Link className="nb-link" href="/dashboard">
            {t("shared.backToDashboard")}
          </Link>
          <Link className="nb-link" href="/notices">
            {t("noticeManage.boardLink")}
          </Link>
        </div>
      </header>

      {message ? (
        <p className="nb-alert nb-alert--success" role="status">
          {message}
        </p>
      ) : null}
      {mutationError ? <p className="nb-alert">{mutationError.message}</p> : null}

      <Card>
        <CardHeader>
          <CardTitle>
            {editingId ? t("noticeManage.editTitle") : t("noticeManage.newTitle")}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="noticeScope">{t("noticeManage.scope")}</Label>
              <select
                id="noticeScope"
                className="nb-input"
                value={scope}
                onChange={(event) => setScope(event.target.value as Scope)}
              >
                <option value="college">{t("noticeManage.scopeCollege")}</option>
                <option value="hostel">{t("noticeManage.scopeHostel")}</option>
                <option value="mess">{t("noticeManage.scopeMess")}</option>
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="noticeCategory">{t("noticeManage.category")}</Label>
              <select
                id="noticeCategory"
                className="nb-input"
                value={category}
                onChange={(event) => setCategory(event.target.value as Category)}
              >
                {CATEGORIES.map((option) => (
                  <option key={option} value={option}>
                    {enumLabel(t, option)}
                  </option>
                ))}
              </select>
            </div>
            {scope === "hostel" ? (
              <div className="space-y-1">
                <Label htmlFor="noticeHostel">{t("noticeManage.hostel")}</Label>
                <select
                  id="noticeHostel"
                  className="nb-input"
                  value={hostelId}
                  onChange={(event) => setHostelId(event.target.value)}
                >
                  <option value="">{t("noticeManage.chooseHostel")}</option>
                  {hostels.data?.map((hostel) => (
                    <option key={hostel.id} value={hostel.id}>
                      {placeLabel(hostel.name, hostel.code)}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}
            {scope === "mess" ? (
              <div className="space-y-1">
                <Label htmlFor="noticeMess">{t("noticeManage.mess")}</Label>
                <select
                  id="noticeMess"
                  className="nb-input"
                  value={messId}
                  onChange={(event) => setMessId(event.target.value)}
                >
                  <option value="">{t("noticeManage.chooseMess")}</option>
                  {messes.data?.map((mess) => (
                    <option key={mess.id} value={mess.id}>
                      {placeLabel(mess.name, mess.code)}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}
            <div className="space-y-1">
              <Label htmlFor="noticePublish">{t("noticeManage.publishAt")}</Label>
              <Input
                id="noticePublish"
                type="datetime-local"
                value={publishAt}
                onChange={(event) => setPublishAt(event.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="noticeExpiry">{t("noticeManage.expiresAt")}</Label>
              <Input
                id="noticeExpiry"
                type="datetime-local"
                value={expiresAt}
                onChange={(event) => setExpiresAt(event.target.value)}
              />
            </div>
          </div>
          <div className="space-y-1">
            <Label htmlFor="noticeTitle">{t("noticeManage.titleLabel")}</Label>
            <Input id="noticeTitle" value={title} onChange={(event) => setTitle(event.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="noticeBody">{t("noticeManage.bodyLabel")}</Label>
            <textarea
              id="noticeBody"
              className="nb-input min-h-32"
              value={body}
              onChange={(event) => setBody(event.target.value)}
            />
          </div>
          <label className="flex items-center gap-2 text-sm font-bold">
            <input
              type="checkbox"
              checked={pinned}
              onChange={(event) => setPinned(event.target.checked)}
            />
            {t("noticeManage.pinTop")}
          </label>
          <AttachmentEditor value={attachments} onChange={setAttachments} />
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              disabled={create.isPending || update.isPending || !title.trim() || !body.trim()}
              onClick={submit}
            >
              {create.isPending || update.isPending
                ? t("shared.saving")
                : editingId
                  ? t("noticeManage.update")
                  : t("noticeManage.publish")}
            </Button>
            {editingId ? (
              <Button type="button" className="nb-btn--secondary" onClick={resetForm}>
                {t("noticeManage.cancelEdit")}
              </Button>
            ) : null}
          </div>
        </CardContent>
      </Card>

      {isAdmin ? (
        <Card className="nb-card--paper">
          <CardHeader>
            <CardTitle>{t("noticeManage.curfewSettings")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p className="text-muted-foreground">{t("noticeManage.curfewBody")}</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="curfewWeekday">{t("noticeManage.weekdayCurfew")}</Label>
                <Input
                  id="curfewWeekday"
                  value={curfewWeekday}
                  onChange={(event) => setCurfewWeekday(event.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="curfewWeekend">{t("noticeManage.weekendCurfew")}</Label>
                <Input
                  id="curfewWeekend"
                  value={curfewWeekend}
                  onChange={(event) => setCurfewWeekend(event.target.value)}
                />
              </div>
            </div>
            <label className="flex items-center gap-2 font-bold">
              <input
                type="checkbox"
                checked={sendCurfewNotice}
                onChange={(event) => setSendCurfewNotice(event.target.checked)}
              />
              {t("noticeManage.publishCurfew")}
            </label>
            <Button
              type="button"
              className="nb-btn--yellow"
              disabled={updateCurfew.isPending}
              onClick={() =>
                updateCurfew.mutate({
                  weekday: curfewWeekday,
                  weekend: curfewWeekend,
                  sendNotice: sendCurfewNotice,
                })
              }
            >
              {updateCurfew.isPending ? t("shared.saving") : t("noticeManage.updateCurfew")}
            </Button>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle>
              {archived ? t("noticeManage.archivedTitle") : t("noticeManage.activeTitle")}
            </CardTitle>
            <Button
              type="button"
              className="nb-btn--secondary nb-btn--sm"
              onClick={() => setArchived((current) => !current)}
            >
              {archived ? t("noticeManage.showActive") : t("noticeManage.showArchived")}
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          {notices.data?.length === 0 ? (
            <p className="text-muted-foreground">{t("noticeManage.none")}</p>
          ) : null}
          {notices.data?.map((notice) => (
            <div key={notice.id} className="space-y-2 border-2 border-nb-black bg-white p-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    {/* Scope "mess" + category "mess" read as "MESS MESS"; show scope only when it adds something. */}
                    {notice.scope !== notice.category ? (
                      <span className="nb-tag">{enumLabel(t, notice.scope)}</span>
                    ) : null}
                    <span className="nb-tag nb-tag--yellow">{enumLabel(t, notice.category)}</span>
                    {notice.pinned ? (
                      <span className="nb-tag nb-tag--orange">{t("notices.pinned")}</span>
                    ) : null}
                  </div>
                  <p className="mt-1 font-bold">{notice.title}</p>
                  <p className="text-xs text-muted-foreground">
                    {formatDateTime(notice.publishAt ?? notice.createdAt, locale, true)} ·{" "}
                    {t("noticeManage.readCount", { count: notice.readCount })}
                    {notice.editedAt
                      ? ` · ${t("noticeManage.editedAt", {
                          time: formatDateTime(notice.editedAt, locale, true),
                        })}`
                      : ""}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {!notice.archivedAt ? (
                    <Button
                      type="button"
                      className="nb-btn--secondary nb-btn--sm"
                      onClick={() => editNotice(notice)}
                    >
                      {t("noticeManage.edit")}
                    </Button>
                  ) : null}
                  {notice.archivedAt ? (
                    <Button
                      type="button"
                      className="nb-btn--green nb-btn--sm"
                      disabled={restore.isPending}
                      onClick={() => restore.mutate({ noticeId: notice.id })}
                    >
                      {t("noticeManage.restore")}
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      className="nb-btn--red nb-btn--sm"
                      disabled={archive.isPending}
                      onClick={() => archive.mutate({ noticeId: notice.id })}
                    >
                      {t("noticeManage.archive")}
                    </Button>
                  )}
                </div>
              </div>
              <p className="whitespace-pre-wrap text-xs text-muted-foreground">{notice.body}</p>
            </div>
          ))}
        </CardContent>
      </Card>
    </main>
  );
}
