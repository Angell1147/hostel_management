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
import { useLocale } from "@/lib/locale";
import { formatDate, formatDateTime, formatMoney } from "@/lib/format";
import { hasStaffRole, hasStudentRole } from "@/lib/roles";
import { enumLabel, placeLabel, rollLabel } from "@/lib/labels";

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
  const { t } = useLocale();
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
        <CardTitle>{t("fees.submitPaymentProof")}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm font-medium text-muted-foreground">
          {t("fees.paymentInstructions")}
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <Label htmlFor="payerName">{t("fees.nameOnPayment")}</Label>
            <Input
              id="payerName"
              value={payerName}
              onChange={(event) => setPayerName(event.target.value)}
              placeholder={t("fees.payerNamePlaceholder")}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="amount">{t("fees.amountLabel")}</Label>
            <Input
              id="amount"
              type="number"
              step="0.01"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="paidAt">{t("fees.paymentDate")}</Label>
            <Input
              id="paidAt"
              type="date"
              max={todayClient()}
              value={paidAt}
              onChange={(event) => setPaidAt(event.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="transactionRef">{t("fees.transactionReference")}</Label>
            <Input
              id="transactionRef"
              value={transactionRef}
              onChange={(event) => setTransactionRef(event.target.value)}
              placeholder={t("fees.transactionRefPlaceholder")}
            />
          </div>
          <div className="space-y-1 sm:col-span-2">
            <Label htmlFor="receiptUrl">{t("fees.receiptUrlLabel")}</Label>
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
          {submit.isPending ? t("fees.submitting") : t("fees.submitForVerification")}
        </Button>
      </CardContent>
    </Card>
  );
}

