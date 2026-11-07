"use client";

import Link from "next/link";
import { useState } from "react";
import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "@hostel/api";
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
import { hasStaffRole, hasStudentRole } from "@/lib/roles";

type Outputs = inferRouterOutputs<AppRouter>;
type Mine = Outputs["fees"]["mine"];
type PaymentRow = Mine["payments"][number];

const STATUS_CLASS: Record<string, string> = {
  unpaid: "nb-tag nb-tag--orange",
  submitted: "nb-tag nb-tag--yellow",
  verified: "nb-tag nb-tag--green",
  rejected: "nb-tag nb-tag--red",
};

function statusClass(status: string) {
  return STATUS_CLASS[status] ?? "nb-tag";
}

function formatMoney(value: string | number) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(Number(value));
}

function formatDate(value: string | Date | null) {
  if (!value) return "-";
  return new Date(value).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function todayClient() {
  return new Date().toLocaleDateString("en-CA");
}

function PaymentForm({
  assignment,
  onDone,
}: {
  assignment: NonNullable<Mine["assignment"]>;
  onDone: () => void;
}) {
  const [payerName, setPayerName] = useState("");
  const [amount, setAmount] = useState(assignment.amount);
  const [paidAt, setPaidAt] = useState(todayClient());
  const [transactionRef, setTransactionRef] = useState("");
  const [receiptUrl, setReceiptUrl] = useState("");

  const submit = trpc.fees.submitPayment.useMutation({
    onSuccess: () => {
      setPayerName("");
      setTransactionRef("");
      setReceiptUrl("");
      onDone();
    },
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>Submit payment proof</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm font-medium text-muted-foreground">
          Pay the exact amount through SB Collect, then submit the payer name,
          payment date and a link to the receipt or screenshot.
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <Label htmlFor="payerName">Name on payment</Label>
            <Input
              id="payerName"
              value={payerName}
              onChange={(event) => setPayerName(event.target.value)}
              placeholder="Student or guardian name"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="amount">Amount (₹)</Label>
            <Input
              id="amount"
              type="number"
              step="0.01"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="paidAt">Payment date</Label>
            <Input
              id="paidAt"
              type="date"
              max={todayClient()}
              value={paidAt}
              onChange={(event) => setPaidAt(event.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="transactionRef">Transaction reference</Label>
            <Input
              id="transactionRef"
              value={transactionRef}
              onChange={(event) => setTransactionRef(event.target.value)}
              placeholder="Optional SB Collect reference"
            />
          </div>
          <div className="space-y-1 sm:col-span-2">
            <Label htmlFor="receiptUrl">Receipt / screenshot URL</Label>
            <Input
              id="receiptUrl"
              type="url"
              value={receiptUrl}
              onChange={(event) => setReceiptUrl(event.target.value)}
              placeholder="https://drive.google.com/..."
            />
          </div>
        </div>

        {submit.error ? (
          <p className="nb-alert" role="alert">
            {submit.error.message}
          </p>
        ) : null}

        <Button
          type="button"
          disabled={submit.isPending}
          onClick={() =>
            submit.mutate({
              payerName,
              amount: Number(amount),
              paidAt,
              transactionRef,
              receiptUrl,
            })
          }
        >
          {submit.isPending ? "Submitting..." : "Submit for verification"}
        </Button>
      </CardContent>
    </Card>
  );
}

function PaymentHistory({ payments }: { payments: PaymentRow[] }) {
  if (payments.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Payment history</CardTitle>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground">
          No payments submitted yet.
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Payment history</CardTitle>
      </CardHeader>
      <CardContent className="space-y-2">
        {payments.map((payment) => (
          <div key={payment.id} className="nb-row">
            <div className="min-w-0 space-y-1">
              <p className="text-sm font-bold">
                {formatMoney(payment.amount)} · {formatDate(payment.paidAt)}
              </p>
              <p className="truncate text-xs font-medium text-muted-foreground">
                {payment.payerName ?? "Payer name missing"}
                {payment.transactionRef
                  ? ` · ref ${payment.transactionRef}`
                  : ""}
              </p>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className={statusClass(payment.status)}>
                  {payment.status}
                </span>
                {payment.receiptId ? (
                  <Link
                    className="nb-link"
                    href={`/fees/receipts/${payment.receiptId}`}
                  >
                    Receipt {payment.receiptNumber}
                  </Link>
                ) : null}
                {payment.receiptUrl ? (
                  <a
                    className="nb-link"
                    href={payment.receiptUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Proof
                  </a>
                ) : null}
              </div>
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

export default function FeesPage() {
  const utils = trpc.useUtils();
  const mine = trpc.fees.mine.useQuery(undefined, { retry: false });
  const me = trpc.auth.me.useQuery(undefined, { retry: false });

  if (mine.isLoading || me.isLoading) {
    return (
      <main className="mx-auto max-w-5xl px-6 py-12">
        Loading fee account...
      </main>
    );
  }

  if (mine.error) {
    const unauthorized = mine.error.data?.code === "UNAUTHORIZED";
    return (
      <main className="mx-auto max-w-3xl space-y-6 px-6 py-12">
        <Card>
          <CardHeader>
            <CardTitle>
              {unauthorized ? "Sign in required" : "Could not load fees"}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <p>
              {unauthorized
                ? "Sign in to view your hostel fee account."
                : mine.error.message}
            </p>
            <Link
              className="nb-btn nb-btn--primary"
              href={unauthorized ? "/login" : "/dashboard"}
            >
              {unauthorized ? "Go to sign in" : "Back to dashboard"}
            </Link>
          </CardContent>
        </Card>
      </main>
    );
  }

  const data = mine.data;
  if (!data) return null;

  const roles = me.data?.assignments.map((assignment) => assignment.role) ?? [];
  const isStaff = hasStaffRole(roles) && !hasStudentRole(roles);
  const canManage =
    roles.includes("accountant") ||
    roles.includes("rector") ||
    roles.includes("administrator");

  const pendingPayment = data.payments.find(
    (payment) => payment.status === "submitted",
  );
  const canSubmit =
    Boolean(data.assignment) &&
    data.assignment?.status !== "verified" &&
    !pendingPayment &&
    Boolean(data.window?.open);

  return (
    <main className="mx-auto max-w-5xl space-y-8 px-6 py-12">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2">
          <p className="nb-tag nb-tag--yellow">Hostel fees</p>
          <h1 className="text-3xl font-bold tracking-tight">
            {data.year.label} fee account
          </h1>
          <p className="text-sm font-medium text-muted-foreground">
            {data.profile
              ? `${data.profile.rollNumber} · ${data.profile.branch}`
              : "No student profile linked to this account"}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link className="nb-btn nb-btn--secondary" href="/documents">
            Documents
          </Link>
          <Link className="nb-btn nb-btn--ghost" href="/dashboard">
            Dashboard
          </Link>
        </div>
      </header>

      {isStaff ? (
        <Card>
          <CardHeader>
            <CardTitle>Staff account</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p>
              Staff accounts do not have a student fee assignment. Use the fee
              manager to configure structures and verify payments.
            </p>
            {canManage ? (
              <Link className="nb-btn nb-btn--primary" href="/fees/manage">
                Open fee manager
              </Link>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {!data.profile && !isStaff ? (
        <Card>
          <CardHeader>
            <CardTitle>Complete your student profile</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p>
              Add your roll number, branch, year and reservation category before
              fees can be assigned.
            </p>
            <Link className="nb-btn nb-btn--primary" href="/apply">
              Complete profile
            </Link>
          </CardContent>
        </Card>
      ) : null}

      {data.profile ? (
        <section className="grid gap-4 sm:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Fee window</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              {data.window ? (
                <>
                  <p>
                    Opens {formatDate(data.window.feeOpensAt)} · closes{" "}
                    {formatDate(data.window.feeClosesAt)}
                  </p>
                  <span
                    className={
                      data.window.open
                        ? "nb-tag nb-tag--green"
                        : "nb-tag nb-tag--orange"
                    }
                  >
                    {data.window.open ? "Open for submissions" : "Closed"}
                  </span>
                </>
              ) : (
                <p className="text-muted-foreground">
                  Fee window is not configured yet.
                </p>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Allocation</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              {data.allocation ? (
                <>
                  <p className="font-bold">
                    {data.allocation.hostelName} ({data.allocation.hostelCode})
                  </p>
                  <p className="text-muted-foreground">
                    Room {data.allocation.roomNumber} · bed{" "}
                    {data.allocation.bedLabel}
                  </p>
                </>
              ) : (
                <p className="text-muted-foreground">
                  No active hostel allocation. Hostel fees apply to resident
                  students.
                </p>
              )}
              {data.category ? (
                <p className="text-xs font-bold">
                  Reservation category: {data.category.name}
                </p>
              ) : (
                <p className="nb-alert text-xs">
                  Reservation category not set. Contact the Accountant so the
                  correct fee can be assigned.
                </p>
              )}
            </CardContent>
          </Card>
        </section>
      ) : null}

      {data.assignment ? (
        <Card>
          <CardHeader>
            <CardTitle>Assigned fee</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-2xl font-bold">
                  {formatMoney(data.assignment.amount)}
                </p>
                <p className="text-muted-foreground">
                  {data.assignment.structure.hostelName} (
                  {data.assignment.structure.hostelCode}) ·{" "}
                  {data.assignment.structure.categoryName}
                </p>
              </div>
              <span className={statusClass(data.assignment.status)}>
                {data.assignment.status}
              </span>
            </div>
            {data.assignment.status === "rejected" ? (
              <p className="nb-alert" role="status">
                Your last submission was rejected. Check the details and submit
                a corrected proof.
              </p>
            ) : null}
            {pendingPayment ? (
              <p className="nb-alert nb-alert--success" role="status">
                Payment submitted. The Accountant will verify it and issue a
                receipt.
              </p>
            ) : null}
          </CardContent>
        </Card>
      ) : data.profile && !isStaff ? (
        <Card>
          <CardHeader>
            <CardTitle>No fee assigned yet</CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            The Accountant generates fee assignments for allocated students.
            Check back after the fee window opens.
          </CardContent>
        </Card>
      ) : null}

      {canSubmit && data.assignment ? (
        <PaymentForm
          assignment={data.assignment}
          onDone={() => utils.fees.mine.invalidate()}
        />
      ) : null}

      {data.profile ? <PaymentHistory payments={data.payments} /> : null}
    </main>
  );
}
