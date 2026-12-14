"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { Button, Card, CardContent, CardHeader, CardTitle } from "@hostel/ui";
import { trpc } from "@/lib/trpc";
import { useLocale } from "@/lib/locale";
import { placeLabel } from "@/lib/labels";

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
    month: "long",
    year: "numeric",
  });
}

export default function ReceiptPage() {
  const { t } = useLocale();
  const params = useParams<{ id: string }>();
  const receiptId = params?.id ?? "";
  const receipt = trpc.fees.receiptGet.useQuery(
    { receiptId },
    { enabled: Boolean(receiptId), retry: false },
  );

  if (receipt.isLoading) {
    return (
      <main className="mx-auto max-w-3xl px-6 py-12">
        {t("receipt.loading")}
      </main>
    );
  }

  if (receipt.error) {
    return (
      <main className="mx-auto max-w-3xl space-y-6 px-6 py-12">
        <Card>
          <CardHeader>
            <CardTitle>{t("receipt.notAvailable")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <p>{receipt.error.message}</p>
            <Link className="nb-btn nb-btn--primary" href="/fees">
              {t("receipt.backToFees")}
            </Link>
          </CardContent>
        </Card>
      </main>
    );
  }

  const data = receipt.data;
  if (!data) return null;

  return (
    <main className="mx-auto max-w-3xl space-y-6 px-6 py-12 print:max-w-none print:p-0">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link className="nb-btn nb-btn--ghost" href="/fees">
          {t("receipt.backToFees")}
        </Link>
        <Button type="button" onClick={() => window.print()}>
          {t("receipt.printSavePdf")}
        </Button>
      </div>

      <Card className="nb-card--paper print:border-0 print:shadow-none">
        <CardHeader className="border-b-4 border-nb-black">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-xs font-bold uppercase tracking-widest">
                Nivara
              </p>
              <CardTitle className="text-2xl">Fee payment receipt</CardTitle>
            </div>
            <div className="text-right text-sm font-bold">
              <p>Receipt no.</p>
              <p className="text-lg">{data.receipt.number}</p>
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-6 pt-6 text-sm">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1">
              <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Student
              </p>
              <p className="text-lg font-bold">{data.studentName}</p>
              <p>
                {data.rollNumber ? `Roll no. ${data.rollNumber} · ` : ""}
                {data.branch}
              </p>
            </div>
            <div className="space-y-1 sm:text-right">
              <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Issued
              </p>
              <p className="font-bold">{formatDate(data.receipt.issuedAt)}</p>
              <p>Academic year {data.year.label}</p>
            </div>
          </div>

          <div className="border-2 border-nb-black">
            <div className="nb-row border-0 border-b-2">
              <span>Hostel</span>
              <span className="font-bold">
                {placeLabel(data.hostel.name, data.hostel.code)}
              </span>
            </div>
            <div className="nb-row border-0 border-b-2">
              <span>Reservation category</span>
              <span className="font-bold">{data.category.name}</span>
            </div>
            <div className="nb-row border-0 border-b-2">
              <span>Payment date</span>
              <span className="font-bold">
                {formatDate(data.payment.paidAt)}
              </span>
            </div>
            <div className="nb-row border-0 border-b-2">
              <span>Mode</span>
              <span className="font-bold">{data.payment.mode}</span>
            </div>
            <div className="nb-row border-0 border-b-2">
              <span>Payer name</span>
              <span className="font-bold">{data.payment.payerName ?? "-"}</span>
            </div>
            <div className="nb-row border-0 border-b-2">
              <span>Transaction reference</span>
              <span className="font-bold">
                {data.payment.transactionRef ?? "-"}
              </span>
            </div>
            <div className="nb-row border-0 bg-nb-yellow">
              <span className="text-base font-bold">Amount paid</span>
              <span className="text-xl font-bold">
                {formatMoney(data.payment.amount)}
              </span>
            </div>
          </div>

          <p className="text-xs font-medium text-muted-foreground">
            Computer-generated receipt. Fee payment is subject to verification
            by the hostel Accountant. Keep this receipt for your records.
          </p>
        </CardContent>
      </Card>
    </main>
  );
}
