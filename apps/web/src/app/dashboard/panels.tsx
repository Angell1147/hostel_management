import Link from "next/link";
import type { ReactNode } from "react";
import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "@hostel/api";

type Dashboard = inferRouterOutputs<AppRouter>["dashboard"];

const MEAL_LABEL: Record<string, string> = {
  breakfast: "Breakfast",
  lunch: "Lunch",
  dinner: "Dinner",
};

const OUTPASS_LABEL: Record<string, string> = {
  pending: "awaiting approval",
  approved: "approved, not left yet",
  out: "out",
  overdue: "overdue",
};

const FEE_LABEL: Record<string, string> = {
  unpaid: "unpaid",
  submitted: "proof submitted, awaiting verification",
  verified: "paid and verified",
  rejected: "proof rejected, resubmit",
};

function formatDateTime(value: string | Date) {
  return new Date(value).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatDate(value: string | Date) {
  return new Date(value).toLocaleDateString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
  });
}

function formatMoney(value: string | number) {
  return `₹${Number(value).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

function inMinutes(minutes: number) {
  if (minutes < 60) return `in ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  return `in ${hours} h ${minutes % 60} min`;
}

function Widget({
  title,
  href,
  children,
  wide = false,
  paper = false,
}: {
  title: string;
  href?: string;
  children: ReactNode;
  wide?: boolean;
  paper?: boolean;
}) {
  return (
    <section className={`nb-card space-y-3 p-4 ${paper ? "nb-card--paper" : "nb-card--white"} ${wide ? "sm:col-span-2" : ""}`}>
      <header className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-bold">{title}</h2>
        {href ? (
          <Link className="nb-link text-sm" href={href}>
            open
          </Link>
        ) : null}
      </header>
      {children}
    </section>
  );
}

function Stat({ value, label, alert = false }: { value: ReactNode; label: string; alert?: boolean }) {
  return (
    <div className={`nb-stat ${alert ? "nb-stat--alert" : ""}`}>
      <span className="nb-stat__value">{value}</span>
      <span className="nb-stat__label">{label}</span>
    </div>
  );
}

