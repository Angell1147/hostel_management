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
import { useLocale } from "@/lib/locale";
import { formatDate, formatMoney } from "@/lib/format";
import { ExportLinks } from "@/components/export-links";
import { LoadError, isSignedOut } from "@/components/load-error";
import { enumLabel, placeLabel, rollLabel } from "@/lib/labels";
import { hasStudentRole } from "@/lib/roles";

const STATUS_CLASS: Record<string, string> = {
  unpaid: "nb-tag nb-tag--orange",
  submitted: "nb-tag nb-tag--yellow",
  verified: "nb-tag nb-tag--green",
  rejected: "nb-tag",
};

function statusClass(status: string) {
  return STATUS_CLASS[status] ?? "nb-tag";
}

function toLocalInput(value: string | Date) {
  const date = new Date(value);
  const offset = date.getTimezoneOffset();
  return new Date(date.getTime() - offset * 60_000).toISOString().slice(0, 16);
}

export default function FeeManagerPage() {
  const { t, locale } = useLocale();
  const utils = trpc.useUtils();
  const me = trpc.auth.me.useQuery(undefined, { retry: false });
  const structures = trpc.fees.structures.useQuery(undefined, { retry: false });
  const assignments = trpc.fees.assignments.useQuery({}, { retry: false });
  const payments = trpc.fees.payments.useQuery({}, { retry: false });
  const hostels = trpc.hostels.list.useQuery(undefined, { retry: false });
  const categories = trpc.fees.categories.useQuery(undefined, { retry: false });
  const roles = me.data?.assignments.map((assignment) => assignment.role) ?? [];
  const isAdmin = roles.includes("administrator");
  // Show only the documents this user verifies: fee proofs for the Accountant,
  // personal documents for the Rector, everything for the Administrator (or a
  // user holding both roles). Otherwise the Accountant saw Rector-only rows
  // counted as "awaiting action" with no way to act on them.
  const documentScope =
    isAdmin || (roles.includes("accountant") && roles.includes("rector"))
      ? "all"
      : roles.includes("rector")
        ? "other"
        : "fee";
  const documents = trpc.fees.documentsQueue.useQuery(
    { scope: documentScope },
    { retry: false, enabled: me.isSuccess },
  );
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
      setMessage(t("feesManage.structureSaved"));
      setAmount("");
      invalidateFees();
    },
  });

  const remove = trpc.fees.removeStructure.useMutation({
    onSuccess: () => {
      setMessage(t("feesManage.structureRemoved"));
      invalidateFees();
    },
  });

  const generate = trpc.fees.generateAssignments.useMutation({
    onSuccess: (result) => {
      setMessage(
        t("feesManage.assignmentsGenerated", {
          created: result.created,
          updated: result.updated,
          skipped: result.skipped,
          missing: result.missing.length,
        }),
      );
      invalidateFees();
    },
  });

  const setCategory = trpc.fees.setStudentCategory.useMutation({
    onSuccess: () => {
      setMessage(t("feesManage.categoryUpdated"));
      utils.fees.assignments.invalidate();
    },
  });

  const verifyPayment = trpc.fees.verifyPayment.useMutation({
    onSuccess: (result) => {
      setMessage(
        result.receipt
          ? t("feesManage.paymentVerified", {
              number: result.receipt.number,
            })
          : t("feesManage.paymentRejected"),
      );
      invalidateFees();
    },
  });

  const verifyDocument = trpc.fees.verifyDocument.useMutation({
    onSuccess: () => {
      setMessage(t("feesManage.documentStatusUpdated"));
      utils.fees.documentsQueue.invalidate();
    },
  });

  const updateFeeWindow = trpc.settings.updateWindow.useMutation({
    onSuccess: () => {
      setMessage(t("feesManage.feeWindowUpdated"));
      utils.settings.get.invalidate();
      utils.fees.mine.invalidate();
    },
  });

  if (me.isLoading) {
    return (
      <main className="mx-auto max-w-6xl px-6 py-12">
        {t("feesManage.loading")}
      </main>
    );
  }

  if (me.error && !isSignedOut(me.error)) {
    return <LoadError onRetry={() => void me.refetch()} />;
  }

  if (me.error) {
    return (
      <main className="mx-auto max-w-3xl space-y-6 px-6 py-12">
        <Card>
          <CardHeader>
            <CardTitle>{t("feesManage.signInRequired")}</CardTitle>
          </CardHeader>
          <CardContent>
            <Link className="nb-btn nb-btn--primary" href="/login">
              {t("feesManage.goToSignIn")}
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
            <CardTitle>{t("feesManage.title")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p>{t("feesManage.consoleForRoles")}</p>
            <Link className="nb-btn nb-btn--primary" href="/dashboard">
              {t("feesManage.backToDashboard")}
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
          <p className="nb-tag nb-tag--yellow">{t("feesManage.badge")}</p>
          <h1 className="text-3xl font-bold tracking-tight">
            {t("feesManage.heading")}
          </h1>
          <p className="text-sm font-medium text-muted-foreground">
            {t("feesManage.pendingSummary", {
              payments: pendingPayments.length,
              documents: pendingDocuments.length,
            })}
          </p>
          <Link className="nb-link text-sm" href="/dashboard">
            {t("shared.backToDashboard")}
          </Link>
        </div>
        {/* Only staff who are also students have a fee account of their own. */}
        {hasStudentRole(roles) ? (
          <div className="flex flex-wrap gap-2">
            <Link className="nb-btn nb-btn--secondary" href="/fees">
              {t("feesManage.myFees")}
            </Link>
          </div>
        ) : null}
      </header>

      {message ? (
        <p className="nb-alert nb-alert--success" role="status">
          {message}
        </p>
      ) : null}

      {canManage ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("feesManage.csvExports")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p className="text-muted-foreground">
              {t("feesManage.csvExportsDescription")}
            </p>
            <ExportLinks
              links={[
                {
                  type: "fees",
                  dataset: "payments",
                  label: t("feesManage.paymentsCsv"),
                },
                {
                  type: "fees",
                  dataset: "receipts",
                  label: t("feesManage.receiptsCsv"),
                },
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
            <CardTitle>{t("feesManage.feeStructures")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-4">
              <div className="space-y-1">
                <Label htmlFor="structureHostel">{t("feesManage.hostel")}</Label>
                <select
                  id="structureHostel"
                  className="nb-input"
                  value={hostelId}
                  onChange={(event) => setHostelId(event.target.value)}
                >
                  <option value="">{t("feesManage.selectHostel")}</option>
                  {(hostels.data ?? []).map((hostel) => (
                    <option key={hostel.id} value={hostel.id}>
                      {placeLabel(hostel.name, hostel.code)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="structureCategory">
                  {t("feesManage.category")}
                </Label>
                <select
                  id="structureCategory"
                  className="nb-input"
                  value={categoryId}
                  onChange={(event) => setCategoryId(event.target.value)}
                >
                  <option value="">{t("feesManage.selectCategory")}</option>
                  {(categories.data ?? []).map((category) => (
                    <option key={category.id} value={category.id}>
                      {category.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="structureAmount">{t("feesManage.amount")}</Label>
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
                  {upsert.isPending
                    ? t("feesManage.saving")
                    : t("feesManage.saveStructure")}
                </Button>
              </div>
            </div>

            <div className="space-y-2">
              {(structures.data ?? []).length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  {t("feesManage.noStructures")}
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
                    {t("feesManage.remove")}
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
            <CardTitle>{t("feesManage.generateAssignments")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p className="text-muted-foreground">
              {t("feesManage.generateDescription")}
            </p>
            <Button
              type="button"
              disabled={generate.isPending}
              onClick={() => generate.mutate({})}
            >
              {generate.isPending
                ? t("feesManage.generating")
                : t("feesManage.generateForYear")}
            </Button>
            {generate.data?.missing.length ? (
              <div className="space-y-1">
                <p className="font-bold">{t("feesManage.missingStructures")}</p>
                {generate.data.missing.map((row) => (
                  <p key={`${row.studentName}-${row.rollNumber ?? row.hostelCode}`} className="text-xs">
                    {rollLabel(t, row.rollNumber)} · {row.studentName} · {row.hostelCode}
                  </p>
                ))}
              </div>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>{t("feesManage.feeAssignments")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {(assignments.data ?? []).length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {t("feesManage.noAssignments")}
            </p>
          ) : null}
          {(assignments.data ?? []).map((assignment) => (
            <div key={assignment.id} className="nb-row">
              <div className="min-w-0 space-y-1">
                <p className="text-sm font-bold">
                  {rollLabel(t, assignment.rollNumber)} · {assignment.studentName}
                </p>
                <p className="text-xs font-medium text-muted-foreground">
                  {assignment.hostelCode} · {assignment.categoryName} ·{" "}
                  {formatMoney(assignment.amount)}
                </p>
                <span className={statusClass(assignment.status)}>
                  {enumLabel(t, assignment.status)}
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
          <CardTitle>{t("feesManage.paymentVerification")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {(payments.data ?? []).length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {t("feesManage.noPayments")}
            </p>
          ) : null}
          {(payments.data ?? []).map((payment) => (
            <div key={payment.id} className="nb-row">
              <div className="min-w-0 space-y-1">
                <p className="text-sm font-bold">
                  {rollLabel(t, payment.rollNumber)} · {payment.studentName} ·{" "}
                  {formatMoney(payment.amount)}
                </p>
                <p className="text-xs font-medium text-muted-foreground">
                  {payment.hostelCode} · {payment.categoryName} ·{" "}
                  {t("feesManage.paidOn", {
                    date: formatDate(payment.paidAt, locale),
                  })}{" "}
                  ·{" "}
                  {payment.payerName ?? t("feesManage.noPayerName")}
                </p>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className={statusClass(payment.status)}>
                    {enumLabel(t, payment.status)}
                  </span>
                  {payment.transactionRef ? (
                    <span>
                      {t("feesManage.ref", {
                        ref: payment.transactionRef,
                      })}
                    </span>
                  ) : null}
                  {payment.receiptUrl ? (
                    <a
                      className="nb-link"
                      href={payment.receiptUrl}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {t("feesManage.proof")}
                    </a>
                  ) : null}
                  {payment.receiptId ? (
                    <Link
                      className="nb-link"
                      href={`/fees/receipts/${payment.receiptId}`}
                    >
                      {t("feesManage.receiptNumber", {
                        number: payment.receiptNumber ?? "",
                      })}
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
                    {t("feesManage.verify")}
                  </Button>
                  <Button
                    type="button"
                    variant="destructive"
                    className="nb-btn--sm"
                    disabled={verifyPayment.isPending}
                    onClick={() => {
                      const reason =
                        window.prompt(
                          t("feesManage.rejectReasonPrompt"),
                          t("feesManage.rejectReasonDefault"),
                        ) ?? "";
                      verifyPayment.mutate({
                        paymentId: payment.id,
                        approve: false,
                        reason,
                      });
                    }}
                  >
                    {t("feesManage.reject")}
                  </Button>
                </div>
              ) : null}
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("feesManage.documentsVault")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {(documents.data ?? []).length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {t("feesManage.noDocuments")}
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
                    {rollLabel(t, document.rollNumber)} · {document.studentName}
                  </p>
                  <p className="text-xs font-medium text-muted-foreground">
                    {enumLabel(t, document.type)} ·{" "}
                    {formatDate(document.createdAt, locale)}
                  </p>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span
                      className={
                        document.verified
                          ? "nb-tag nb-tag--green"
                          : "nb-tag nb-tag--orange"
                      }
                    >
                      {document.verified
                        ? t("feesManage.verified")
                        : t("feesManage.pending")}
                    </span>
                    <a
                      className="nb-link"
                      href={document.fileUrl}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {t("feesManage.open")}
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
                    {document.verified
                      ? t("feesManage.unverify")
                      : t("feesManage.verify")}
                  </Button>
                ) : (
                  <span className="text-xs font-bold text-muted-foreground">
                    {document.type === "fee_proof"
                      ? t("feesManage.accountant")
                      : t("feesManage.rector")}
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
