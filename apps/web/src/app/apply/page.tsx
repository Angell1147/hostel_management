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
type MyProfile = Outputs["students"]["myProfile"];
type ProfileRow = NonNullable<MyProfile["profile"]>;
type GuardianRow = NonNullable<MyProfile["guardian"]>;
type DocumentRow = MyProfile["documents"][number];
type PreferenceRow = MyProfile["preferences"][number];
type GroupData = NonNullable<MyProfile["group"]>;
type HostelOption = Outputs["students"]["hostelOptions"][number];

const STATUS_LABEL: Record<string, string> = {
  applied: "Applied",
  verified: "Verified",
  ranklisted: "Ranklisted",
  offered: "Offer issued",
  allotted: "Allotted",
  rejected: "Rejected",
  withdrawn: "Withdrawn",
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
        Loading your application...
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
              {unauthorized ? "Sign in required" : "Could not load application"}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <p>
              {unauthorized
                ? "You need an account to apply for a hostel seat."
                : profileQuery.error.message}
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
            <CardTitle>Staff account</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p>
              You are signed in as staff. Student application forms are not
              needed for staff accounts.
            </p>
            <div className="flex flex-wrap gap-2">
              <Link className="nb-btn nb-btn--primary" href="/dashboard">
                Dashboard
              </Link>
              <Link className="nb-btn nb-btn--secondary" href="/allocator">
                Allocator console
              </Link>
              <Link className="nb-btn nb-btn--secondary" href="/structure">
                Structure manager
              </Link>
            </div>
          </CardContent>
        </Card>
      </main>
    );
  }

  const options = optionsQuery.data ?? [];

  return (
    <main className="mx-auto max-w-3xl space-y-6 px-6 py-12">
      <header className="space-y-2">
        <p className="nb-tag nb-tag--yellow">M1 - Allotment</p>
        <h1 className="text-3xl font-bold tracking-tight">
          Hostel application
        </h1>
        <p className="text-sm font-medium text-muted-foreground">
          {data.year.label} - registration{" "}
          {data.window?.open ? "open" : "closed"}
          {data.window
            ? ` (${new Date(data.window.opensAt).toLocaleDateString()} to ${new Date(
                data.window.closesAt,
              ).toLocaleDateString()})`
            : ""}
        </p>
        <Link className="nb-link text-sm" href="/dashboard">
          Back to dashboard
        </Link>
      </header>

      {data.allocation ? <AllocationCard allocation={data.allocation} /> : null}
      {data.offer ? (
        <Card className="nb-card--paper">
          <CardHeader>
            <CardTitle>Offer waiting</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <p>
              {data.offer.hostel.name} - room {data.offer.room.number} - bed{" "}
              {data.offer.bed.label}
            </p>
            <p className="text-muted-foreground">
              Respond before {new Date(data.offer.expiresAt).toLocaleString()}.
            </p>
            <Link className="nb-btn nb-btn--primary" href="/offers">
              Review offer
            </Link>
          </CardContent>
        </Card>
      ) : null}

      <ProfileSection profile={data.profile} />
      <GuardianSection guardian={data.guardian} />
      <DocumentsSection documents={data.documents} />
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
    </main>
  );
}

function AllocationCard({
  allocation,
}: {
  allocation: NonNullable<MyProfile["allocation"]>;
}) {
  return (
    <Card className="nb-card--paper">
      <CardHeader>
        <CardTitle>Current allocation</CardTitle>
      </CardHeader>
      <CardContent className="text-sm">
        <p className="font-bold">
          {allocation.hostel.name} - room {allocation.room.number} - bed{" "}
          {allocation.bed.label}
        </p>
        <p className="text-muted-foreground">
          Allocated on {allocation.startDate}
        </p>
      </CardContent>
    </Card>
  );
}

