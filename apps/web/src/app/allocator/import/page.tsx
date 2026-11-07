"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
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

const TEMPLATE =
  "name,email,rollNumber,branch,admissionYear,studyYear,isDsy,gender,hostelCode,roomNumber,bedLabel,phone,password,startDate\n" +
  "Aarav Shah,aaravshah_b23@it.vjti.ac.in,231080001,IT,2023,2,false,male,C,101,A,9876543210,ChangeMe123!,\n";

type ImportField =
  | "name"
  | "email"
  | "rollNumber"
  | "branch"
  | "admissionYear"
  | "studyYear"
  | "isDsy"
  | "gender"
  | "hostelCode"
  | "roomNumber"
  | "bedLabel"
  | "phone"
  | "password"
  | "startDate";

type ParsedResident = Partial<Record<ImportField, string>>;

const HEADER_ALIASES: Record<string, ImportField> = {
  name: "name",
  studentname: "name",
  fullname: "name",
  email: "email",
  collegeemail: "email",
  emailaddress: "email",
  rollnumber: "rollNumber",
  rollno: "rollNumber",
  roll: "rollNumber",
  branch: "branch",
  department: "branch",
  admissionyear: "admissionYear",
  admission: "admissionYear",
  batch: "admissionYear",
  studyyear: "studyYear",
  year: "studyYear",
  isdsy: "isDsy",
  dsy: "isDsy",
  gender: "gender",
  sex: "gender",
  hostelcode: "hostelCode",
  hostel: "hostelCode",
  block: "hostelCode",
  roomnumber: "roomNumber",
  room: "roomNumber",
  bedlabel: "bedLabel",
  bed: "bedLabel",
  phone: "phone",
  mobilenumber: "phone",
  mobile: "phone",
  password: "password",
  startdate: "startDate",
};

const REQUIRED_HEADERS = [
  "name",
  "email",
  "rollNumber",
  "branch",
  "admissionYear",
  "studyYear",
  "gender",
  "hostelCode",
] as const;