function PaymentHistory({ payments }: { payments: PaymentRow[] }) {
  const { t, locale } = useLocale();
  if (payments.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>{t("fees.paymentHistory")}</CardTitle>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground">
          {t("fees.noPaymentsYet")}
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("fees.paymentHistory")}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-2">
        {payments.map((payment) => (
          <div key={payment.id} className="nb-row">
            <div className="min-w-0 space-y-1">
              <p className="text-sm font-bold">
                {formatMoney(payment.amount)} · {formatDate(payment.paidAt, locale)}
              </p>
              <p className="truncate text-xs font-medium text-muted-foreground">
                {payment.payerName ?? t("fees.payerNameMissing")}
                {payment.transactionRef
                  ? t("fees.transactionRefSuffix", {
                      ref: payment.transactionRef,
                    })
                  : ""}
              </p>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className={statusClass(payment.status)}>
                  {enumLabel(t, payment.status)}
                </span>
                {payment.receiptId ? (
                  <Link
                    className="nb-link"
                    href={`/fees/receipts/${payment.receiptId}`}
                  >
                    {t("fees.receiptLink", {
                      number: payment.receiptNumber ?? "",
                    })}
                  </Link>
                ) : null}
                {payment.receiptUrl ? (
                  <a
                    className="nb-link"
                    href={payment.receiptUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {t("fees.proof")}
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
  const { t, locale } = useLocale();
  const utils = trpc.useUtils();
  const mine = trpc.fees.mine.useQuery(undefined, { retry: false });
  const me = trpc.auth.me.useQuery(undefined, { retry: false });

  if (mine.isLoading || me.isLoading) {
    return (
      <main className="mx-auto max-w-5xl px-6 py-12">
        {t("fees.loadingAccount")}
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
              {unauthorized
                ? t("fees.signInRequired")
                : t("fees.couldNotLoad")}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <p>
              {unauthorized
                ? t("fees.signInToView")
                : mine.error.message}
            </p>
            <Link
              className="nb-btn nb-btn--primary"
              href={unauthorized ? "/login" : "/dashboard"}
            >
              {unauthorized
                ? t("fees.goToSignIn")
                : t("fees.backToDashboard")}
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
          <p className="nb-tag nb-tag--yellow">{t("fees.hostelFees")}</p>
          <h1 className="text-3xl font-bold tracking-tight">
            {t("fees.yearFeeAccount", { year: data.year.label })}
          </h1>
          <p className="text-sm font-medium text-muted-foreground">
            {data.profile
              ? `${rollLabel(t, data.profile.rollNumber)} · ${data.profile.branch}`
              : t("fees.noStudentProfile")}
          </p>
          <Link className="nb-link text-sm" href="/dashboard">
            {t("shared.backToDashboard")}
          </Link>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link className="nb-btn nb-btn--secondary" href="/documents">
            {t("fees.documents")}
          </Link>
        </div>
      </header>

      {isStaff ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("fees.staffAccount")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p>{t("fees.staffAccountMessage")}</p>
            {canManage ? (
              <Link className="nb-btn nb-btn--primary" href="/fees/manage">
                {t("fees.openFeeManager")}
              </Link>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {!data.profile && !isStaff ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("fees.completeProfileTitle")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p>{t("fees.completeProfileMessage")}</p>
            <Link className="nb-btn nb-btn--primary" href="/apply">
              {t("fees.completeProfile")}
            </Link>
          </CardContent>
        </Card>
      ) : null}

      {data.profile ? (
        <section className="grid gap-4 sm:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>
                {data.window?.source === "offer"
                  ? t("fees.feeDeadline")
                  : t("fees.feeWindow")}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              {data.window ? (
                <>
                  {/* An offer-based window runs from the bed offer to its expiry (D-138). */}
                  <p>
                    {data.window.source === "global"
                      ? t("fees.windowOpensCloses", {
                          opens: formatDate(data.window.feeOpensAt, locale),
                          closes: formatDate(data.window.feeClosesAt, locale),
                        })
                      : data.window.awaitingAcceptance
                        ? t("fees.acceptOfferFirst", {
                            closes: formatDateTime(data.window.feeClosesAt, locale),
                          })
                        : t("fees.offerDeadline", {
                            closes: formatDateTime(data.window.feeClosesAt, locale),
                          })}
                  </p>
                  {/* Once the fee is verified the window state no longer applies to this student. */}
                  {data.assignment?.status === "verified" ? (
                    <span className="nb-tag nb-tag--green">{t("fees.nothingDue")}</span>
                  ) : data.window.awaitingAcceptance ? (
                    <span className="nb-tag nb-tag--yellow">{t("fees.awaitingAcceptance")}</span>
                  ) : (
                    <span
                      className={
                        data.window.open
                          ? "nb-tag nb-tag--green"
                          : "nb-tag nb-tag--orange"
                      }
                    >
                      {data.window.open
                        ? t("fees.openForSubmissions")
                        : t("fees.closed")}
                    </span>
                  )}
                </>
              ) : (
                <p className="text-muted-foreground">
                  {t("fees.windowNotConfigured")}
                </p>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>{t("fees.allocation")}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              {data.allocation ? (
                <>
                  <p className="font-bold">
                    {placeLabel(data.allocation.hostelName, data.allocation.hostelCode)}
                  </p>
                  <p className="text-muted-foreground">
                    {t("fees.roomBed", {
                      room: data.allocation.roomNumber,
                      bed: data.allocation.bedLabel,
                    })}
                  </p>
                </>
              ) : (
                <p className="text-muted-foreground">
                  {t("fees.noAllocation")}
                </p>
              )}
              {data.category ? (
                <p className="text-xs font-bold">
                  {t("fees.reservationCategory", {
                    name: data.category.name,
                  })}
                </p>
              ) : (
                <p className="nb-alert text-xs">
                  {t("fees.categoryNotSet")}
                </p>
              )}
            </CardContent>
          </Card>
        </section>
      ) : null}

      {data.assignment ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("fees.assignedFee")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-2xl font-bold">
                  {formatMoney(data.assignment.amount)}
                </p>
                <p className="text-muted-foreground">
                  {placeLabel(
                    data.assignment.structure.hostelName,
                    data.assignment.structure.hostelCode,
                  )}{" "}
                  ·{" "}
                  {data.assignment.structure.categoryName}
                </p>
              </div>
              <span className={statusClass(data.assignment.status)}>
                {enumLabel(t, data.assignment.status)}
              </span>
            </div>
            {data.assignment.status === "rejected" ? (
              <p className="nb-alert" role="status">
                {t("fees.rejectedMessage")}
              </p>
            ) : null}
            {pendingPayment ? (
              <p className="nb-alert nb-alert--success" role="status">
                {t("fees.paymentSubmittedMessage")}
              </p>
            ) : null}
          </CardContent>
        </Card>
      ) : data.profile && !isStaff ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("fees.noFeeAssignedTitle")}</CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            {t("fees.noFeeAssignedMessage")}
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