function ProfileSection({ profile }: { profile: ProfileRow | null }) {
  const utils = trpc.useUtils();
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
    onSuccess: () => utils.students.myProfile.invalidate(),
  });

  const locked =
    profile?.status === "resident" || profile?.status === "mess_only";

  return (
    <Card>
      <CardHeader>
        <CardTitle>Student profile</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {locked ? (
          <p className="nb-alert text-sm" role="status">
            Your profile is locked after allocation. Contact the Rector to
            change details.
          </p>
        ) : null}

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <Label htmlFor="rollNumber">Roll number (9 digits)</Label>
            <Input
              id="rollNumber"
              value={rollNumber}
              onChange={(event) => setRollNumber(event.target.value)}
              placeholder="231081023"
              disabled={locked}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="branch">Branch</Label>
            <Input
              id="branch"
              value={branch}
              onChange={(event) => setBranch(event.target.value)}
              placeholder="Computer Engineering"
              disabled={locked}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="admissionYear">Admission year</Label>
            <Input
              id="admissionYear"
              type="number"
              value={admissionYear}
              onChange={(event) => setAdmissionYear(event.target.value)}
              disabled={locked}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="studyYear">Study year</Label>
            <Input
              id="studyYear"
              type="number"
              min={1}
              max={6}
              value={studyYear}
              onChange={(event) => setStudyYear(event.target.value)}
              disabled={locked}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="gender">Gender (hostel type)</Label>
            <select
              id="gender"
              className="nb-input"
              value={gender}
              onChange={(event) =>
                setGender(event.target.value as "male" | "female")
              }
              disabled={locked}
            >
              <option value="male">Male - boys hostels</option>
              <option value="female">Female - girls hostels</option>
            </select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="phone">Phone</Label>
            <Input
              id="phone"
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              placeholder="9876543210"
              disabled={locked}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="bloodGroup">Blood group</Label>
            <Input
              id="bloodGroup"
              value={bloodGroup}
              onChange={(event) => setBloodGroup(event.target.value)}
              placeholder="B+"
              disabled={locked}
            />
          </div>
          <div className="space-y-1 sm:col-span-2">
            <Label htmlFor="address">Address</Label>
            <Input
              id="address"
              value={address}
              onChange={(event) => setAddress(event.target.value)}
              placeholder="Home address"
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
            DSY (direct second year) student
          </label>
          <p className="text-xs font-medium text-muted-foreground">
            First year uses CET percentile, DSY uses diploma percentage, seniors
            use CGPA.
          </p>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <div className="space-y-1">
            <Label htmlFor="cet">CET percentile</Label>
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
            <Label htmlFor="diploma">Diploma %</Label>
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
            Profile saved.
          </p>
        ) : null}

        <Button
          type="button"
          disabled={locked || save.isPending}
          onClick={() =>
            save.mutate({
              rollNumber,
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
            })
          }
        >
          {save.isPending ? "Saving..." : "Save profile"}
        </Button>
      </CardContent>
    </Card>
  );
}

function GuardianSection({ guardian }: { guardian: GuardianRow | null }) {
  const utils = trpc.useUtils();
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
        <CardTitle>Guardian details</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <Label htmlFor="guardianName">Name</Label>
            <Input
              id="guardianName"
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="guardianRelation">Relation</Label>
            <Input
              id="guardianRelation"
              value={relation}
              onChange={(event) => setRelation(event.target.value)}
              placeholder="Father"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="guardianPhone1">Phone</Label>
            <Input
              id="guardianPhone1"
              value={phone1}
              onChange={(event) => setPhone1(event.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="guardianPhone2">Alternate phone</Label>
            <Input
              id="guardianPhone2"
              value={phone2}
              onChange={(event) => setPhone2(event.target.value)}
            />
          </div>
          <div className="space-y-1 sm:col-span-2">
            <Label htmlFor="guardianAddress">Address</Label>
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
            Guardian saved.
          </p>
        ) : null}

        <Button
          type="button"
          disabled={save.isPending}
          onClick={() =>
            save.mutate({ name, relation, phone1, phone2, address })
          }
        >
          {save.isPending ? "Saving..." : "Save guardian"}
        </Button>
      </CardContent>
    </Card>
  );
}