function Stats({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">{children}</div>;
}

function Muted({ children }: { children: ReactNode }) {
  return <p className="text-sm text-muted-foreground">{children}</p>;
}

function Grid({ children }: { children: ReactNode }) {
  return <div className="grid gap-6 sm:grid-cols-2">{children}</div>;
}

function NoticesWidget({ notices }: { notices: Dashboard["student"]["notices"] }) {
  return (
    <Widget title="Notices" href="/notices">
      <Stats>
        <Stat value={notices.unread} label="unread" alert={notices.unread > 0} />
      </Stats>
      {notices.latest.length === 0 ? (
        <Muted>No notices right now.</Muted>
      ) : (
        <ul className="space-y-2">
          {notices.latest.map((notice) => (
            <li key={notice.id} className="nb-row text-sm">
              <span className="font-bold">
                {notice.pinned ? "📌 " : ""}
                {notice.title}
              </span>
              <span className="flex items-center gap-2 text-xs text-muted-foreground">
                {!notice.readAt ? <span className="nb-tag nb-tag--red">new</span> : null}
                {formatDate(notice.createdAt)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Widget>
  );
}

function CurfewWidget({ curfew }: { curfew: Dashboard["student"]["curfew"] }) {
  return (
    <Widget title="Today's in-time" paper>
      <p className="text-3xl font-bold">{curfew.curfewTime}</p>
      <Muted>
        {curfew.isWeekend ? "Weekend" : "Weekday"} curfew (weekdays {curfew.weekdayTime}, weekends{" "}
        {curfew.weekendTime}).{curfew.afterCurfew ? " Curfew has passed." : ""}
      </Muted>
    </Widget>
  );
}

function ComplaintsWidget({
  complaints,
  scope,
}: {
  complaints: Dashboard["warden"]["complaints"];
  scope: string;
}) {
  return (
    <Widget title="Complaints" href="/complaints">
      <Muted>{scope}</Muted>
      <Stats>
        <Stat value={complaints.open} label="open" alert={complaints.open > 0} />
        <Stat value={complaints.inProgress} label="in progress" />
      </Stats>
      {complaints.latest.length > 0 ? (
        <ul className="space-y-2">
          {complaints.latest.map((complaint) => (
            <li key={complaint.id} className="nb-row items-start text-sm">
              <span>
                <span className="nb-tag mr-2">{complaint.category}</span>
                {complaint.body}
              </span>
              <span className="shrink-0 text-xs text-muted-foreground">
                {complaint.hostelCode ?? ""} {formatDate(complaint.createdAt)}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </Widget>
  );
}

function AttendanceWidget({ attendance }: { attendance: Dashboard["warden"]["attendance"] }) {
  return (
    <Widget title="Tonight's attendance" href="/security">
      {attendance.length === 0 ? (
        <Muted>No hostel is assigned to you.</Muted>
      ) : (
        <ul className="space-y-2">
          {attendance.map((row) => (
            <li key={row.hostelId} className="nb-row text-sm">
              <span className="font-bold">{row.hostelName}</span>
              {row.marked ? (
                <span className="text-xs">
                  {row.present} present · {row.absent} absent · {row.onOut} on outpass
                </span>
              ) : (
                <span className="nb-tag nb-tag--orange">not marked · {row.residents} residents</span>
              )}
            </li>
          ))}
        </ul>
      )}
    </Widget>
  );
}

function FlaggedWidget({ flagged }: { flagged: Dashboard["warden"]["flagged"] }) {
  return (
    <Widget title="Flagged absences" href="/security">
      <Muted>3 or more nights absent in a row (last 30 days).</Muted>
      {flagged.total === 0 ? (
        <Muted>Nobody is flagged.</Muted>
      ) : (
        <ul className="space-y-2">
          {flagged.latest.map((row) => (
            <li key={row.studentId} className="nb-row text-sm">
              <span>
                <span className="font-bold">{row.studentName}</span>{" "}
                <span className="text-muted-foreground">
                  {row.rollNumber} · {row.hostelCode}
                </span>
              </span>
              <span className="nb-tag nb-tag--red">{row.streak} nights</span>
            </li>
          ))}
          {flagged.total > flagged.latest.length ? (
            <li className="text-xs text-muted-foreground">and {flagged.total - flagged.latest.length} more</li>
          ) : null}
        </ul>
      )}
    </Widget>
  );
}

function OccupancyList({ hostels }: { hostels: Dashboard["allocator"]["occupancy"] }) {
  return (
    <ul className="space-y-2">
      {hostels.map((hostel) => (
        <li key={hostel.hostelId} className="nb-row text-sm">
          <span className="font-bold">{hostel.hostelName}</span>
          <span className="text-xs">
            {hostel.occupied} / {hostel.beds} beds ({hostel.beds ? Math.round((hostel.occupied / hostel.beds) * 100) : 0}
            %)
          </span>
        </li>
      ))}
    </ul>
  );
}

export function StudentPanel({ data }: { data: Dashboard["student"] }) {
  if (!data.hasProfile) {
    return (
      <Grid>
        <Widget title="Get started" href="/apply" paper>
          <Muted>
            Fill in your profile and hostel application to unlock your mess card, fees and outpasses.
          </Muted>
          <Link className="nb-btn nb-btn--primary" href="/apply">
            Open my application
          </Link>
        </Widget>
        <NoticesWidget notices={data.notices} />
      </Grid>
    );
  }

  const { mess, outpass, fee, marketplace, complaints } = data;
  return (
    <Grid>
      <Widget title="Mess card" href="/mess" paper>
        <p className="text-sm font-bold">
          {mess.name ?? "No mess yet"}
          {mess.name && !mess.subscribed ? " · not subscribed this month" : ""}
        </p>
        {mess.nextMeal ? (
          <p className="text-sm">
            {mess.nextMeal.windowOpen ? "Now serving" : "Next meal"}:{" "}
            <span className="font-bold">{MEAL_LABEL[mess.nextMeal.meal]}</span> {mess.nextMeal.startTime}–
            {mess.nextMeal.endTime}
            {!mess.nextMeal.windowOpen ? ` (${inMinutes(mess.nextMeal.startsInMinutes)})` : ""}
          </p>
        ) : null}
        <Stats>
          <Stat value={mess.pendingLeaves} label="leaves pending" />
        </Stats>
        <Link className="nb-btn nb-btn--primary" href="/mess">
          Show my mess card
        </Link>
      </Widget>

      <CurfewWidget curfew={data.curfew} />

      <Widget title="Outpass" href="/outpass">
        {outpass.active ? (
          <p className="text-sm">
            <span className="nb-tag nb-tag--yellow mr-2">{OUTPASS_LABEL[outpass.active.status] ?? outpass.active.status}</span>
            {outpass.active.destination}, back by {formatDateTime(outpass.active.expectedReturnAt)}
          </p>
        ) : (
          <Muted>No active outpass.</Muted>
        )}
        <Stats>
          <Stat value={outpass.pending} label="awaiting approval" />
        </Stats>
        {outpass.lastReturnAt ? <Muted>Last return: {formatDateTime(outpass.lastReturnAt)}</Muted> : null}
      </Widget>

      <Widget title="Hostel fee" href="/fees">
        {fee.status ? (
          <p className="text-sm">
            <span className="font-bold">{formatMoney(fee.amount ?? 0)}</span> · {FEE_LABEL[fee.status]}
          </p>
        ) : (
          <Muted>No fee assigned yet.</Muted>
        )}
        <Muted>
          Payment window {fee.windowOpen ? "open" : "closed"}
          {fee.windowOpen && fee.closesAt ? `, closes ${formatDate(fee.closesAt)}` : ""}.
        </Muted>
      </Widget>

      <NoticesWidget notices={data.notices} />

      <Widget title="Complaints" href="/complaints">
        <Muted>Anonymous complaints are followed with your tracking code.</Muted>
        <Stats>
          <Stat value={complaints.openRequests} label="open maintenance requests" />
        </Stats>
      </Widget>

      <Widget title="Marketplace" href="/marketplace">
        <Stats>
          <Stat value={marketplace.unreadMessages} label="unread messages" alert={marketplace.unreadMessages > 0} />
          <Stat value={marketplace.activeListings} label="my listings" />
        </Stats>
        <Link className="nb-link text-sm" href="/marketplace/chats">
          Open chats
        </Link>
      </Widget>
    </Grid>
  );
}

export function WardenPanel({ data }: { data: Dashboard["warden"] }) {
  return (
    <Grid>
      <CurfewWidget curfew={data.curfew} />
      <Widget title="Outpasses" href="/security">
        <Stats>
          <Stat value={data.outpass.pending} label="to approve" alert={data.outpass.pending > 0} />
          <Stat value={data.outpass.out} label="out now" />
          <Stat value={data.outpass.overdue} label="overdue" alert={data.outpass.overdue > 0} />
        </Stats>
      </Widget>
      <AttendanceWidget attendance={data.attendance} />
      <ComplaintsWidget complaints={data.complaints} scope="Non-mess complaints from your hostel." />
      <NoticesWidget notices={data.notices} />
      <FlaggedWidget flagged={data.flagged} />
    </Grid>
  );
}

export function RectorPanel({ data }: { data: Dashboard["rector"] }) {
  return (
    <Grid>
      <NoticesWidget notices={data.notices} />
      <ComplaintsWidget complaints={data.complaints} scope="All complaints from your hostel." />
      <AttendanceWidget attendance={data.attendance} />
      <Widget title="Staff on leave" href="/staff">
        <Stats>
          <Stat value={data.staffLeave.onLeaveToday.length} label="on leave today" />
          <Stat value={data.staffLeave.pending} label="to decide" alert={data.staffLeave.pending > 0} />
        </Stats>
        {data.staffLeave.onLeaveToday.length > 0 ? (
          <ul className="space-y-2">
            {data.staffLeave.onLeaveToday.slice(0, 5).map((row) => (
              <li key={row.id} className="nb-row text-sm">
                <span className="font-bold">{row.name}</span>
                <span className="text-xs">
                  {formatDate(row.fromDate)} – {formatDate(row.toDate)}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
      </Widget>
      <FlaggedWidget flagged={data.flagged} />
    </Grid>
  );
}

export function MessManagerPanel({ data }: { data: Dashboard["messManager"] }) {
  return (
    <Grid>
      <Widget title={`Today at ${data.mess.name}`} href="/mess/manage" paper>
        <Stats>
          <Stat value={data.scansToday} label="meals served" />
          <Stat value={data.absentToday} label="on leave today" />
          <Stat value={data.subscribers} label="subscribers" />
          <Stat value={data.pendingLeaves} label="leaves to decide" alert={data.pendingLeaves > 0} />
        </Stats>
      </Widget>
      <Widget title="Today's menu" href="/mess/manage">
        {data.menu.title ? <Muted>{data.menu.title}</Muted> : <Muted>No published menu yet.</Muted>}
        {data.menu.today.length > 0 ? (
          <ul className="space-y-2">
            {(["breakfast", "lunch", "dinner"] as const).map((meal) => {
              const items = data.menu.today.filter((item) => item.meal === meal);
              if (items.length === 0) return null;
              return (
                <li key={meal} className="nb-row items-start text-sm">
                  <span className="font-bold">{MEAL_LABEL[meal]}</span>
                  <span className="text-right">{items.map((item) => item.name).join(", ")}</span>
                </li>
              );
            })}
          </ul>
        ) : null}
        <Link className="nb-btn nb-btn--secondary nb-btn--sm" href="/mess/manage">
          Edit menu
        </Link>
      </Widget>
      <ComplaintsWidget complaints={data.complaints} scope="Mess complaints." />
    </Grid>
  );
}

export function MessStaffPanel({ data }: { data: Dashboard["messStaff"] }) {
  if (!data.mess) {
    return <Muted>No mess is assigned to you yet. Ask the Administrator.</Muted>;
  }
  return (
    <Grid>
      <Widget title={data.mess.name} paper>
        <p className="text-sm">
          {data.currentMeal ? (
            <>
              Now serving: <span className="font-bold">{MEAL_LABEL[data.currentMeal]}</span>
            </>
          ) : (
            "No meal window is open."
          )}
        </p>
        <Stats>
          <Stat value={data.scansToday} label="meals served today" />
        </Stats>
        <ul className="space-y-1 text-xs">
          {data.slots.map((slot) => (
            <li key={slot.meal}>
              {MEAL_LABEL[slot.meal]}: {slot.startTime}–{slot.endTime}
            </li>
          ))}
        </ul>
      </Widget>
    </Grid>
  );
}

export function WatchmanPanel({ data }: { data: Dashboard["watchman"] }) {
  if (data.zones.length === 0) {
    return <Muted>No security zone is assigned to you yet. Ask the Administrator.</Muted>;
  }
  return (
    <Grid>
      <Widget title="Gate register today" href="/gate" paper>
        <Muted>Zones: {data.zones.map((zone) => zone.name).join(", ")}</Muted>
        <Stats>
          <Stat value={data.gate.outToday} label="went out" />
          <Stat value={data.gate.inToday} label="came in" />
          <Stat value={data.outNow.out} label="still out" />
          <Stat value={data.outNow.overdue} label="overdue" alert={data.outNow.overdue > 0} />
        </Stats>
        {data.gate.recent.length > 0 ? (
          <ul className="space-y-2">
            {data.gate.recent.map((row) => (
              <li key={row.id} className="nb-row text-sm">
                <span>
                  <span className={`nb-tag mr-2 ${row.direction === "in" ? "nb-tag--green" : "nb-tag--yellow"}`}>
                    {row.direction}
                  </span>
                  {row.studentName} <span className="text-muted-foreground">{row.hostelCode}</span>
                </span>
                <span className="text-xs">{formatDateTime(row.scannedAt)}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </Widget>
      <Widget title="Visitors" href="/gate">
        <Stats>
          <Stat value={data.visitors.insideCount} label="inside now" alert={data.visitors.insideCount > 0} />
          <Stat value={data.visitors.today} label="today" />
        </Stats>
        {data.visitors.inside.length > 0 ? (
          <ul className="space-y-2">
            {data.visitors.inside.map((visitor) => (
              <li key={visitor.id} className="nb-row text-sm">
                <span>
                  <span className="font-bold">{visitor.name}</span>{" "}
                  <span className="text-muted-foreground">{visitor.purpose ?? ""}</span>
                </span>
                <span className="text-xs">since {formatDateTime(visitor.inAt)}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </Widget>
    </Grid>
  );
}

export function AllocatorPanel({ data }: { data: Dashboard["allocator"] }) {
  return (
    <Grid>
      <Widget title={`Ranklist ${data.year.label}`} href="/allocator" paper>
        <Stats>
          <Stat value={data.toVerify} label="to verify" alert={data.toVerify > 0} />
          <Stat value={data.ranklist.verified} label="verified" />
          <Stat value={data.ranklist.generated} label="ranked" />
          <Stat value={data.ranklist.published} label="published" />
        </Stats>
      </Widget>
      <Widget title="Offers" href="/allocator">
        <Stats>
          <Stat value={data.offers.pending} label="pending" />
          <Stat value={data.offers.expiringSoon} label="expire in 24 h" alert={data.offers.expiringSoon > 0} />
        </Stats>
        {data.offers.next.length > 0 ? (
          <ul className="space-y-2">
            {data.offers.next.map((offer) => (
              <li key={offer.id} className="nb-row text-sm">
                <span>
                  <span className="font-bold">{offer.name}</span>{" "}
                  <span className="text-muted-foreground">
                    {offer.hostelCode}-{offer.roomNumber}
                  </span>
                </span>
                <span className="text-xs">expires {formatDateTime(offer.expiresAt)}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </Widget>
      <Widget title="Occupancy" href="/structure" wide>
        <OccupancyList hostels={data.occupancy} />
      </Widget>
    </Grid>
  );
}

export function AccountantPanel({ data }: { data: Dashboard["accountant"] }) {
  return (
    <Grid>
      <Widget title="Verification queue" href="/fees/manage" paper>
        <Stats>
          <Stat value={data.queue.submitted} label="payments to verify" alert={data.queue.submitted > 0} />
          <Stat value={data.feeProofsToVerify} label="fee proofs to verify" />
        </Stats>
        {data.queue.oldest.length > 0 ? (
          <ul className="space-y-2">
            {data.queue.oldest.map((payment) => (
              <li key={payment.id} className="nb-row text-sm">
                <span>
                  <span className="font-bold">{payment.studentName}</span>{" "}
                  <span className="text-muted-foreground">{payment.rollNumber}</span>
                </span>
                <span className="text-xs">
                  {formatMoney(payment.amount)} · paid {formatDate(payment.paidAt)}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
      </Widget>
      <Widget title="Fee window" href="/fees/manage">
        {data.window ? (
          <p className="text-sm">
            <span className={`nb-tag mr-2 ${data.window.open ? "nb-tag--green" : "nb-tag--red"}`}>
              {data.window.open ? "open" : "closed"}
            </span>
            {data.window.opensAt ? `${formatDate(data.window.opensAt)} – ` : ""}
            {data.window.closesAt ? formatDate(data.window.closesAt) : "no end date"}
          </p>
        ) : (
          <Muted>No fee window set for {data.year.label}.</Muted>
        )}
      </Widget>
      <Widget title="Receipts" href="/fees/manage">
        <Stats>
          <Stat value={data.receipts.thisYear} label="issued this year" />
        </Stats>
        {data.receipts.latest.length > 0 ? (
          <ul className="space-y-2">
            {data.receipts.latest.map((receipt) => (
              <li key={receipt.id} className="nb-row text-sm">
                <span className="font-bold">{receipt.number}</span>
                <span className="text-xs">
                  {formatMoney(receipt.amount)} · {formatDate(receipt.issuedAt)}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
      </Widget>
    </Grid>
  );
}

export function AdminPanel({ data }: { data: Dashboard["admin"] }) {
  const { counts, occupancy } = data;
  return (
    <Grid>
      <Widget title={`College today · ${data.year.label}`} paper wide>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Stat value={counts.applicationsToVerify} label="applications to verify" alert={counts.applicationsToVerify > 0} />
          <Stat value={counts.pendingOffers} label="pending offers" />
          <Stat value={counts.feePaymentsToVerify} label="fee payments to verify" alert={counts.feePaymentsToVerify > 0} />
          <Stat value={counts.openComplaints} label="open complaints" alert={counts.openComplaints > 0} />
          <Stat value={counts.pendingOutpasses} label="outpasses to approve" />
          <Stat value={counts.overdueOutpasses} label="overdue returns" alert={counts.overdueOutpasses > 0} />
          <Stat value={counts.pendingStaffLeave} label="staff leave pending" />
          <Stat value={counts.disabledAccounts} label="disabled accounts" />
        </div>
      </Widget>
      <Widget title="Occupancy" href="/structure">
        <p className="text-sm font-bold">
          {occupancy.occupied} / {occupancy.beds} beds filled
        </p>
        <OccupancyList hostels={occupancy.hostels} />
      </Widget>
      <Widget title="Latest audit entries" href="/admin/audit">
        {data.audit.length === 0 ? (
          <Muted>Nothing logged yet.</Muted>
        ) : (
          <ul className="space-y-2">
            {data.audit.map((entry) => (
              <li key={entry.id} className="nb-row text-sm">
                <span>
                  <span className="font-bold">{entry.action}</span>{" "}
                  <span className="text-muted-foreground">{entry.actorName ?? "system"}</span>
                </span>
                <span className="text-xs">{formatDateTime(entry.createdAt)}</span>
              </li>
            ))}
          </ul>
        )}
      </Widget>
    </Grid>
  );
}
