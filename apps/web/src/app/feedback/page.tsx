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
import { trpc } from "@/lib/trpc";

const VIEW_ROLES = ["mess_manager", "rector", "administrator"];
type Target = "mess" | "hostel_service";
type Meal = "breakfast" | "lunch" | "dinner";

function todayInput() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 10);
}

function formatDate(value: string | Date) {
  return new Date(value).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export default function FeedbackPage() {
  const utils = trpc.useUtils();
  const me = trpc.auth.me.useQuery(undefined, { retry: false });
  const roles = me.data?.assignments.map((assignment) => assignment.role) ?? [];
  const canGive = roles.includes("student");
  const canView = roles.some((role) => VIEW_ROLES.includes(role));

  const [target, setTarget] = useState<Target>("mess");
  const [meal, setMeal] = useState<Meal>("lunch");
  const [rating, setRating] = useState(4);
  const [comment, setComment] = useState("");
  const [date, setDate] = useState(todayInput);
  const [message, setMessage] = useState<string | null>(null);
  const [targetFilter, setTargetFilter] = useState<Target | "">("");

  const mine = trpc.complaints.feedbackMine.useQuery(undefined, {
    enabled: canGive,
    retry: false,
  });
  const list = trpc.complaints.feedbackList.useQuery(
    { target: targetFilter || undefined },
    { enabled: canView, retry: false },
  );
  const create = trpc.complaints.feedbackCreate.useMutation({
    onSuccess: () => {
      setMessage("Feedback submitted. Thank you.");
      setComment("");
      setRating(4);
      utils.complaints.feedbackMine.invalidate();
      utils.complaints.feedbackList.invalidate();
    },
  });

  if (me.isLoading) {
    return <main className="mx-auto max-w-6xl px-6 py-12">Loading feedback...</main>;
  }

  if (me.error) {
    return (
      <main className="mx-auto max-w-3xl space-y-6 px-6 py-12">
        <Card>
          <CardHeader>
            <CardTitle>Sign in required</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <p>Sign in to give or review food and hostel-service feedback.</p>
            <Link className="nb-btn nb-btn--primary" href="/login">
              Go to sign in
            </Link>
          </CardContent>
        </Card>
      </main>
    );
  }

  function submitFeedback() {
    create.mutate({
      target,
      meal: target === "mess" ? meal : undefined,
      rating,
      comment: comment.trim() || undefined,
      date,
    });
  }

  const average =
    list.data && list.data.length > 0
      ? (list.data.reduce((sum, row) => sum + row.rating, 0) / list.data.length).toFixed(1)
      : null;

  return (
    <main className="mx-auto max-w-6xl space-y-6 px-6 py-12">
      <header className="space-y-2">
        <p className="nb-tag nb-tag--yellow">M5 - Feedback</p>
        <h1 className="text-3xl font-bold tracking-tight">Food & service feedback</h1>
        <p className="text-sm font-medium text-muted-foreground">
          One mess-food rating per meal/day and one hostel-service feedback per day.
        </p>
        <div className="flex flex-wrap gap-3 text-sm">
          <Link className="nb-link" href="/dashboard">
            Back to dashboard
          </Link>
          <Link className="nb-link" href="/complaints">
            Complaints desk
          </Link>
          <Link className="nb-link" href="/notices">
            Notice board
          </Link>
        </div>
      </header>

      {message ? (
        <p className="nb-alert nb-alert--success" role="status">
          {message}
        </p>
      ) : null}
      {create.error ? <p className="nb-alert">{create.error.message}</p> : null}
      {!canGive && !canView ? (
        <p className="nb-alert">Your account has no feedback access yet.</p>
      ) : null}

      {canGive ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Give feedback</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <div className="space-y-1">
                <Label htmlFor="feedbackTarget">Feedback type</Label>
                <select
                  id="feedbackTarget"
                  className="nb-input"
                  value={target}
                  onChange={(event) => setTarget(event.target.value as Target)}
                >
                  <option value="mess">Mess food</option>
                  <option value="hostel_service">Hostel service</option>
                </select>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                {target === "mess" ? (
                  <div className="space-y-1">
                    <Label htmlFor="feedbackMeal">Meal</Label>
                    <select
                      id="feedbackMeal"
                      className="nb-input"
                      value={meal}
                      onChange={(event) => setMeal(event.target.value as Meal)}
                    >
                      <option value="breakfast">Breakfast</option>
                      <option value="lunch">Lunch</option>
                      <option value="dinner">Dinner</option>
                    </select>
                  </div>
                ) : null}
                <div className="space-y-1">
                  <Label htmlFor="feedbackDate">Date</Label>
                  <Input
                    id="feedbackDate"
                    type="date"
                    max={todayInput()}
                    value={date}
                    onChange={(event) => setDate(event.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="feedbackRating">Rating</Label>
                  <select
                    id="feedbackRating"
                    className="nb-input"
                    value={rating}
                    onChange={(event) => setRating(Number(event.target.value))}
                  >
                    {[5, 4, 3, 2, 1].map((value) => (
                      <option key={value} value={value}>
                        {value} / 5
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="space-y-1">
                <Label htmlFor="feedbackComment">Comment (optional)</Label>
                <textarea
                  id="feedbackComment"
                  className="nb-input min-h-20"
                  value={comment}
                  onChange={(event) => setComment(event.target.value)}
                  maxLength={1000}
                />
              </div>
              <Button type="button" disabled={create.isPending || !date} onClick={submitFeedback}>
                {create.isPending ? "Submitting..." : "Submit feedback"}
              </Button>
            </CardContent>
          </Card>

          <Card className="nb-card--paper">
            <CardHeader>
              <CardTitle>Your recent feedback</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              {mine.error ? <p className="nb-alert">{mine.error.message}</p> : null}
              {mine.data?.length === 0 ? (
                <p className="text-muted-foreground">No feedback submitted yet.</p>
              ) : null}
              {mine.data?.map((row) => (
                <div key={row.id} className="space-y-1 border-2 border-nb-black bg-white p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="nb-tag nb-tag--yellow">{row.rating} / 5</span>
                    <span className="nb-tag">{row.target}</span>
                    {row.meal ? <span className="nb-tag">{row.meal}</span> : null}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {formatDate(row.date)}
                    {row.messName ? ` · ${row.messName}` : ""}
                  </p>
                  {row.comment ? <p className="whitespace-pre-wrap text-xs">{row.comment}</p> : null}
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      ) : null}

      {canView ? (
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle>Feedback received</CardTitle>
              <div className="flex items-center gap-2">
                {average ? <span className="nb-tag nb-tag--green">avg {average}</span> : null}
                <select
                  className="nb-input max-w-48"
                  value={targetFilter}
                  onChange={(event) => setTargetFilter(event.target.value as Target | "")}
                  aria-label="Filter feedback type"
                >
                  <option value="">All feedback</option>
                  <option value="mess">Mess food</option>
                  <option value="hostel_service">Hostel service</option>
                </select>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {list.error ? <p className="nb-alert">{list.error.message}</p> : null}
            {list.data?.length === 0 ? (
              <p className="text-muted-foreground">No feedback matches this filter.</p>
            ) : null}
            {list.data?.map((row) => (
              <div key={row.id} className="space-y-1 border-2 border-nb-black bg-white p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="nb-tag nb-tag--yellow">{row.rating} / 5</span>
                  <span className="nb-tag">{row.target}</span>
                  {row.meal ? <span className="nb-tag">{row.meal}</span> : null}
                  <span className="nb-tag nb-tag--orange">
                    {row.studentName} · {row.rollNumber}
                  </span>
                </div>
                <p className="text-xs text-muted-foreground">
                  {formatDate(row.date)}
                  {row.messName ? ` · ${row.messName}` : ""}
                </p>
                {row.comment ? <p className="whitespace-pre-wrap text-xs">{row.comment}</p> : null}
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}
    </main>
  );
}