function DocumentsSection({ documents }: { documents: DocumentRow[] }) {
  const utils = trpc.useUtils();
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
        <CardTitle>Documents</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-muted-foreground">
          Admission letter and marksheet are required before submitting. Paste a
          file URL for now.
        </p>

        {documents.length === 0 ? (
          <p className="text-sm">No documents uploaded.</p>
        ) : (
          <ul className="space-y-2">
            {documents.map((document) => (
              <li key={document.id} className="nb-row text-sm">
                <span className="font-bold capitalize">
                  {document.type.replaceAll("_", " ")}
                </span>
                <span className="flex items-center gap-2">
                  {document.verified ? (
                    <span className="nb-tag nb-tag--green">verified</span>
                  ) : (
                    <span className="nb-tag">pending</span>
                  )}
                  <a
                    className="nb-link"
                    href={document.fileUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    open
                  </a>
                  {!document.verified ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={remove.isPending}
                      onClick={() => remove.mutate({ documentId: document.id })}
                    >
                      remove
                    </Button>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        )}

        <div className="grid gap-3 sm:grid-cols-[1fr_2fr_auto]">
          <div className="space-y-1">
            <Label htmlFor="docType">Type</Label>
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
                  {value.replaceAll("_", " ")}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="docUrl">File URL</Label>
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
              Add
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
  const submit = trpc.students.submitApplication.useMutation({
    onSuccess: () => utils.students.myProfile.invalidate(),
  });
  const withdraw = trpc.students.withdrawApplication.useMutation({
    onSuccess: () => utils.students.myProfile.invalidate(),
  });

  const application = data.application;
  const status = application?.status ?? null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Application</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span>Status:</span>
          {status ? (
            <span className="nb-tag nb-tag--green">
              {STATUS_LABEL[status] ?? status}
            </span>
          ) : (
            <span className="nb-tag">not submitted</span>
          )}
          {!data.window?.open ? (
            <span className="nb-tag nb-tag--orange">window closed</span>
          ) : null}
        </div>

        {!data.profile ? (
          <p className="text-sm text-muted-foreground">
            Save your profile before submitting.
          </p>
        ) : null}

        {!application || status === "withdrawn" || status === "rejected" ? (
          <Button
            type="button"
            disabled={submit.isPending || !data.window?.open}
            onClick={() => submit.mutate()}
          >
            {submit.isPending ? "Submitting..." : "Submit application"}
          </Button>
        ) : null}

        {application && status !== "allotted" ? (
          <Button
            type="button"
            variant="secondary"
            disabled={withdraw.isPending}
            onClick={() => withdraw.mutate()}
          >
            {withdraw.isPending ? "Withdrawing..." : "Withdraw application"}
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
        <CardTitle>Hostel preferences</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-muted-foreground">
          Rank hostels in order. Only hostels matching your gender are listed.
        </p>

        {selected.length === 0 ? (
          <p className="text-sm">No preferences set.</p>
        ) : (
          <ol className="space-y-2">
            {selected.map((hostelId, index) => {
              const option = options.find((item) => item.id === hostelId);
              return (
                <li key={hostelId} className="nb-row text-sm">
                  <span>
                    <span className="font-bold">#{index + 1}</span>{" "}
                    {option
                      ? `${option.name} (${option.code})`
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
                      remove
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
            Preferences saved.
          </p>
        ) : null}

        <Button
          type="button"
          disabled={locked || save.isPending || selected.length === 0}
          onClick={() => save.mutate({ hostelIds: selected })}
        >
          {save.isPending ? "Saving..." : "Save preferences"}
        </Button>

        {locked ? (
          <p className="text-xs font-medium text-muted-foreground">
            Preferences unlock after you submit an application during an open
            window.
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
        <CardTitle>Allotment group</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-muted-foreground">
          Groups of 1 to 4 same-gender students are allotted together. The
          leader manages members.
        </p>

        {carriedOver ? (
          <div className="nb-alert space-y-1 text-sm" role="status">
            <p className="font-bold">
              Re-allotment for this year: you live in Block{" "}
              {reallotment.data?.room?.hostelCode} room{" "}
              {reallotment.data?.room?.number} (allotted in{" "}
              {reallotment.data?.yearLabel}).
            </p>
            <p>
              Keep it by applying as a carry-forward group with{" "}
              <strong>all</strong> your current roommates. Groups with an
              average CGPA of {reallotment.data?.threshold} or more keep the
              room; others join the ranklist for a new room. Or form a normal
              group to apply for a different room.
              {reallotment.data?.vacateOn
                ? ` Residents not re-allotted are vacated on ${reallotment.data.vacateOn}.`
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
                ? "Creating..."
                : carriedOver
                  ? "Apply for a new room"
                  : "Create group"}
            </Button>
            {carriedOver ? (
              <Button
                type="button"
                className="nb-btn--yellow"
                disabled={!canGroup || create.isPending}
                onClick={() => create.mutate({ carryForward: true })}
              >
                Keep my current room
              </Button>
            ) : null}
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              {group.retainRoomId ? (
                <span className="nb-tag nb-tag--yellow">carry-forward</span>
              ) : null}
              <span className="nb-tag">{group.status.replaceAll("_", " ")}</span>
              <span>Average score: {group.avgCgpa ?? "pending"}</span>
              {group.isLeader ? (
                <span className="nb-tag nb-tag--yellow">leader</span>
              ) : null}
            </div>

            <ul className="space-y-2">
              {group.members.map((member) => (
                <li key={member.studentId} className="nb-row text-sm">
                  <span>
                    <span className="font-bold">{member.name}</span> -{" "}
                    {member.rollNumber} - {member.branch} (year{" "}
                    {member.studyYear})
                  </span>
                  {group.isLeader ? (
                    member.studentId === group.leaderStudentId ? (
                      <span className="nb-tag">leader</span>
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
                        remove
                      </Button>
                    )
                  ) : null}
                </li>
              ))}
            </ul>

            {group.retainRoomId && group.status === "retention_denied" ? (
              <p className="text-sm text-muted-foreground">
                The room could not be kept. Your group stays in the ranklist
                for a new room.
              </p>
            ) : null}
            {group.retainRoomId && group.status === "retained" ? (
              <p className="text-sm font-bold">
                Approved: your group keeps its room for this year.
              </p>
            ) : null}

            {group.isLeader && group.status === "forming" && group.members.length < 4 ? (
              <div className="flex flex-wrap items-end gap-2">
                <div className="space-y-1">
                  <Label htmlFor="memberRoll">Add by roll number</Label>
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
                  Add member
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
                  {requestRetention.isPending ? "Sending..." : "Request to keep room"}
                </Button>
              ) : null}
              {group.status !== "retained" ? (
                <Button
                  type="button"
                  variant="secondary"
                  disabled={leave.isPending}
                  onClick={() => leave.mutate()}
                >
                  {group.isLeader ? "Disband group" : "Leave group"}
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
