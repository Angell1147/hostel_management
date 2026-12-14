"use client";

import Link from "next/link";
import { useState } from "react";
import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "@hostel/api";
import {
  BRANCHES,
  STUDY_YEARS,
  isBranch,
  studyYearCode,
} from "@hostel/db/constants";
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
import { formatDate, formatDateTime } from "@/lib/format";
import { enumLabel, placeLabel, rollLabel } from "@/lib/labels";

type Outputs = inferRouterOutputs<AppRouter>;
type MyProfile = Outputs["students"]["myProfile"];
type ProfileRow = NonNullable<MyProfile["profile"]>;
type GuardianRow = NonNullable<MyProfile["guardian"]>;
type DocumentRow = MyProfile["documents"][number];
type PreferenceRow = MyProfile["preferences"][number];
type GroupData = NonNullable<MyProfile["group"]>;
type HostelOption = Outputs["students"]["hostelOptions"][number];

const STATUS_KEY: Record<string, string> = {
  applied: "apply.statusApplied",
  verified: "apply.statusVerified",
  ranklisted: "apply.statusRanklisted",
  offered: "apply.statusOffered",
  allotted: "apply.statusAllotted",
  rejected: "apply.statusRejected",
  withdrawn: "apply.statusWithdrawn",
};

const DOCUMENT_TYPES = [
  "admission_letter",
  "marksheet",
  "id_proof",
  "photo",
  "medical",
  "other",
] as const;