function normalizeHeader(value: string) {
  return value
    .replace(/^\uFEFF/, "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]!;

    if (inQuotes) {
      if (char === '"') {
        if (text[index + 1] === '"') {
          cell += '"';
          index += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += char;
      }
      continue;
    }

    if (char === '"') {
      inQuotes = true;
      continue;
    }

    if (char === ",") {
      row.push(cell);
      cell = "";
      continue;
    }

    if (char === "\n" || char === "\r") {
      if (char === "\r" && text[index + 1] === "\n") index += 1;
      row.push(cell);
      if (row.some((value) => value.trim() !== "")) rows.push(row);
      row = [];
      cell = "";
      continue;
    }

    cell += char;
  }

  row.push(cell);
  if (row.some((value) => value.trim() !== "")) rows.push(row);
  return rows;
}

function parseResidentsCsv(text: string) {
  if (!text.trim()) {
    return { rows: [] as ParsedResident[], error: null as string | null, headerError: null as string | null };
  }

  const csvRows = parseCsv(text);
  if (csvRows.length === 0) {
    return { rows: [], error: "CSV is empty", headerError: null as string | null };
  }

  const headers = csvRows[0]!.map(normalizeHeader);
  const fields = headers.map((header) => HEADER_ALIASES[header] ?? null);
  const present = new Set(fields.filter(Boolean));
  const missing = REQUIRED_HEADERS.filter((header) => !present.has(header));

  if (missing.length > 0) {
    return {
      rows: [] as ParsedResident[],
      error: null,
      headerError: `Missing required column(s): ${missing.join(", ")}`,
    };
  }

  const rows = csvRows.slice(1).map((cells) => {
    const resident: ParsedResident = {};
    fields.forEach((field, index) => {
      if (!field) return;
      resident[field] = (cells[index] ?? "").trim();
    });
    return resident;
  });

  return {
    rows,
    error: rows.length === 0 ? "No resident rows found below the header" : null,
    headerError: null as string | null,
  };
}

function field(row: ParsedResident, key: ImportField) {
  return row[key]?.trim() || "";
}

export default function ResidentImportPage() {
  const me = trpc.auth.me.useQuery(undefined, { retry: false });
  const roles = me.data?.assignments.map((assignment) => assignment.role) ?? [];
  const canManage = roles.includes("allocator") || roles.includes("administrator");

  const [csv, setCsv] = useState("");
  const [defaultPassword, setDefaultPassword] = useState("ChangeMe123!");
  const [fileName, setFileName] = useState<string | null>(null);
  const [copyMessage, setCopyMessage] = useState<string | null>(null);

  const parsed = useMemo(() => parseResidentsCsv(csv), [csv]);
  const rows = parsed.rows;
  const tooManyRows = rows.length > 500;

  const importResidents = trpc.allocations.importResidents.useMutation();

  async function loadFile(file: File | null) {
    if (!file) return;
    setFileName(file.name);
    setCsv(await file.text());
    importResidents.reset();
  }

  async function copyTemplate() {
    try {
      await navigator.clipboard.writeText(TEMPLATE);
      setCopyMessage("Template copied to clipboard.");
    } catch {
      setCopyMessage("Could not copy automatically. Select the template text and copy it.");
    }
  }

  if (me.isLoading) {
    return <main className="mx-auto max-w-5xl px-6 py-12">Checking access...</main>;
  }

  if (me.error || !canManage) {
    return (
      <main className="mx-auto max-w-3xl space-y-6 px-6 py-12">
        <Card>
          <CardHeader>
            <CardTitle>
              {me.error ? "Sign in required" : "Allocator access required"}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <p>Resident import is limited to Allocators and Administrators.</p>
            <Link className="nb-btn nb-btn--primary" href={me.error ? "/login" : "/allocator"}>
              {me.error ? "Go to sign in" : "Back to allocator console"}
            </Link>
          </CardContent>
        </Card>
      </main>
    );
  }

  const response = importResidents.data;
  const blocked = importResidents.isPending || rows.length === 0 || tooManyRows || defaultPassword.length < 8;

  return (
    <main className="mx-auto max-w-6xl space-y-6 px-6 py-12">
      <header className="space-y-2">
        <p className="nb-tag nb-tag--yellow">Allotment - Resident import</p>
        <h1 className="text-3xl font-bold tracking-tight">Import existing residents</h1>
        <p className="text-sm font-medium text-muted-foreground">
          Upload current hostel residents directly into rooms and beds. This bypasses the
          application, ranklist and offer flow.
        </p>
        <div className="flex flex-wrap gap-3 text-sm">
          <Link className="nb-link" href="/allocator">
            Allocator console
          </Link>
          <Link className="nb-link" href="/dashboard">
            Dashboard
          </Link>
          <Link className="nb-link" href="/structure">
            Hostel structure
          </Link>
        </div>
      </header>

      <section className="grid gap-4 lg:grid-cols-[2fr_1fr]">
        <Card>
          <CardHeader>
            <CardTitle>CSV upload</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="space-y-1">
              <Label htmlFor="residentCsvFile">CSV file</Label>
              <input
                id="residentCsvFile"
                type="file"
                accept=".csv,text/csv"
                className="nb-input"
                onChange={(event) => void loadFile(event.target.files?.[0] ?? null)}
              />
              {fileName ? <p className="text-xs text-muted-foreground">{fileName}</p> : null}
            </div>
            <div className="space-y-1">
              <Label htmlFor="residentCsvText">Or paste CSV</Label>
              <textarea
                id="residentCsvText"
                className="nb-input min-h-64 font-mono text-xs"
                value={csv}
                onChange={(event) => {
                  setCsv(event.target.value);
                  setFileName(null);
                  importResidents.reset();
                }}
                placeholder={TEMPLATE}
              />
            </div>
            {parsed.headerError ? <p className="nb-alert">{parsed.headerError}</p> : null}
            {parsed.error ? <p className="nb-alert">{parsed.error}</p> : null}
            {tooManyRows ? (
              <p className="nb-alert">Import at most 500 residents at a time.</p>
            ) : null}
            {rows.length > 0 ? (
              <p className="text-xs text-muted-foreground">
                {rows.length} resident row{rows.length === 1 ? "" : "s"} ready.
              </p>
            ) : null}
          </CardContent>
        </Card>

        <div className="space-y-4">
          <Card className="nb-card--paper">
            <CardHeader>
              <CardTitle>Import settings</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <div className="space-y-1">
                <Label htmlFor="defaultPassword">Temporary password for new accounts</Label>
                <Input
                  id="defaultPassword"
                  value={defaultPassword}
                  onChange={(event) => setDefaultPassword(event.target.value)}
                />
                <p className="text-xs text-muted-foreground">
                  Used only when an email does not already have an account. Share it securely.
                </p>
              </div>
              <Button
                type="button"
                disabled={blocked}
                onClick={() =>
                  importResidents.mutate({
                    defaultPassword,
                    rows: rows.map((row) => ({
                      name: field(row, "name"),
                      email: field(row, "email"),
                      rollNumber: field(row, "rollNumber"),
                      branch: field(row, "branch"),
                      admissionYear: field(row, "admissionYear"),
                      studyYear: field(row, "studyYear"),
                      isDsy: field(row, "isDsy"),
                      gender: field(row, "gender"),
                      hostelCode: field(row, "hostelCode"),
                      roomNumber: field(row, "roomNumber"),
                      bedLabel: field(row, "bedLabel"),
                      phone: field(row, "phone"),
                      password: field(row, "password"),
                      startDate: field(row, "startDate"),
                    })),
                  })
                }
              >
                {importResidents.isPending ? "Importing..." : "Import residents"}
              </Button>
              {importResidents.error ? (
                <p className="nb-alert">{importResidents.error.message}</p>
              ) : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Template</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-xs">
              <pre className="overflow-x-auto whitespace-pre-wrap border-2 border-nb-black bg-white p-2 font-mono text-[11px]">
                {TEMPLATE}
              </pre>
              <Button type="button" variant="secondary" size="sm" onClick={() => void copyTemplate()}>
                Copy template
              </Button>
              {copyMessage ? <p className="text-muted-foreground">{copyMessage}</p> : null}
              <p className="text-muted-foreground">
                Required: name, email, rollNumber, branch, admissionYear, studyYear, gender,
                hostelCode. If roomNumber/bedLabel are blank, the first free bed in that block is
                used.
              </p>
            </CardContent>
          </Card>
        </div>
      </section>

      {rows.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>Preview</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b-2 border-nb-black">
                    <th className="py-1 pr-2">#</th>
                    <th className="py-1 pr-2">Name</th>
                    <th className="py-1 pr-2">Email</th>
                    <th className="py-1 pr-2">Roll</th>
                    <th className="py-1 pr-2">Gender</th>
                    <th className="py-1 pr-2">Block</th>
                    <th className="py-1 pr-2">Room</th>
                    <th className="py-1 pr-2">Bed</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.slice(0, 10).map((row, index) => (
                    <tr key={index} className="border-b border-nb-black/20">
                      <td className="py-1 pr-2 font-bold">{index + 1}</td>
                      <td className="py-1 pr-2">{field(row, "name")}</td>
                      <td className="py-1 pr-2">{field(row, "email")}</td>
                      <td className="py-1 pr-2">{field(row, "rollNumber")}</td>
                      <td className="py-1 pr-2">{field(row, "gender")}</td>
                      <td className="py-1 pr-2">{field(row, "hostelCode")}</td>
                      <td className="py-1 pr-2">{field(row, "roomNumber") || "auto"}</td>
                      <td className="py-1 pr-2">{field(row, "bedLabel") || "auto"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {rows.length > 10 ? (
              <p className="text-xs text-muted-foreground">Showing first 10 of {rows.length}.</p>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {response ? (
        <Card>
          <CardHeader>
            <CardTitle>Import results</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="flex flex-wrap gap-2">
              <span className="nb-tag nb-tag--green">{response.summary.allocated} allocated</span>
              <span className="nb-tag nb-tag--yellow">{response.summary.skipped} skipped</span>
              <span className="nb-tag nb-tag--red">{response.summary.errors} errors</span>
              <span className="nb-tag">{response.summary.processed} processed</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b-2 border-nb-black">
                    <th className="py-1 pr-2">#</th>
                    <th className="py-1 pr-2">Status</th>
                    <th className="py-1 pr-2">Name</th>
                    <th className="py-1 pr-2">Email</th>
                    <th className="py-1 pr-2">Allocation</th>
                    <th className="py-1 pr-2">Message</th>
                  </tr>
                </thead>
                <tbody>
                  {response.results.map((row) => (
                    <tr key={row.rowNumber} className="border-b border-nb-black/20">
                      <td className="py-1 pr-2 font-bold">{row.rowNumber}</td>
                      <td className="py-1 pr-2">
                        <span
                          className={
                            row.status === "allocated"
                              ? "nb-tag nb-tag--green"
                              : row.status === "skipped"
                                ? "nb-tag nb-tag--yellow"
                                : "nb-tag nb-tag--red"
                          }
                        >
                          {row.status}
                        </span>
                      </td>
                      <td className="py-1 pr-2">{row.name || "-"}</td>
                      <td className="py-1 pr-2">{row.email || "-"}</td>
                      <td className="py-1 pr-2">
                        {row.hostelCode
                          ? `Block ${row.hostelCode} room ${row.roomNumber} bed ${row.bedLabel}`
                          : "-"}
                      </td>
                      <td className="py-1 pr-2">{row.message}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      ) : null}
    </main>
  );
}
