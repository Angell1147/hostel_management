"use client";

import Link from "next/link";
import { useState } from "react";
import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "@hostel/api";
import { Button, Card, CardContent, CardHeader, CardTitle, Input, Label } from "@hostel/ui";
import { trpc } from "@/lib/trpc";

type Outputs = inferRouterOutputs<AppRouter>;
type Tree = Outputs["structure"]["tree"];
type HostelRow = Tree[number];
type FloorRow = HostelRow["floors"][number];
type RoomRow = FloorRow["rooms"][number];

export default function StructurePage() {
  const me = trpc.auth.me.useQuery(undefined, { retry: false });
  const roles = me.data?.assignments.map((assignment) => assignment.role) ?? [];
  const canManage = roles.includes("rector") || roles.includes("administrator");

  const tree = trpc.structure.tree.useQuery(undefined, {
    enabled: canManage,
    retry: false,
  });

  if (me.isLoading) {
    return <main className="mx-auto max-w-4xl px-6 py-12">Checking access...</main>;
  }

  if (me.error) {
    return (
      <main className="mx-auto max-w-4xl space-y-6 px-6 py-12">
        <Card>
          <CardHeader>
            <CardTitle>Sign in required</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <p>Sign in with a Rector or Administrator account to manage hostel structure.</p>
            <Link className="nb-btn nb-btn--primary" href="/login">
              Go to sign in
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
            <CardTitle>Rector or Administrator access required</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <p>Structure changes are limited to Rectors and Administrators.</p>
            <Link className="nb-btn nb-btn--secondary" href="/dashboard">
              Back to dashboard
            </Link>
          </CardContent>
        </Card>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-4xl space-y-6 px-6 py-12">
      <header className="space-y-2">
        <p className="nb-tag nb-tag--yellow">M1 - Structure</p>
        <h1 className="text-3xl font-bold tracking-tight">Hostel structure</h1>
        <p className="text-sm font-medium text-muted-foreground">
          Add hostels, floors and rooms. Beds are generated from room capacity.
        </p>
        <Link className="nb-link text-sm" href="/dashboard">
          Back to dashboard
        </Link>
      </header>

      <CreateHostelForm />

      {tree.isLoading ? <p className="text-sm">Loading structure...</p> : null}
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
        <CardTitle>New hostel</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-[1fr_2fr_1fr_auto]">
          <div className="space-y-1">
            <Label htmlFor="hostelCode">Code</Label>
            <Input
              id="hostelCode"
              value={code}
              onChange={(event) => setCode(event.target.value)}
              placeholder="F"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="hostelName">Name</Label>
            <Input
              id="hostelName"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Hostel F"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="hostelType">Type</Label>
            <select
              id="hostelType"
              className="nb-input"
              value={type}
              onChange={(event) => setType(event.target.value as "boys" | "girls")}
            >
              <option value="boys">Boys</option>
              <option value="girls">Girls</option>
            </select>
          </div>
          <div className="flex items-end">
            <Button
              type="button"
              disabled={create.isPending || code.trim() === "" || name.trim() === ""}
              onClick={() => create.mutate({ code, name, type })}
            >
              Create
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
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          {hostel.name} ({hostel.code}) - {hostel.type}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <CreateFloorForm hostelId={hostel.id} />
        {hostel.floors.length === 0 ? (
          <p className="text-sm text-muted-foreground">No floors yet.</p>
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
        <Label htmlFor={`floor-${hostelId}`}>Floor number</Label>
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
        Add floor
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
  return (
    <div className="space-y-3 border-2 border-nb-black p-3">
      <h3 className="text-sm font-bold">Floor {floor.number}</h3>
      <CreateRoomForm hostelId={hostelId} floorId={floor.id} />
      {floor.rooms.length === 0 ? (
        <p className="text-sm text-muted-foreground">No rooms yet.</p>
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
        <Label htmlFor={`room-${floorId}`}>Room number</Label>
        <Input
          id={`room-${floorId}`}
          value={number}
          onChange={(event) => setNumber(event.target.value)}
          className="w-32"
        />
      </div>
      <div className="space-y-1">
        <Label htmlFor={`capacity-${floorId}`}>Capacity</Label>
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
        Add room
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
  const utils = trpc.useUtils();
  const [capacity, setCapacity] = useState(String(room.capacity));

  const update = trpc.structure.updateRoomCapacity.useMutation({
    onSuccess: () => utils.structure.tree.invalidate(),
  });

  return (
    <li className="nb-row text-sm">
      <span>
        <span className="font-bold">Room {room.number}</span> - {room.occupiedBeds}/
        {room.totalBeds} beds occupied
      </span>
      <span className="flex items-center gap-2">
        <Input
          type="number"
          min={1}
          max={6}
          value={capacity}
          onChange={(event) => setCapacity(event.target.value)}
          className="w-20"
          aria-label={`Capacity for room ${room.number}`}
        />
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={update.isPending || capacity === String(room.capacity)}
          onClick={() => update.mutate({ roomId: room.id, capacity: Number(capacity) })}
        >
          Save
        </Button>
      </span>
    </li>
  );
}