export default function ApplyPage() {
  const { t, locale } = useLocale();
  const profileQuery = trpc.students.myProfile.useQuery(undefined, {
    retry: false,
  });
  const optionsQuery = trpc.students.hostelOptions.useQuery(undefined, {
    retry: false,
  });
  const meQuery = trpc.auth.me.useQuery(undefined, { retry: false });

  if (profileQuery.isLoading || meQuery.isLoading) {
    return (
      <main className="mx-auto max-w-3xl px-6 py-12">
        {t("apply.loading")}
      </main>
    );
  }

  if (profileQuery.error) {
    const unauthorized = profileQuery.error.data?.code === "UNAUTHORIZED";

    return (
      <main className="mx-auto max-w-3xl space-y-6 px-6 py-12">
        <Card>
          <CardHeader>
            <CardTitle>
              {unauthorized ? t("apply.signInRequired") : t("apply.loadError")}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <p>
              {unauthorized
                ? t("apply.unauthorized")
                : profileQuery.error.message}
            </p>
            <Link
              className="nb-btn nb-btn--primary"
              href={unauthorized ? "/login" : "/dashboard"}
            >
              {unauthorized ? t("apply.goToSignIn") : t("apply.backToDashboard")}
            </Link>
          </CardContent>
        </Card>
      </main>
    );
  }

  const data = profileQuery.data;

  if (!data) {
    return null;
  }

  const roles =
    meQuery.data?.assignments.map((assignment) => assignment.role) ?? [];
  const isStaff = hasStaffRole(roles) && !hasStudentRole(roles);

  if (!data.profile && isStaff) {
    return (
      <main className="mx-auto max-w-3xl space-y-6 px-6 py-12">
        <Card>
          <CardHeader>
            <CardTitle>{t("apply.staffAccount")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p>
              {t("apply.staffNotice")}
            </p>
            <div className="flex flex-wrap gap-2">
              <Link className="nb-btn nb-btn--primary" href="/dashboard">
                {t("apply.dashboard")}
              </Link>
              <Link className="nb-btn nb-btn--secondary" href="/allocator">
                {t("apply.allocatorConsole")}
              </Link>
              <Link className="nb-btn nb-btn--secondary" href="/structure">
                {t("apply.structureManager")}
              </Link>
            </div>
          </CardContent>
        </Card>
      </main>
    );
  }

  const options = optionsQuery.data ?? [];

  const hasCurrentRoom = Boolean(
    data.allocation && data.allocation.academicYearId === data.year.id,
  );

  return (
    <main className="mx-auto max-w-3xl space-y-6 px-6 py-12">
      <header className="space-y-2">
        <p className="nb-tag nb-tag--yellow">{t("apply.tag")}</p>
        <h1 className="text-3xl font-bold tracking-tight">
          {t("apply.title")}
        </h1>
        <p className="text-sm font-medium text-muted-foreground">
          {data.year.label} - {t("apply.registration")}{" "}
          {data.window?.open ? t("apply.open") : t("apply.closed")}
          {data.window
            ? ` ${t("apply.dateRange", {
                from: formatDate(data.window.opensAt, locale),
                to: formatDate(data.window.closesAt, locale),
              })}`
            : ""}
        </p>
        <Link className="nb-link text-sm" href="/dashboard">
          {t("apply.backToDashboard")}
        </Link>
      </header>

      {data.allocation ? (
        <AllocationCard
          allocation={data.allocation}
          settledYear={hasCurrentRoom ? data.year.label : null}
        />
      ) : null}
      {data.offer ? (
        <Card className="nb-card--paper">
          <CardHeader>
            <CardTitle>{t("apply.offerWaiting")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <p>
              {t("apply.roomBedSummary", {
                hostel: data.offer.hostel.name,
                room: data.offer.room.number,
                bed: data.offer.bed.label,
              })}
            </p>
            <p className="text-muted-foreground">
              {t("apply.respondBefore", {
                date: formatDateTime(data.offer.expiresAt, locale),
              })}
            </p>
            <Link className="nb-btn nb-btn--primary" href="/offers">
              {t("apply.reviewOffer")}
            </Link>
          </CardContent>
        </Card>
      ) : null}

      <ProfileSection profile={data.profile} />
      <GuardianSection guardian={data.guardian} />
      <DocumentsSection documents={data.documents} />
      {/* A room for the current year ends the application round for this
          student. A room carried over from last year still needs these steps
          (re-apply or request retention), so they stay visible then. */}
      {hasCurrentRoom ? null : (
        <>
          <ApplicationSection data={data} />
          <PreferencesSection
            applicationStatus={data.application?.status ?? null}
            preferences={data.preferences}
            options={options}
            windowOpen={Boolean(data.window?.open)}
          />
          <GroupSection
            applicationStatus={data.application?.status ?? null}
            group={data.group}
            windowOpen={Boolean(data.window?.open)}
          />
        </>
      )}
    </main>
  );
}

function AllocationCard({
  allocation,
  settledYear,
}: {
  allocation: NonNullable<MyProfile["allocation"]>;
  settledYear: string | null;
}) {
  const { t, locale } = useLocale();
  return (
    <Card className="nb-card--paper">
      <CardHeader>
        <CardTitle>{t("apply.currentAllocation")}</CardTitle>
      </CardHeader>
      <CardContent className="text-sm">
        <p className="font-bold">
          {t("apply.roomBedSummary", {
            hostel: allocation.hostel.name,
            room: allocation.room.number,
            bed: allocation.bed.label,
          })}
        </p>
        <p className="text-muted-foreground">
          {t("apply.allocatedOn", { date: formatDate(allocation.startDate, locale) })}
        </p>
        {settledYear ? (
          <p className="pt-2">{t("apply.roomSettled", { year: settledYear })}</p>
        ) : null}
      </CardContent>
    </Card>
  );
}

function ProfileSection({ profile }: { profile: ProfileRow | null }) {
  const utils = trpc.useUtils();
  const { t } = useLocale();
  const categories = trpc.fees.categories.useQuery(undefined, { retry: false });
  const [rollNumber, setRollNumber] = useState(profile?.rollNumber ?? "");
  const [branch, setBranch] = useState(profile?.branch ?? "");
  const [admissionYear, setAdmissionYear] = useState(
    profile ? String(profile.admissionYear) : String(new Date().getFullYear()),
  );
  const [studyYear, setStudyYear] = useState(
    profile ? String(profile.studyYear) : "1",
  );
  const [isDsy, setIsDsy] = useState(profile?.isDsy ?? false);
  const [gender, setGender] = useState<"male" | "female">(
    profile?.gender ?? "male",
  );
  const [phone, setPhone] = useState(profile?.phone ?? "");
  const [address, setAddress] = useState(profile?.address ?? "");
  const [bloodGroup, setBloodGroup] = useState(profile?.bloodGroup ?? "");
  const [cetPercentile, setCetPercentile] = useState(
    profile?.cetPercentile ?? "",
  );
  const [diplomaPercentage, setDiplomaPercentage] = useState(
    profile?.diplomaPercentage ?? "",
  );
  const [cgpa, setCgpa] = useState(profile?.cgpa ?? "");
  const [reservationCategoryId, setReservationCategoryId] = useState(
    profile?.reservationCategoryId ?? "",
  );

  const save = trpc.students.saveProfile.useMutation({
    onSuccess: () => {
      utils.students.myProfile.invalidate();
      // Gender decides which hostels can be ranked.
      utils.students.hostelOptions.invalidate();
    },
  });

  // A student allotted without a roll number (FY) adds it later here.
  const addRoll = trpc.students.addRollNumber.useMutation({
    onSuccess: () => utils.students.myProfile.invalidate(),
  });

  const locked =
    profile?.status === "resident" || profile?.status === "mess_only";
  const branchValid = isBranch(branch);
  const studyYearValid = studyYearCode(Number(studyYear)) !== null;
  const isFy = Number(studyYear) === 1;
  const trimmedRoll = rollNumber.trim();
  const rollFormatOk = /^\d{9}$/.test(trimmedRoll);
  // Blank is allowed for FY only (D-140).
  const rollValid = trimmedRoll === "" ? isFy : rollFormatOk;
  const canAddRollLater = locked && !profile?.rollNumber;

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("apply.studentProfile")}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {locked ? (
          <p className="nb-alert text-sm" role="status">
            {t("apply.profileLocked")}
          </p>
        ) : null}

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <Label htmlFor="rollNumber">{t("apply.rollNumber")}</Label>
            <Input
              id="rollNumber"
              inputMode="numeric"
              value={rollNumber}
              onChange={(event) => setRollNumber(event.target.value)}
              placeholder="231081023"
              disabled={locked && !canAddRollLater}
            />
            {canAddRollLater ? (
              <div className="space-y-2 pt-1">
                <p className="text-xs font-medium text-muted-foreground">
                  {t("apply.rollAddLater")}
                </p>
                <Button
                  type="button"
                  size="sm"
                  disabled={addRoll.isPending || !rollFormatOk}
                  onClick={() => addRoll.mutate({ rollNumber: trimmedRoll })}
                >
                  {addRoll.isPending
                    ? t("apply.saving")
                    : t("apply.saveRollNumber")}
                </Button>
                {addRoll.error ? (
                  <p className="nb-alert" role="alert">
                    {addRoll.error.message}
                  </p>
                ) : null}
              </div>
            ) : !locked && isFy ? (
              <p className="text-xs font-medium text-muted-foreground">
                {t("apply.rollOptionalFy")}
              </p>
            ) : null}
          </div>
          <div className="space-y-1">
            <Label htmlFor="branch">{t("apply.branch")}</Label>
            <select
              id="branch"
              className="nb-input"
              value={branch}
              onChange={(event) => setBranch(event.target.value)}
              disabled={locked}
            >
              <option value="" disabled>
                {t("apply.selectBranch")}
              </option>
              {/* A branch saved before the fixed list stays visible but
                  can't be chosen again. */}
              {branch && !branchValid ? (
                <option value={branch} disabled>
                  {t("apply.legacyValue", { value: branch })}
                </option>
              ) : null}
              {BRANCHES.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="admissionYear">{t("apply.admissionYear")}</Label>
            <Input
              id="admissionYear"
              type="number"
              value={admissionYear}
              onChange={(event) => setAdmissionYear(event.target.value)}
              disabled={locked}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="studyYear">{t("apply.studyYear")}</Label>
            <select
              id="studyYear"
              className="nb-input"
              value={studyYear}
              onChange={(event) => setStudyYear(event.target.value)}
              disabled={locked}
            >
              {studyYear && !studyYearValid ? (
                <option value={studyYear} disabled>
                  {t("apply.legacyValue", { value: studyYear })}
                </option>
              ) : null}
              {STUDY_YEARS.map((year) => (
                <option key={year.value} value={String(year.value)}>
                  {t(`apply.year${year.code}`)}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="gender">{t("apply.gender")}</Label>
            <select
              id="gender"
              className="nb-input"
              value={gender}
              onChange={(event) =>
                setGender(event.target.value as "male" | "female")
              }
              disabled={locked}
            >
              <option value="male">{t("apply.maleHostels")}</option>
              <option value="female">{t("apply.femaleHostels")}</option>
            </select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="phone">{t("apply.phone")}</Label>
            <Input
              id="phone"
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              placeholder="9876543210"
              disabled={locked}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="bloodGroup">{t("apply.bloodGroup")}</Label>
            <Input
              id="bloodGroup"
              value={bloodGroup}
              onChange={(event) => setBloodGroup(event.target.value)}
              placeholder="B+"
              disabled={locked}
            />
          </div>
          <div className="space-y-1 sm:col-span-2">
            <Label htmlFor="address">{t("apply.address")}</Label>
            <Input
              id="address"
              value={address}
              onChange={(event) => setAddress(event.target.value)}
              placeholder={t("apply.addressPlaceholder")}
              disabled={locked}
            />
          </div>
        </div>

        <div className="space-y-2">
          <label className="flex items-center gap-2 text-sm font-bold">
            <input
              type="checkbox"
              className="h-5 w-5 border-2 border-nb-black accent-nb-yellow"
              checked={isDsy}
              onChange={(event) => setIsDsy(event.target.checked)}
              disabled={locked}
            />
            {t("apply.dsyLabel")}
          </label>
          <p className="text-xs font-medium text-muted-foreground">
            {t("apply.scoreHint")}
          </p>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <div className="space-y-1">
            <Label htmlFor="cet">{t("apply.cetPercentile")}</Label>
            <Input
              id="cet"
              type="number"
              step="0.01"
              value={cetPercentile}
              onChange={(event) => setCetPercentile(event.target.value)}
              disabled={locked}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="diploma">{t("apply.diplomaPercent")}</Label>
            <Input
              id="diploma"
              type="number"
              step="0.01"
              value={diplomaPercentage}
              onChange={(event) => setDiplomaPercentage(event.target.value)}
              disabled={locked}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="cgpa">CGPA</Label>
            <Input
              id="cgpa"
              type="number"
              step="0.01"
              value={cgpa}
              onChange={(event) => setCgpa(event.target.value)}
              disabled={locked}
            />
          </div>
        </div>

        {save.error ? (
          <p className="nb-alert" role="alert">
            {save.error.message}
          </p>
        ) : null}
        {save.isSuccess ? (
          <p className="nb-alert nb-alert--success" role="status">
            {t("apply.profileSaved")}
          </p>
        ) : null}
        {!locked && (!branchValid || !studyYearValid) ? (
          <p className="text-xs font-medium text-muted-foreground">
            {t("apply.chooseBranchYear")}
          </p>
        ) : null}
        {!locked && !rollValid ? (
          <p className="text-xs font-medium text-muted-foreground">
            {trimmedRoll === ""
              ? t("apply.rollRequired")
              : t("apply.rollFormat")}
          </p>
        ) : null}

        <Button
          type="button"
          disabled={
            locked ||
            save.isPending ||
            !branchValid ||
            !studyYearValid ||
            !rollValid
          }
          onClick={() => {
            if (!isBranch(branch)) return;
            save.mutate({
              rollNumber: trimmedRoll,
              branch,
              admissionYear: Number(admissionYear),
              studyYear: Number(studyYear),
              isDsy,
              gender,
              phone,
              address,
              bloodGroup,
              cetPercentile:
                cetPercentile === "" ? undefined : Number(cetPercentile),
              diplomaPercentage:
                diplomaPercentage === ""
                  ? undefined
                  : Number(diplomaPercentage),
              cgpa: cgpa === "" ? undefined : Number(cgpa),
              reservationCategoryId: reservationCategoryId || undefined,
            });
          }}
        >
          {save.isPending ? t("apply.saving") : t("apply.saveProfile")}
        </Button>
      </CardContent>
    </Card>
  );
}

function GuardianSection({ guardian }: { guardian: GuardianRow | null }) {
  const utils = trpc.useUtils();
  const { t } = useLocale();
  const [name, setName] = useState(guardian?.name ?? "");
  const [relation, setRelation] = useState(guardian?.relation ?? "");
  const [phone1, setPhone1] = useState(guardian?.phone1 ?? "");
  const [phone2, setPhone2] = useState(guardian?.phone2 ?? "");
  const [address, setAddress] = useState(guardian?.address ?? "");

  const save = trpc.students.saveGuardian.useMutation({
    onSuccess: () => utils.students.myProfile.invalidate(),
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("apply.guardianDetails")}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <Label htmlFor="guardianName">{t("apply.name")}</Label>
            <Input
              id="guardianName"
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="guardianRelation">{t("apply.relation")}</Label>
            <Input
              id="guardianRelation"
              value={relation}
              onChange={(event) => setRelation(event.target.value)}
              placeholder={t("apply.relationPlaceholder")}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="guardianPhone1">{t("apply.phone")}</Label>
            <Input
              id="guardianPhone1"
              value={phone1}
              onChange={(event) => setPhone1(event.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="guardianPhone2">{t("apply.alternatePhone")}</Label>
            <Input
              id="guardianPhone2"
              value={phone2}
              onChange={(event) => setPhone2(event.target.value)}
            />
          </div>
          <div className="space-y-1 sm:col-span-2">
            <Label htmlFor="guardianAddress">{t("apply.address")}</Label>
            <Input
              id="guardianAddress"
              value={address}
              onChange={(event) => setAddress(event.target.value)}
            />
          </div>
        </div>

        {save.error ? (
          <p className="nb-alert" role="alert">
            {save.error.message}
          </p>
        ) : null}
        {save.isSuccess ? (
          <p className="nb-alert nb-alert--success" role="status">
            {t("apply.guardianSaved")}
          </p>
        ) : null}

        <Button
          type="button"
          disabled={save.isPending}
          onClick={() =>
            save.mutate({ name, relation, phone1, phone2, address })
          }
        >
          {save.isPending ? t("apply.saving") : t("apply.saveGuardian")}
        </Button>
      </CardContent>
    </Card>
  );
}

function DocumentsSection({ documents }: { documents: DocumentRow[] }) {
  const utils = trpc.useUtils();
  const { t } = useLocale();
  const [type, setType] = useState<DocumentRow["type"]>("admission_letter");
  const [fileUrl, setFileUrl] = useState("");

  const add = trpc.students.addDocument.useMutation({
    onSuccess: () => {
      setFileUrl("");
      utils.students.myProfile.invalidate();
    },
  });
  const remove = trpc.students.removeDocument.useMutation({
    onSuccess: () => utils.students.myProfile.invalidate(),
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("apply.documents")}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-muted-foreground">
          {t("apply.documentsHint")}
        </p>

        {documents.length === 0 ? (
          <p className="text-sm">{t("apply.noDocuments")}</p>
        ) : (
          <ul className="space-y-2">
            {documents.map((document) => (
              <li key={document.id} className="nb-row text-sm">
                <span className="font-bold capitalize">
                  {enumLabel(t, document.type)}
                </span>
                <span className="flex items-center gap-2">
                  {document.verified ? (
                    <span className="nb-tag nb-tag--green">
                      {t("apply.verified")}
                    </span>
                  ) : (
                    <span className="nb-tag">{t("apply.pending")}</span>
                  )}
                  <a
                    className="nb-link"
                    href={document.fileUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {t("apply.openDocument")}
                  </a>
                  {!document.verified ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={remove.isPending}
                      onClick={() => remove.mutate({ documentId: document.id })}
                    >
                      {t("apply.remove")}
                    </Button>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        )}

        <div className="grid gap-3 sm:grid-cols-[1fr_2fr_auto]">
          <div className="space-y-1">
            <Label htmlFor="docType">{t("apply.type")}</Label>
            <select
              id="docType"
              className="nb-input"
              value={type}
              onChange={(event) =>
                setType(event.target.value as DocumentRow["type"])
              }
            >
              {DOCUMENT_TYPES.map((value) => (
                <option key={value} value={value}>
                  {enumLabel(t, value)}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="docUrl">{t("apply.fileUrl")}</Label>
            <Input
              id="docUrl"
              value={fileUrl}
              onChange={(event) => setFileUrl(event.target.value)}
              placeholder="https://..."
            />
          </div>
          <div className="flex items-end">
            <Button
              type="button"
              disabled={add.isPending || fileUrl.trim() === ""}
              onClick={() => add.mutate({ type, fileUrl })}
            >
              {t("apply.add")}
            </Button>
          </div>
        </div>

        {add.error ? (
          <p className="nb-alert" role="alert">
            {add.error.message}
          </p>
        ) : null}
        {remove.error ? (
          <p className="nb-alert" role="alert">
            {remove.error.message}
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}

function ApplicationSection({ data }: { data: MyProfile }) {
  const utils = trpc.useUtils();
  const { t } = useLocale();
  const submit = trpc.students.submitApplication.useMutation({
    onSuccess: () => utils.students.myProfile.invalidate(),
  });
  const withdraw = trpc.students.withdrawApplication.useMutation({
    onSuccess: () => utils.students.myProfile.invalidate(),
  });

  const application = data.application;
  const status = application?.status ?? null;
  const statusLabel = (value: string) => {
    const key = STATUS_KEY[value];
    return key ? t(key as Parameters<typeof t>[0]) : value;
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("apply.application")}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span>{t("apply.status")}</span>
          {status ? (
            <span className="nb-tag nb-tag--green">{statusLabel(status)}</span>
          ) : (
            <span className="nb-tag">{t("apply.notSubmitted")}</span>
          )}
          {!data.window?.open ? (
            <span className="nb-tag nb-tag--orange">
              {t("apply.windowClosed")}
            </span>
          ) : null}
        </div>

        {!data.profile ? (
          <p className="text-sm text-muted-foreground">
            {t("apply.saveProfileFirst")}
          </p>
        ) : null}

        {!application || status === "withdrawn" || status === "rejected" ? (
          <Button
            type="button"
            disabled={submit.isPending || !data.window?.open}
            onClick={() => submit.mutate()}
          >
            {submit.isPending
              ? t("apply.submitting")
              : t("apply.submitApplication")}
          </Button>
        ) : null}

        {application && status !== "allotted" ? (
          <Button
            type="button"
            variant="secondary"
            disabled={withdraw.isPending}
            onClick={() => withdraw.mutate()}
          >
            {withdraw.isPending
              ? t("apply.withdrawing")
              : t("apply.withdrawApplication")}
          </Button>
        ) : null}

        {submit.error ? (
          <p className="nb-alert" role="alert">
            {submit.error.message}
          </p>
        ) : null}
        {withdraw.error ? (
          <p className="nb-alert" role="alert">
            {withdraw.error.message}
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}

function PreferencesSection({
  applicationStatus,
  preferences,
  options,
  windowOpen,
}: {
  applicationStatus: string | null;
  preferences: PreferenceRow[];
  options: HostelOption[];
  windowOpen: boolean;
}) {
  const utils = trpc.useUtils();
  const { t } = useLocale();
  const [selected, setSelected] = useState<string[]>(
    preferences.map((preference) => preference.hostelId),
  );

  const save = trpc.students.setPreferences.useMutation({
    onSuccess: () => utils.students.myProfile.invalidate(),
  });

  const locked =
    !applicationStatus ||
    ["allotted", "offered", "withdrawn", "rejected"].includes(
      applicationStatus,
    ) ||
    !windowOpen;

  const available = options.filter((option) => !selected.includes(option.id));

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("apply.hostelPreferences")}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-muted-foreground">
          {t("apply.preferencesHint")}
        </p>

        {selected.length === 0 ? (
          <p className="text-sm">{t("apply.noPreferences")}</p>
        ) : (
          <ol className="space-y-2">
            {selected.map((hostelId, index) => {
              const option = options.find((item) => item.id === hostelId);
              return (
                <li key={hostelId} className="nb-row text-sm">
                  <span>
                    <span className="font-bold">#{index + 1}</span>{" "}
                    {option
                      ? placeLabel(option.name, option.code)
                      : hostelId.slice(0, 8)}
                  </span>
                  {!locked ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        setSelected((current) =>
                          current.filter((id) => id !== hostelId),
                        )
                      }
                    >
                      {t("apply.remove")}
                    </Button>
                  ) : null}
                </li>
              );
            })}
          </ol>
        )}

        {!locked && available.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {available.map((option) => (
              <Button
                key={option.id}
                type="button"
                variant="secondary"
                size="sm"
                onClick={() =>
                  setSelected((current) => [...current, option.id])
                }
              >
                + {option.name}
              </Button>
            ))}
          </div>
        ) : null}

        {save.error ? (
          <p className="nb-alert" role="alert">
            {save.error.message}
          </p>
        ) : null}
        {save.isSuccess ? (
          <p className="nb-alert nb-alert--success" role="status">
            {t("apply.preferencesSaved")}
          </p>
        ) : null}

        <Button
          type="button"
          disabled={locked || save.isPending || selected.length === 0}
          onClick={() => save.mutate({ hostelIds: selected })}
        >
          {save.isPending ? t("apply.saving") : t("apply.savePreferences")}
        </Button>

        {locked ? (
          <p className="text-xs font-medium text-muted-foreground">
            {t("apply.preferencesLocked")}
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}

function GroupSection({
  applicationStatus,
  group,
  windowOpen,
}: {
  applicationStatus: string | null;
  group: GroupData | null;
  windowOpen: boolean;
}) {
  const utils = trpc.useUtils();
  const { t } = useLocale();
  const [rollNumber, setRollNumber] = useState("");

  const invalidate = () => {
    utils.students.myProfile.invalidate();
    utils.reallotment.mine.invalidate();
  };
  const reallotment = trpc.reallotment.mine.useQuery(undefined, { retry: false });
  const create = trpc.groups.create.useMutation({ onSuccess: invalidate });
  const requestRetention = trpc.reallotment.requestRetention.useMutation({
    onSuccess: invalidate,
  });
  const addMember = trpc.groups.addMember.useMutation({
    onSuccess: () => {
      setRollNumber("");
      invalidate();
    },
  });
  const removeMember = trpc.groups.removeMember.useMutation({
    onSuccess: invalidate,
  });
  const leave = trpc.groups.leave.useMutation({ onSuccess: invalidate });

  const carriedOver = reallotment.data?.carriedOver ?? false;
  const canGroup =
    Boolean(applicationStatus) &&
    !["withdrawn", "rejected", "allotted"].includes(applicationStatus ?? "") &&
    windowOpen;

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("apply.allotmentGroup")}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-muted-foreground">
          {t("apply.groupHint")}
        </p>

        {carriedOver ? (
          <div className="nb-alert space-y-1 text-sm" role="status">
            <p className="font-bold">
              {t("apply.carriedOver", {
                block: reallotment.data?.room?.hostelCode ?? "",
                room: reallotment.data?.room?.number ?? "",
                year: reallotment.data?.yearLabel ?? "",
              })}
            </p>
            <p>
              {t("apply.carryForwardPrefix")}{" "}
              <strong>{t("apply.carryForwardAll")}</strong>{" "}
              {t("apply.carryForwardSuffix", {
                threshold: reallotment.data?.threshold ?? "",
              })}
              {reallotment.data?.vacateOn
                ? ` ${t("apply.vacateOn", {
                    date: reallotment.data.vacateOn,
                  })}`
                : ""}
            </p>
          </div>
        ) : null}

        {!group ? (
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              disabled={!canGroup || create.isPending}
              onClick={() => create.mutate({ carryForward: false })}
            >
              {create.isPending
                ? t("apply.creating")
                : carriedOver
                  ? t("apply.applyNewRoom")
                  : t("apply.createGroup")}
            </Button>
            {carriedOver ? (
              <Button
                type="button"
                className="nb-btn--yellow"
                disabled={!canGroup || create.isPending}
                onClick={() => create.mutate({ carryForward: true })}
              >
                {t("apply.keepCurrentRoom")}
              </Button>
            ) : null}
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              {group.retainRoomId ? (
                <span className="nb-tag nb-tag--yellow">
                  {t("apply.carryForward")}
                </span>
              ) : null}
              <span className="nb-tag">{enumLabel(t, group.status)}</span>
              <span>
                {t("apply.averageScore", {
                  score: group.avgCgpa ?? t("apply.pending"),
                })}
              </span>
              {group.isLeader ? (
                <span className="nb-tag nb-tag--yellow">
                  {t("apply.leader")}
                </span>
              ) : null}
            </div>

            <ul className="space-y-2">
              {group.members.map((member) => (
                <li key={member.studentId} className="nb-row text-sm">
                  <span>
                    <span className="font-bold">{member.name}</span> -{" "}
                    {rollLabel(t, member.rollNumber)} - {member.branch} (
                    {studyYearCode(member.studyYear) ??
                      `year ${member.studyYear}`}
                    )
                  </span>
                  {group.isLeader ? (
                    member.studentId === group.leaderStudentId ? (
                      <span className="nb-tag">{t("apply.leader")}</span>
                    ) : (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={removeMember.isPending}
                        onClick={() =>
                          removeMember.mutate({ studentId: member.studentId })
                        }
                      >
                        {t("apply.remove")}
                      </Button>
                    )
                  ) : null}
                </li>
              ))}
            </ul>

            {group.retainRoomId && group.status === "retention_denied" ? (
              <p className="text-sm text-muted-foreground">
                {t("apply.retentionDenied")}
              </p>
            ) : null}
            {group.retainRoomId && group.status === "retained" ? (
              <p className="text-sm font-bold">
                {t("apply.retentionApproved")}
              </p>
            ) : null}

            {group.isLeader && group.status === "forming" && group.members.length < 4 ? (
              <div className="flex flex-wrap items-end gap-2">
                <div className="space-y-1">
                  <Label htmlFor="memberRoll">{t("apply.addByRoll")}</Label>
                  <Input
                    id="memberRoll"
                    value={rollNumber}
                    onChange={(event) => setRollNumber(event.target.value)}
                    placeholder="231080007"
                  />
                </div>
                <Button
                  type="button"
                  disabled={addMember.isPending || !/^\d{9}$/.test(rollNumber)}
                  onClick={() => addMember.mutate({ rollNumber })}
                >
                  {t("apply.addMember")}
                </Button>
              </div>
            ) : null}

            <div className="flex flex-wrap gap-2">
              {group.retainRoomId && group.isLeader && group.status === "forming" ? (
                <Button
                  type="button"
                  className="nb-btn--yellow"
                  disabled={requestRetention.isPending}
                  onClick={() => requestRetention.mutate()}
                >
                  {requestRetention.isPending
                    ? t("apply.sending")
                    : t("apply.requestKeepRoom")}
                </Button>
              ) : null}
              {group.status !== "retained" ? (
                <Button
                  type="button"
                  variant="secondary"
                  disabled={leave.isPending}
                  onClick={() => leave.mutate()}
                >
                  {group.isLeader
                    ? t("apply.disbandGroup")
                    : t("apply.leaveGroup")}
                </Button>
              ) : null}
            </div>
          </div>
        )}

        {requestRetention.error ? (
          <p className="nb-alert" role="alert">
            {requestRetention.error.message}
          </p>
        ) : null}
        {create.error ? (
          <p className="nb-alert" role="alert">
            {create.error.message}
          </p>
        ) : null}
        {addMember.error ? (
          <p className="nb-alert" role="alert">
            {addMember.error.message}
          </p>
        ) : null}
        {removeMember.error ? (
          <p className="nb-alert" role="alert">
            {removeMember.error.message}
          </p>
        ) : null}
        {leave.error ? (
          <p className="nb-alert" role="alert">
            {leave.error.message}
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}
