"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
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
import { ListingPhoto } from "@/components/listing-photo";
import { hasStudentRole } from "@/lib/roles";
import { useLocale } from "@/lib/locale";
import { formatDateTime } from "@/lib/format";
import { LoadError, isSignedOut } from "@/components/load-error";

export default function MarketplaceChatPage() {
  const { t, locale } = useLocale();
  const params = useParams<{ id: string }>();
  const threadId = params?.id ?? "";
  const utils = trpc.useUtils();
  const me = trpc.auth.me.useQuery(undefined, { retry: false });
  const roles = me.data?.assignments.map((assignment) => assignment.role) ?? [];
  const isStudent = hasStudentRole(roles);

  const [body, setBody] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const lastMarked = useRef<string | null>(null);

  const messages = trpc.marketplace.messages.useQuery(
    { threadId },
    {
      enabled: isStudent && Boolean(threadId),
      retry: false,
      refetchInterval: 5_000,
    },
  );
  const markRead = trpc.marketplace.markThreadRead.useMutation({
    onSuccess: () => {
      utils.marketplace.threads.invalidate();
      utils.marketplace.unreadCount.invalidate();
      utils.marketplace.messages.invalidate({ threadId });
    },
  });
  const send = trpc.marketplace.sendMessage.useMutation({
    onSuccess: () => {
      setBody("");
      setImageUrl("");
      utils.marketplace.messages.invalidate({ threadId });
      utils.marketplace.threads.invalidate();
    },
  });

  const unreadMessages =
    messages.data?.messages.filter((message) => !message.mine && !message.readAt) ?? [];

  useEffect(() => {
    if (!threadId || unreadMessages.length === 0) return;
    const newest = unreadMessages[unreadMessages.length - 1]!.id;
    if (lastMarked.current === newest) return;
    lastMarked.current = newest;
    markRead.mutate({ threadId });
  }, [threadId, unreadMessages, markRead]);

  if (me.isLoading) {
    return <main className="mx-auto max-w-4xl px-6 py-12">{t("chat.loading")}</main>;
  }

  if (me.error && !isSignedOut(me.error)) {
    return <LoadError onRetry={() => void me.refetch()} />;
  }

  if (me.error || !isStudent) {
    return (
      <main className="mx-auto max-w-3xl space-y-6 px-6 py-12">
        <Card>
          <CardHeader>
            <CardTitle>
              {me.error ? t("shared.signInRequired") : t("sell.studentRequired")}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <p>{t("chats.studentOnly")}</p>
            <Link className="nb-btn nb-btn--primary" href={me.error ? "/login" : "/marketplace"}>
              {me.error ? t("shared.goToSignIn") : t("sell.backToMarket")}
            </Link>
          </CardContent>
        </Card>
      </main>
    );
  }

  if (messages.isLoading) {
    return <main className="mx-auto max-w-4xl px-6 py-12">{t("chat.loading")}</main>;
  }

  if (messages.error) {
    return (
      <main className="mx-auto max-w-3xl space-y-6 px-6 py-12">
        <Card>
          <CardHeader>
            <CardTitle>{t("chat.unavailable")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <p>{messages.error.message}</p>
            <Link className="nb-btn nb-btn--primary" href="/marketplace/chats">
              {t("chat.backToChats")}
            </Link>
          </CardContent>
        </Card>
      </main>
    );
  }

  const data = messages.data;
  if (!data) return null;

  function submit() {
    send.mutate({
      threadId,
      body: body.trim() || undefined,
      imageUrl: imageUrl.trim() || undefined,
    });
  }

  return (
    <main className="mx-auto max-w-3xl space-y-4 px-6 py-12">
      <header className="space-y-2">
        <p className="nb-tag nb-tag--yellow">{t("chat.tag")}</p>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">{data.thread.listingTitle}</h1>
            <p className="text-sm font-medium text-muted-foreground">
              {t("chat.withBlock", {
                name: data.thread.otherName,
                code: data.thread.hostelCode,
              })}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link className="nb-btn nb-btn--ghost nb-btn--sm" href="/marketplace/chats">
              {t("chat.chats")}
            </Link>
            <Link
              className="nb-btn nb-btn--secondary nb-btn--sm"
              href={`/marketplace/${data.thread.listingId}`}
            >
              {t("chat.listing")}
            </Link>
          </div>
        </div>
      </header>

      {!data.thread.chatOpen ? <p className="nb-alert">{t("chat.closedNote")}</p> : null}
      {send.error ? <p className="nb-alert">{send.error.message}</p> : null}

      <Card>
        <CardHeader>
          <CardTitle>{t("chat.messages")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {data.messages.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("chat.none")}</p>
          ) : null}
          {data.messages.map((message) => (
            <div
              key={message.id}
              className={`flex ${message.mine ? "justify-end" : "justify-start"}`}
            >
              <div
                className={`max-w-[85%] space-y-1 border-2 border-nb-black p-3 text-sm ${
                  message.mine ? "bg-nb-yellow" : "bg-white"
                }`}
              >
                {message.body ? <p className="whitespace-pre-wrap">{message.body}</p> : null}
                {message.imageUrl ? (
                  <a href={message.imageUrl} target="_blank" rel="noreferrer">
                    <ListingPhoto
                      src={message.imageUrl}
                      alt={t("chat.attachmentAlt")}
                      className="max-h-72 border-2 border-nb-black object-cover"
                    />
                  </a>
                ) : null}
                <p className="text-right text-[10px] font-medium text-muted-foreground">
                  {message.senderName} · {formatDateTime(message.createdAt, locale)}
                </p>
              </div>
            </div>
          ))}
        </CardContent>
      </Card>

      <Card className="nb-card--paper">
        <CardHeader>
          <CardTitle>{t("chat.reply")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          <div className="space-y-1">
            <Label htmlFor="chatBody">{t("chat.message")}</Label>
            <textarea
              id="chatBody"
              className="nb-input min-h-20"
              value={body}
              onChange={(event) => setBody(event.target.value)}
              disabled={!data.thread.chatOpen}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="chatImage">{t("chat.photoUrl")}</Label>
            <Input
              id="chatImage"
              value={imageUrl}
              onChange={(event) => setImageUrl(event.target.value)}
              placeholder="https://example.com/photo.jpg"
              disabled={!data.thread.chatOpen}
            />
          </div>
          <Button
            type="button"
            disabled={
              !data.thread.chatOpen ||
              send.isPending ||
              (!body.trim() && !imageUrl.trim())
            }
            onClick={submit}
          >
            {send.isPending ? t("chat.sending") : t("chat.send")}
          </Button>
        </CardContent>
      </Card>
    </main>
  );
}
