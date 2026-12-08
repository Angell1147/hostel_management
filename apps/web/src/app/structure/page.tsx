"use client";

import Link from "next/link";
import { useState } from "react";
import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "@hostel/api";
import { Button, Card, CardContent, CardHeader, CardTitle, Input, Label } from "@hostel/ui";
import { trpc } from "@/lib/trpc";
import { useLocale } from "@/lib/locale";
import { LoadError, isSignedOut } from "@/components/load-error";
import { placeLabel, enumLabel } from "@/lib/labels";

type Outputs = inferRouterOutputs<AppRouter>;
type Tree = Outputs["structure"]["tree"];
type HostelRow = Tree[number];
type FloorRow = HostelRow["floors"][number];
type RoomRow = FloorRow["rooms"][number];

export default function StructurePage() {
  const { t } = useLocale();
  const me = trpc.auth.me.useQuery(undefined, { retry: false });
  const roles = me.data?.assignments.map((assignment) => assignment.role) ?? [];
  const canManage = roles.includes("rector") || roles.includes("administrator");

  const tree = trpc.structure.tree.useQuery(undefined, {
    enabled: canManage,
    retry: false,
  });

  if (me.isLoading) {
    return <main className="mx-auto max-w-4xl px-6 py-12">{t("structure.checkingAccess")}</main>;
  }

  if (me.error && !isSignedOut(me.error)) {
    return <LoadError onRetry={() => void me.refetch()} />;
  }

  if (me.error) {
    return (
      <main className="mx-auto max-w-4xl space-y-6 px-6 py-12">
        <Card>
          <CardHeader>
            <CardTitle>{t("structure.signInRequired")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <p>{t("structure.signInBody")}</p>
            <Link className="nb-btn nb-btn--primary" href="/login">
              {t("structure.goToSignIn")}
            </Link>
          </CardContent>
        </Card>
      </main>
    );
  }

  if (!canManage) {
    return (
      <main className="mx-auto max-w-4xl space-y-6 px-6 py-12">
        <Card>
          <CardHeader>
            <CardTitle>{t("structure.accessRequired")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <p>{t("structure.accessBody")}</p>
            <Link className="nb-btn nb-btn--secondary" href="/dashboard">
              {t("structure.backToDashboard")}
            </Link>
          </CardContent>
        </Card>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-4xl space-y-6 px-6 py-12">
      <header className="space-y-2">
        <p className="nb-tag nb-tag--yellow">{t("structure.tag")}</p>
        <h1 className="text-3xl font-bold tracking-tight">{t("structure.title")}</h1>
        <p className="text-sm font-medium text-muted-foreground">
          {t("structure.subtitle")}
        </p>
        <Link className="nb-link text-sm" href="/dashboard">
          {t("structure.backToDashboard")}
        </Link>
      </header>

      <CreateHostelForm />

      {tree.isLoading ? <p className="text-sm">{t("structure.loading")}</p> : null}
      {tree.error ? (
        <p className="nb-alert" role="alert">
          {tree.error.message}
        </p>
      ) : null}

      {tree.data?.map((hostel) => (
        <HostelBlock key={hostel.id} hostel={hostel} />
      ))}
    </main>
  );
}

function CreateHostelForm() {
  const { t } = useLocale();
  const utils = trpc.useUtils();
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [type, setType] = useState<"boys" | "girls">("boys");

  const create = trpc.structure.createHostel.useMutation({
    onSuccess: () => {
      setCode("");
      setName("");
      utils.structure.tree.invalidate();
    },
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("structure.newHostel")}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-[1fr_2fr_1fr_auto]">
          <div className="space-y-1">
            <Label htmlFor="hostelCode">{t("structure.code")}</Label>
            <Input
              id="hostelCode"
              value={code}
              onChange={(event) => setCode(event.target.value)}
              placeholder="F"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="hostelName">{t("structure.name")}</Label>
            <Input
              id="hostelName"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder={t("structure.hostelNamePlaceholder")}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="hostelType">{t("structure.type")}</Label>
            <select
              id="hostelType"
              className="nb-input"
              value={type}
              onChange={(event) => setType(event.target.value as "boys" | "girls")}
            >
              <option value="boys">{t("structure.boys")}</option>
              <option value="girls">{t("structure.girls")}</option>
            </select>
          </div>
          <div className="flex items-end">
            <Button
              type="button"
              disabled={create.isPending || code.trim() === "" || name.trim() === ""}
              onClick={() => create.mutate({ code, name, type })}
            >
              {t("structure.create")}
            </Button>
          </div>
        </div>
        {create.error ? (
          <p className="nb-alert" role="alert">
            {create.error.message}
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}

function HostelBlock({ hostel }: { hostel: HostelRow }) {
  const { t } = useLocale();
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          {placeLabel(hostel.name, hostel.code)} · {enumLabel(t, hostel.type)}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <CreateFloorForm hostelId={hostel.id} />
        {hostel.floors.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("structure.noFloors")}</p>
        ) : (
          hostel.floors.map((floor) => (
            <FloorBlock key={floor.id} hostelId={hostel.id} floor={floor} />
          ))
        )}
      </CardContent>
    </Card>
  );
}

function CreateFloorForm({ hostelId }: { hostelId: string }) {
  const { t } = useLocale();
  const utils = trpc.useUtils();
  const [number, setNumber] = useState("");

  const create = trpc.structure.createFloor.useMutation({
    onSuccess: () => {
      setNumber("");
      utils.structure.tree.invalidate();
    },
  });

  return (
    <div className="flex flex-wrap items-end gap-2">
      <div className="space-y-1">
        <Label htmlFor={`floor-${hostelId}`}>{t("structure.floorNumber")}</Label>
        <Input
          id={`floor-${hostelId}`}
          type="number"
          value={number}
          onChange={(event) => setNumber(event.target.value)}
          className="w-28"
        />
      </div>
      <Button
        type="button"
        variant="secondary"
        disabled={create.isPending || number === ""}
        onClick={() => create.mutate({ hostelId, number: Number(number) })}
      >
        {t("structure.addFloor")}
      </Button>
      {create.error ? (
        <p className="nb-alert text-sm" role="alert">
          {create.error.message}
        </p>
      ) : null}
    </div>
  );
}

function FloorBlock({ hostelId, floor }: { hostelId: string; floor: FloorRow }) {
  const { t } = useLocale();
  return (
    <div className="space-y-3 border-2 border-nb-black p-3">
      <h3 className="text-sm font-bold">{t("structure.floorLabel", { number: floor.number })}</h3>
      <CreateRoomForm hostelId={hostelId} floorId={floor.id} />
      {floor.rooms.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("structure.noRooms")}</p>
      ) : (
        <ul className="space-y-2">
          {floor.rooms.map((room) => (
            <RoomLine key={room.id} room={room} />
          ))}
        </ul>
      )}
    </div>
  );
}

function CreateRoomForm({ hostelId, floorId }: { hostelId: string; floorId: string }) {
  const { t } = useLocale();
  const utils = trpc.useUtils();
  const [number, setNumber] = useState("");
  const [capacity, setCapacity] = useState("2");

  const create = trpc.structure.createRoom.useMutation({
    onSuccess: () => {
      setNumber("");
      utils.structure.tree.invalidate();
    },
  });

  return (
    <div className="flex flex-wrap items-end gap-2">
      <div className="space-y-1">
        <Label htmlFor={`room-${floorId}`}>{t("structure.roomNumber")}</Label>
        <Input
          id={`room-${floorId}`}
          value={number}
          onChange={(event) => setNumber(event.target.value)}
          className="w-32"
        />
      </div>
      <div className="space-y-1">
        <Label htmlFor={`capacity-${floorId}`}>{t("structure.capacity")}</Label>
        <Input
          id={`capacity-${floorId}`}
          type="number"
          min={1}
          max={6}
          value={capacity}
          onChange={(event) => setCapacity(event.target.value)}
          className="w-24"
        />
      </div>
      <Button
        type="button"
        disabled={create.isPending || number.trim() === "" || capacity === ""}
        onClick={() =>
          create.mutate({ hostelId, floorId, number, capacity: Number(capacity) })
        }
      >
        {t("structure.addRoom")}
      </Button>
      {create.error ? (
        <p className="nb-alert text-sm" role="alert">
          {create.error.message}
        </p>
      ) : null}
    </div>
  );
}

function RoomLine({ room }: { room: RoomRow }) {
  const { t } = useLocale();
  const utils = trpc.useUtils();
  const [capacity, setCapacity] = useState(String(room.capacity));

  const update = trpc.structure.updateRoomCapacity.useMutation({
    onSuccess: () => utils.structure.tree.invalidate(),
  });

  return (
    <li className="nb-row text-sm">
      <span>
        <span className="font-bold">
          {t("structure.roomLabel", { number: room.number })}
        </span>{" "}
        - {t("structure.bedsOccupied", { occupied: room.occupiedBeds, total: room.totalBeds })}
      </span>
      <span className="flex items-center gap-2">
        <Input
          type="number"
          min={1}
          max={6}
          value={capacity}
          onChange={(event) => setCapacity(event.target.value)}
          className="w-20"
          aria-label={t("structure.capacityForRoom", { number: room.number })}
        />
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={update.isPending || capacity === String(room.capacity)}
          onClick={() => update.mutate({ roomId: room.id, capacity: Number(capacity) })}
        >
          {t("structure.save")}
        </Button>
      </span>
    </li>
  );
}
