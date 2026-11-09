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
import { trpc } from "@/lib/trpc";
import { ExportLinks } from "@/components/export-links";

const STATUS_CLASS: Record<string, string> = {
  unpaid: "nb-tag nb-tag--orange",
  submitted: "nb-tag nb-tag--yellow",
  verified: "nb-tag nb-tag--green",
  rejected: "nb-tag",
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

function toLocalInput(value: string | Date) {
  const date = new Date(value);
  const offset = date.getTimezoneOffset();
  return new Date(date.getTime() - offset * 60_000).toISOString().slice(0, 16);
}

export default function FeeManagerPage() {
  const utils = trpc.useUtils();
  const me = trpc.auth.me.useQuery(undefined, { retry: false });
  const structures = trpc.fees.structures.useQuery(undefined, { retry: false });
  const assignments = trpc.fees.assignments.useQuery({}, { retry: false });
  const payments = trpc.fees.payments.useQuery({}, { retry: false });
  const documents = trpc.fees.documentsQueue.useQuery(
    { scope: "all" },
    { retry: false },
  );
  const hostels = trpc.hostels.list.useQuery(undefined, { retry: false });
  const categories = trpc.fees.categories.useQuery(undefined, { retry: false });
  const roles = me.data?.assignments.map((assignment) => assignment.role) ?? [];
  const isAdmin = roles.includes("administrator");
  const settings = trpc.settings.get.useQuery(undefined, {
    enabled: isAdmin,
    retry: false,
  });

  const [hostelId, setHostelId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [amount, setAmount] = useState("");
  const [feeOpensAt, setFeeOpensAt] = useState("");
  const [feeClosesAt, setFeeClosesAt] = useState("");
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    const window = settings.data?.window;
    if (!window) return;
    setFeeOpensAt(toLocalInput(window.feeOpensAt));
    setFeeClosesAt(toLocalInput(window.feeClosesAt));
  }, [settings.data]);

  const invalidateFees = () => {
    utils.fees.structures.invalidate();
    utils.fees.assignments.invalidate();
    utils.fees.payments.invalidate();
  };

  const upsert = trpc.fees.upsertStructure.useMutation({
    onSuccess: () => {
      setMessage("Fee structure saved.");
      setAmount("");
      invalidateFees();
    },
  });

  const remove = trpc.fees.removeStructure.useMutation({
    onSuccess: () => {
      setMessage("Fee structure removed.");
      invalidateFees();
    },
  });

  const generate = trpc.fees.generateAssignments.useMutation({
    onSuccess: (result) => {
      setMessage(
        `Assignments: ${result.created} created, ${result.updated} updated, ${result.skipped} skipped, ${result.missing.length} missing structures.`,
      );
      invalidateFees();
    },
  });

  const setCategory = trpc.fees.setStudentCategory.useMutation({
    onSuccess: () => {
      setMessage(
        "Student category updated. Regenerate assignments to apply it.",
      );
      utils.fees.assignments.invalidate();
    },
  });

  const verifyPayment = trpc.fees.verifyPayment.useMutation({
    onSuccess: (result) => {
      setMessage(
        result.receipt
          ? `Payment verified. Receipt ${result.receipt.number} issued.`
          : "Payment rejected. Student can resubmit.",
      );
      invalidateFees();
    },
  });

  const verifyDocument = trpc.fees.verifyDocument.useMutation({
    onSuccess: () => {
      setMessage("Document status updated.");
      utils.fees.documentsQueue.invalidate();
    },
  });

  const updateFeeWindow = trpc.settings.updateWindow.useMutation({
    onSuccess: () => {
      setMessage("Fee window updated.");
      utils.settings.get.invalidate();
      utils.fees.mine.invalidate();
    },
  });

  if (me.isLoading) {
    return (
      <main className="mx-auto max-w-6xl px-6 py-12">
        Loading fee manager...
      </main>
    );
  }

  if (me.error) {
    return (
      <main className="mx-auto max-w-3xl space-y-6 px-6 py-12">
        <Card>
          <CardHeader>
            <CardTitle>Sign in required</CardTitle>
          </CardHeader>
          <CardContent>
            <Link className="nb-btn nb-btn--primary" href="/login">
              Go to sign in
            </Link>
          </CardContent>
        </Card>
      </main>
    );
  }

  const canManage =
    roles.includes("accountant") || roles.includes("administrator");
  const canStructure =
    roles.includes("rector") || roles.includes("administrator");
  const isStaff = roles.some((role) =>
    ["accountant", "rector", "administrator"].includes(role),
  );

  if (!isStaff) {
    return (
      <main className="mx-auto max-w-3xl space-y-6 px-6 py-12">
        <Card>
          <CardHeader>
            <CardTitle>Fee manager</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p>This console is for the Accountant, Rector and Administrator.</p>
            <Link className="nb-btn nb-btn--primary" href="/dashboard">
              Back to dashboard
            </Link>
          </CardContent>
        </Card>
      </main>
    );
  }

  const pendingPayments = (payments.data ?? []).filter(
    (payment) => payment.status === "submitted",
  );
  const pendingDocuments = (documents.data ?? []).filter(
    (document) => !document.verified,
  );

  return (
    <main className="mx-auto max-w-6xl space-y-8 px-6 py-12">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2">
          <p className="nb-tag nb-tag--yellow">Fee manager</p>
          <h1 className="text-3xl font-bold tracking-tight">
            Structures, assignments & verification
          </h1>
          <p className="text-sm font-medium text-muted-foreground">
            {pendingPayments.length} payments and {pendingDocuments.length}{" "}
            documents awaiting action.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link className="nb-btn nb-btn--secondary" href="/fees">
            My fees
          </Link>
          <Link className="nb-btn nb-btn--ghost" href="/dashboard">
            Dashboard
          </Link>
        </div>
      </header>

      {message ? (
        <p className="nb-alert nb-alert--success" role="status">
          {message}
        </p>
      ) : null}

      {canManage ? (
        <Card>
          <CardHeader>
            <CardTitle>CSV exports</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p className="text-muted-foreground">
              Download the fee verification queue and issued receipts.
            </p>
            <ExportLinks
              links={[
                { type: "fees", dataset: "payments", label: "Payments CSV" },
                { type: "fees", dataset: "receipts", label: "Receipts CSV" },
              ]}
            />
          </CardContent>
        </Card>
      ) : null}

      {upsert.error ||
      remove.error ||
      generate.error ||
      setCategory.error ||
      verifyPayment.error ||
      verifyDocument.error ? (
        <p className="nb-alert" role="alert">
          {
            (
              upsert.error ??
              remove.error ??
              generate.error ??
              setCategory.error ??
              verifyPayment.error ??
              verifyDocument.error
            )?.message
          }
        </p>
      ) : null}

      {canStructure ? (
        <Card>
          <CardHeader>
            <CardTitle>Fee structures</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-4">
              <div className="space-y-1">
                <Label htmlFor="structureHostel">Hostel</Label>
                <select
                  id="structureHostel"
                  className="nb-input"
                  value={hostelId}
                  onChange={(event) => setHostelId(event.target.value)}
                >
                  <option value="">Select hostel</option>
                  {(hostels.data ?? []).map((hostel) => (
                    <option key={hostel.id} value={hostel.id}>
                      {hostel.code} - {hostel.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="structureCategory">Category</Label>
                <select
                  id="structureCategory"
                  className="nb-input"
                  value={categoryId}
                  onChange={(event) => setCategoryId(event.target.value)}
                >
                  <option value="">Select category</option>
                  {(categories.data ?? []).map((category) => (
                    <option key={category.id} value={category.id}>
                      {category.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="structureAmount">Amount (₹)</Label>
                <Input
                  id="structureAmount"
                  type="number"
                  step="0.01"
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                />
              </div>
              <div className="flex items-end">
                <Button
                  type="button"
                  className="w-full"
                  disabled={
                    upsert.isPending || !hostelId || !categoryId || !amount
                  }
                  onClick={() =>
                    upsert.mutate({
                      hostelId,
                      categoryId,
                      amount: Number(amount),
                    })
                  }
                >
                  {upsert.isPending ? "Saving..." : "Save structure"}
                </Button>
              </div>
            </div>

            <div className="space-y-2">
              {(structures.data ?? []).length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  No fee structures configured for the active year.
                </p>
              ) : null}
              {(structures.data ?? []).map((structure) => (
                <div key={structure.id} className="nb-row">
                  <div className="text-sm">
                    <span className="font-bold">
                      {structure.hostelCode} · {structure.categoryName}
                    </span>
                    <span className="ml-2 font-bold">
                      {formatMoney(structure.amount)}
                    </span>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    className="nb-btn--sm"
                    disabled={remove.isPending}
                    onClick={() => remove.mutate({ structureId: structure.id })}
                  >
                    Remove
                  </Button>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      ) : null}

      {canManage ? (
        <Card>
          <CardHeader>
            <CardTitle>Generate assignments</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p className="text-muted-foreground">
              Creates one fee assignment per actively allocated student using
              their hostel and reservation category. Unset categories fall back
              to OPEN. Submitted and verified assignments are left unchanged.
            </p>
            <Button
              type="button"
              disabled={generate.isPending}
              onClick={() => generate.mutate({})}
            >
              {generate.isPending
                ? "Generating..."
                : "Generate for active year"}
            </Button>
            {generate.data?.missing.length ? (
              <div className="space-y-1">
                <p className="font-bold">Missing structures</p>
                {generate.data.missing.map((row) => (
                  <p key={row.rollNumber} className="text-xs">
                    {row.rollNumber} · {row.studentName} · {row.hostelCode}
                  </p>
                ))}
              </div>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Fee assignments</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {(assignments.data ?? []).length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No assignments generated yet.
            </p>
          ) : null}
          {(assignments.data ?? []).map((assignment) => (
            <div key={assignment.id} className="nb-row">
              <div className="min-w-0 space-y-1">
                <p className="text-sm font-bold">
                  {assignment.rollNumber} · {assignment.studentName}
                </p>
                <p className="text-xs font-medium text-muted-foreground">
                  {assignment.hostelCode} · {assignment.categoryName} ·{" "}
                  {formatMoney(assignment.amount)}
                </p>
                <span className={statusClass(assignment.status)}>
                  {assignment.status}
                </span>
              </div>
              {canManage ? (
                <select
                  className="nb-input max-w-40 text-xs"
                  value={assignment.categoryId}
                  disabled={
                    setCategory.isPending || assignment.status === "verified"
                  }
                  onChange={(event) =>
                    setCategory.mutate({
                      studentId: assignment.studentId,
                      categoryId: event.target.value,
                    })
                  }
                >
                  {(categories.data ?? []).map((category) => (
                    <option key={category.id} value={category.id}>
                      {category.name}
                    </option>
                  ))}
                </select>
              ) : null}
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Payment verification</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {(payments.data ?? []).length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No payment submissions yet.
            </p>
          ) : null}
          {(payments.data ?? []).map((payment) => (
            <div key={payment.id} className="nb-row">
              <div className="min-w-0 space-y-1">
                <p className="text-sm font-bold">
                  {payment.rollNumber} · {payment.studentName} ·{" "}
                  {formatMoney(payment.amount)}
                </p>
                <p className="text-xs font-medium text-muted-foreground">
                  {payment.hostelCode} · {payment.categoryName} · paid{" "}
                  {formatDate(payment.paidAt)} ·{" "}
                  {payment.payerName ?? "no payer name"}
                </p>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className={statusClass(payment.status)}>
                    {payment.status}
                  </span>
                  {payment.transactionRef ? (
                    <span>ref {payment.transactionRef}</span>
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
                  {payment.receiptId ? (
                    <Link
                      className="nb-link"
                      href={`/fees/receipts/${payment.receiptId}`}
                    >
                      Receipt {payment.receiptNumber}
                    </Link>
                  ) : null}
                </div>
              </div>
              {canManage && payment.status === "submitted" ? (
                <div className="flex shrink-0 flex-wrap gap-2">
                  <Button
                    type="button"
                    className="nb-btn--sm"
                    disabled={verifyPayment.isPending}
                    onClick={() =>
                      verifyPayment.mutate({
                        paymentId: payment.id,
                        approve: true,
                      })
                    }
                  >
                    Verify
                  </Button>
                  <Button
                    type="button"
                    variant="destructive"
                    className="nb-btn--sm"
                    disabled={verifyPayment.isPending}
                    onClick={() => {
                      const reason =
                        window.prompt(
                          "Reason for rejection",
                          "Details do not match",
                        ) ?? "";
                      verifyPayment.mutate({
                        paymentId: payment.id,
                        approve: false,
                        reason,
                      });
                    }}
                  >
                    Reject
                  </Button>
                </div>
              ) : null}
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Documents vault</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {(documents.data ?? []).length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No student documents uploaded yet.
            </p>
          ) : null}
          {(documents.data ?? []).map((document) => {
            const canVerify =
              roles.includes("administrator") ||
              (document.type === "fee_proof"
                ? roles.includes("accountant")
                : roles.includes("rector"));

            return (
              <div key={document.id} className="nb-row">
                <div className="min-w-0 space-y-1">
                  <p className="text-sm font-bold">
                    {document.rollNumber} · {document.studentName}
                  </p>
                  <p className="text-xs font-medium text-muted-foreground">
                    {document.type.replaceAll("_", " ")} ·{" "}
                    {formatDate(document.createdAt)}
                  </p>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span
                      className={
                        document.verified
                          ? "nb-tag nb-tag--green"
                          : "nb-tag nb-tag--orange"
                      }
                    >
                      {document.verified ? "verified" : "pending"}
                    </span>
                    <a
                      className="nb-link"
                      href={document.fileUrl}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Open
                    </a>
                  </div>
                </div>
                {canVerify ? (
                  <Button
                    type="button"
                    variant={document.verified ? "ghost" : "secondary"}
                    className="nb-btn--sm"
                    disabled={verifyDocument.isPending}
                    onClick={() =>
                      verifyDocument.mutate({
                        documentId: document.id,
                        verified: !document.verified,
                      })
                    }
                  >
                    {document.verified ? "Unverify" : "Verify"}
                  </Button>
                ) : (
                  <span className="text-xs font-bold text-muted-foreground">
                    {document.type === "fee_proof" ? "Accountant" : "Rector"}
                  </span>
                )}
              </div>
            );
          })}
        </CardContent>
      </Card>
    </main>
  );
}
