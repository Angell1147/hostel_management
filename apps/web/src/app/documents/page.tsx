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
import { hasStaffRole, hasStudentRole } from "@/lib/roles";
import { useLocale } from "@/lib/locale";

// Fee payment proof is submitted with the payment on /fees (one queue for the
// Accountant), so it is not offered here. Older fee_proof rows still list.
const DOCUMENT_TYPES = [
  "admission_letter",
  "marksheet",
  "id_proof",
  "photo",
  "medical",
  "other",
] as const;

const TYPE_KEY: Record<string, string> = {
  fee_proof: "doc.typeFeeProof",
  admission_letter: "doc.typeAdmissionLetter",
  marksheet: "doc.typeMarksheet",
  id_proof: "doc.typeIdProof",
  photo: "doc.typePhoto",
  medical: "doc.typeMedical",
  other: "doc.typeOther",
};

export default function DocumentsPage() {
  const utils = trpc.useUtils();
  const { t } = useLocale();
  const profile = trpc.students.myProfile.useQuery(undefined, { retry: false });
  const me = trpc.auth.me.useQuery(undefined, { retry: false });
  const [type, setType] =
    useState<(typeof DOCUMENT_TYPES)[number]>("admission_letter");
  const [fileUrl, setFileUrl] = useState("");
  const [message, setMessage] = useState<string | null>(null);

  const typeLabel = (value: string) => {
    const key = TYPE_KEY[value];
    return key ? t(key as Parameters<typeof t>[0]) : value;
  };

  const add = trpc.students.addDocument.useMutation({
    onSuccess: () => {
      setFileUrl("");
      setMessage(t("doc.documentSaved"));
      utils.students.myProfile.invalidate();
    },
  });

  const remove = trpc.students.removeDocument.useMutation({
    onSuccess: () => {
      setMessage(t("doc.documentRemoved"));
      utils.students.myProfile.invalidate();
    },
  });

  if (profile.isLoading || me.isLoading) {
    return (
      <main className="mx-auto max-w-4xl px-6 py-12">
        {t("doc.loading")}
      </main>
    );
  }

  if (profile.error) {
    const unauthorized = profile.error.data?.code === "UNAUTHORIZED";
    return (
      <main className="mx-auto max-w-3xl space-y-6 px-6 py-12">
        <Card>
          <CardHeader>
            <CardTitle>
              {unauthorized ? t("doc.signInRequired") : t("doc.loadError")}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <p>
              {unauthorized
                ? t("doc.unauthorized")
                : profile.error.message}
            </p>
            <Link
              className="nb-btn nb-btn--primary"
              href={unauthorized ? "/login" : "/dashboard"}
            >
              {unauthorized ? t("doc.goToSignIn") : t("doc.backToDashboard")}
            </Link>
          </CardContent>
        </Card>
      </main>
    );
  }

  const data = profile.data;
  if (!data) return null;

  const roles = me.data?.assignments.map((assignment) => assignment.role) ?? [];
  const isStaff = hasStaffRole(roles) && !hasStudentRole(roles);
  const canManage =
    roles.includes("accountant") ||
    roles.includes("rector") ||
    roles.includes("administrator");

  return (
    <main className="mx-auto max-w-4xl space-y-8 px-6 py-12">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2">
          <p className="nb-tag nb-tag--yellow">{t("doc.vaultTag")}</p>
          <h1 className="text-3xl font-bold tracking-tight">
            {t("doc.title")}
          </h1>
          <p className="text-sm font-medium text-muted-foreground">
            {t("doc.subtitle")}
          </p>
          <Link className="nb-link text-sm" href="/dashboard">
            {t("shared.backToDashboard")}
          </Link>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link className="nb-btn nb-btn--secondary" href="/fees">
            {t("doc.fees")}
          </Link>
        </div>
      </header>

      {isStaff ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("doc.staffAccount")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p>
              {t("doc.staffNotice")}
            </p>
            {canManage ? (
              <Link className="nb-btn nb-btn--primary" href="/fees/manage">
                {t("doc.openVerificationQueue")}
              </Link>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {!data.profile && !isStaff ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("doc.profileRequiredTitle")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p>{t("doc.profileRequiredNotice")}</p>
            <Link className="nb-btn nb-btn--primary" href="/apply">
              {t("doc.completeProfile")}
            </Link>
          </CardContent>
        </Card>
      ) : null}

      {data.profile ? (
        <>
          <Card>
            <CardHeader>
              <CardTitle>{t("doc.addDocument")}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor="type">{t("doc.documentType")}</Label>
                  <select
                    id="type"
                    className="nb-input"
                    value={type}
                    onChange={(event) =>
                      setType(
                        event.target.value as (typeof DOCUMENT_TYPES)[number],
                      )
                    }
                  >
                    {DOCUMENT_TYPES.map((item) => (
                      <option key={item} value={item}>
                        {typeLabel(item)}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="fileUrl">{t("doc.documentUrl")}</Label>
                  <Input
                    id="fileUrl"
                    type="url"
                    value={fileUrl}
                    onChange={(event) => setFileUrl(event.target.value)}
                    placeholder="https://drive.google.com/..."
                  />
                </div>
              </div>

              {add.error ? (
                <p className="nb-alert" role="alert">
                  {add.error.message}
                </p>
              ) : null}
              {message ? (
                <p className="nb-alert nb-alert--success" role="status">
                  {message}
                </p>
              ) : null}

              <Button
                type="button"
                disabled={add.isPending}
                onClick={() => add.mutate({ type, fileUrl })}
              >
                {add.isPending ? t("doc.saving") : t("doc.saveDocument")}
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>{t("doc.myDocuments")}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {data.documents.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  {t("doc.empty")}
                </p>
              ) : null}
              {data.documents.map((document) => (
                <div key={document.id} className="nb-row">
                  <div className="min-w-0 space-y-1">
                    <p className="text-sm font-bold">
                      {typeLabel(document.type)}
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
                          ? t("doc.verified")
                          : t("doc.pending")}
                      </span>
                      <a
                        className="nb-link"
                        href={document.fileUrl}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {t("doc.open")}
                      </a>
                    </div>
                  </div>
                  {!document.verified ? (
                    <Button
                      type="button"
                      variant="ghost"
                      className="nb-btn--sm"
                      disabled={remove.isPending}
                      onClick={() => remove.mutate({ documentId: document.id })}
                    >
                      {t("doc.remove")}
                    </Button>
                  ) : null}
                </div>
              ))}
              {remove.error ? (
                <p className="nb-alert" role="alert">
                  {remove.error.message}
                </p>
              ) : null}
            </CardContent>
          </Card>
        </>
      ) : null}
    </main>
  );
}
