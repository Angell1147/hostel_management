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

const DOCUMENT_TYPES = [
  "fee_proof",
  "admission_letter",
  "marksheet",
  "id_proof",
  "photo",
  "medical",
  "other",
] as const;

const TYPE_LABEL: Record<string, string> = {
  fee_proof: "Fee payment proof",
  admission_letter: "Admission letter",
  marksheet: "Marksheet",
  id_proof: "ID proof",
  photo: "Photo",
  medical: "Medical certificate",
  other: "Other",
};

export default function DocumentsPage() {
  const utils = trpc.useUtils();
  const profile = trpc.students.myProfile.useQuery(undefined, { retry: false });
  const me = trpc.auth.me.useQuery(undefined, { retry: false });
  const [type, setType] =
    useState<(typeof DOCUMENT_TYPES)[number]>("fee_proof");
  const [fileUrl, setFileUrl] = useState("");
  const [message, setMessage] = useState<string | null>(null);

  const add = trpc.students.addDocument.useMutation({
    onSuccess: () => {
      setFileUrl("");
      setMessage("Document saved. It is now waiting for verification.");
      utils.students.myProfile.invalidate();
    },
  });

  const remove = trpc.students.removeDocument.useMutation({
    onSuccess: () => {
      setMessage("Document removed.");
      utils.students.myProfile.invalidate();
    },
  });

  if (profile.isLoading || me.isLoading) {
    return (
      <main className="mx-auto max-w-4xl px-6 py-12">Loading documents...</main>
    );
  }

  if (profile.error) {
    const unauthorized = profile.error.data?.code === "UNAUTHORIZED";
    return (
      <main className="mx-auto max-w-3xl space-y-6 px-6 py-12">
        <Card>
          <CardHeader>
            <CardTitle>
              {unauthorized ? "Sign in required" : "Could not load documents"}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <p>
              {unauthorized
                ? "Sign in to open your document vault."
                : profile.error.message}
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
          <p className="nb-tag nb-tag--yellow">Document vault</p>
          <h1 className="text-3xl font-bold tracking-tight">
            Personal & fee documents
          </h1>
          <p className="text-sm font-medium text-muted-foreground">
            Fee proofs go to the Accountant. Personal documents go to the
            Rector.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link className="nb-btn nb-btn--secondary" href="/fees">
            Fees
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
              Staff do not have student documents. Use the fee manager to verify
              fee proofs and personal documents.
            </p>
            {canManage ? (
              <Link className="nb-btn nb-btn--primary" href="/fees/manage">
                Open verification queue
              </Link>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {!data.profile && !isStaff ? (
        <Card>
          <CardHeader>
            <CardTitle>Student profile required</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p>Complete your profile before uploading documents.</p>
            <Link className="nb-btn nb-btn--primary" href="/apply">
              Complete profile
            </Link>
          </CardContent>
        </Card>
      ) : null}

      {data.profile ? (
        <>
          <Card>
            <CardHeader>
              <CardTitle>Add a document</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor="type">Document type</Label>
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
                        {TYPE_LABEL[item]}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="fileUrl">Document URL</Label>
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
                {add.isPending ? "Saving..." : "Save document"}
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>My documents</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {data.documents.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  No documents uploaded yet.
                </p>
              ) : null}
              {data.documents.map((document) => (
                <div key={document.id} className="nb-row">
                  <div className="min-w-0 space-y-1">
                    <p className="text-sm font-bold">
                      {TYPE_LABEL[document.type] ?? document.type}
                    </p>
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span
                        className={
                          document.verified
                            ? "nb-tag nb-tag--green"
                            : "nb-tag nb-tag--orange"
                        }
                      >
                        {document.verified ? "Verified" : "Pending"}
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
                  {!document.verified ? (
                    <Button
                      type="button"
                      variant="ghost"
                      className="nb-btn--sm"
                      disabled={remove.isPending}
                      onClick={() => remove.mutate({ documentId: document.id })}
                    >
                      Remove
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
