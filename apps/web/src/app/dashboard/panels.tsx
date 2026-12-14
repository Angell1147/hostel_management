import Link from "next/link";
import type { ReactNode } from "react";
import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "@hostel/api";
import type { Locale, MessageKey } from "@hostel/i18n";
import { formatMoney, intlLocale } from "@/lib/format";
import { enumLabel, rollLabel } from "@/lib/labels";

type Dashboard = inferRouterOutputs<AppRouter>["dashboard"];
type Translate = (key: MessageKey, vars?: Record<string, string | number>) => string;
export type PanelProps<T> = { data: T; t: Translate; locale: Locale };

function formatDateTime(value: string | Date, locale: Locale) {
  return new Date(value).toLocaleString(intlLocale(locale), {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
}

function formatDate(value: string | Date, locale: Locale) {
  return new Date(value).toLocaleDateString(intlLocale(locale), {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
  });
}

function mealLabel(meal: string, t: Translate) {
  if (meal === "breakfast") return t("dash.mealBreakfast");
  if (meal === "lunch") return t("dash.mealLunch");
  return t("dash.mealDinner");
}

function outpassLabel(status: string, t: Translate) {
  if (status === "pending") return t("dash.outpassPending");
  if (status === "approved") return t("dash.outpassApproved");
  if (status === "out") return t("dash.outpassOut");
  if (status === "overdue") return t("dash.outpassOverdue");
  return status;
}

function feeLabel(status: string, t: Translate) {
  if (status === "unpaid") return t("dash.feeUnpaid");
  if (status === "submitted") return t("dash.feeSubmitted");
  if (status === "verified") return t("dash.feeVerified");
  if (status === "rejected") return t("dash.feeRejected");
  return status;
}

function inMinutes(minutes: number, t: Translate) {
  if (minutes < 60) return t("dash.inMinutes", { minutes });
  const hours = Math.floor(minutes / 60);
  return t("dash.inHours", { hours, minutes: minutes % 60 });
}

function Widget({
  title,
  href,
  openLabel,
  children,
  wide = false,
  paper = false,
}: {
  title: string;
  href?: string;
  openLabel: string;
  children: ReactNode;
  wide?: boolean;
  paper?: boolean;
}) {
  return (
    <section className={`nb-card flex flex-col p-0 ${paper ? "nb-card--paper" : "nb-card--white"} ${wide ? "sm:col-span-2" : ""}`}>
      <header className="flex items-center justify-between gap-3 border-b border-gray-100 px-5 py-4">
        <h2 className="text-base font-semibold text-gray-900">{title}</h2>
        {href ? (
          <Link className="text-sm font-medium text-blue-600 hover:text-blue-700 hover:underline" href={href}>
            {openLabel}
          </Link>
        ) : null}
      </header>
      <div className="space-y-3 px-5 py-4">{children}</div>
    </section>
  );
}

// Stat captions follow the count: "1 leave pending", "3 leaves pending".
// A KEY_one string is used when the count is 1 and one exists.
function countLabel(t: Translate, key: MessageKey, count: unknown) {
  if (count === 1) {
    const oneKey = `${key}_one` as MessageKey;
    const text = t(oneKey);
    if (text !== oneKey) return text;
  }
  return t(key);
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
  return <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">{children}</div>;
}

function Muted({ children }: { children: ReactNode }) {
  return <p className="text-sm text-gray-500">{children}</p>;
}

function Grid({ children }: { children: ReactNode }) {
  return <div className="grid gap-5 xl:grid-cols-2">{children}</div>;
}

function NoticesWidget({
  notices,
  t,
  locale,
}: {
  notices: Dashboard["student"]["notices"];
  t: Translate;
  locale: Locale;
}) {
  return (
    <Widget title={t("dash.noticesTitle")} href="/notices" openLabel={t("dash.openLink")}>
      <Stats>
        <Stat value={notices.unread} label={countLabel(t, "dash.unread", notices.unread)} alert={notices.unread > 0} />
      </Stats>
      {notices.latest.length === 0 ? (
        <Muted>{t("dash.noNotices")}</Muted>
      ) : (
        <ul className="space-y-2">
          {notices.latest.map((notice) => (
            <li key={notice.id} className="nb-row text-sm">
              <span className="font-bold">
                {notice.pinned ? "📌 " : ""}
                {notice.title}
              </span>
              <span className="flex items-center gap-2 text-xs text-muted-foreground">
                {!notice.readAt ? (
                  <span className="nb-tag nb-tag--red">{t("dash.new")}</span>
                ) : null}
                {formatDate(notice.createdAt, locale)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Widget>
  );
}

function CurfewWidget({
  curfew,
  t,
}: {
  curfew: Dashboard["student"]["curfew"];
  t: Translate;
}) {
  return (
    <Widget title={t("dash.curfewTitle")} openLabel={t("dash.openLink")} paper>
      <p className="text-3xl font-bold">{curfew.curfewTime}</p>
      <Muted>
        {t("dash.curfewLine", {
          day: curfew.isWeekend ? t("dash.curfewWeekend") : t("dash.curfewWeekday"),
          weekday: curfew.weekdayTime,
          weekend: curfew.weekendTime,
        })}
        {curfew.afterCurfew ? ` ${t("dash.curfewPassed")}` : ""}
      </Muted>
    </Widget>
  );
}

function ComplaintsWidget({
  complaints,
  scope,
  t,
  locale,
}: {
  complaints: Dashboard["warden"]["complaints"];
  scope: string;
  t: Translate;
  locale: Locale;
}) {
  return (
    <Widget title={t("dash.complaintsTitle")} href="/complaints" openLabel={t("dash.openLink")}>
      <Muted>{scope}</Muted>
      <Stats>
        <Stat value={complaints.open} label={countLabel(t, "dash.openLabel", complaints.open)} alert={complaints.open > 0} />
        <Stat value={complaints.inProgress} label={countLabel(t, "dash.inProgress", complaints.inProgress)} />
      </Stats>
      {complaints.latest.length > 0 ? (
        <ul className="space-y-2">
          {complaints.latest.map((complaint) => (
            <li key={complaint.id} className="nb-row items-start text-sm">
              <span>
                <span className="nb-tag mr-2">{enumLabel(t, complaint.category)}</span>
                {complaint.body}
              </span>
              <span className="shrink-0 text-xs text-muted-foreground">
                {complaint.hostelCode ?? ""} {formatDate(complaint.createdAt, locale)}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </Widget>
  );
}

function AttendanceWidget({
  attendance,
  t,
}: {
  attendance: Dashboard["warden"]["attendance"];
  t: Translate;
}) {
  return (
    <Widget title={t("dash.attendanceTitle")} href="/security" openLabel={t("dash.openLink")}>
      {attendance.length === 0 ? (
        <Muted>{t("dash.noHostel")}</Muted>
      ) : (
        <ul className="space-y-2">
          {attendance.map((row) => (
            <li key={row.hostelId} className="nb-row text-sm">
              <span className="font-bold">{row.hostelName}</span>
              {row.marked ? (
                <span className="text-xs">
                  {t("dash.attendanceLine", {
                    present: row.present,
                    absent: row.absent,
                    onOut: row.onOut,
                  })}
                </span>
              ) : (
                <span className="nb-tag nb-tag--orange">
                  {t("dash.notMarked", { residents: row.residents })}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </Widget>
  );
}

function FlaggedWidget({
  flagged,
  t,
}: {
  flagged: Dashboard["warden"]["flagged"];
  t: Translate;
}) {
  return (
    <Widget title={t("dash.flaggedTitle")} href="/security" openLabel={t("dash.openLink")}>
      <Muted>{t("dash.flaggedHint")}</Muted>
      {flagged.total === 0 ? (
        <Muted>{t("dash.nobodyFlagged")}</Muted>
      ) : (
        <ul className="space-y-2">
          {flagged.latest.map((row) => (
            <li key={row.studentId} className="nb-row text-sm">
              <span>
                <span className="font-bold">{row.studentName}</span>{" "}
                <span className="text-muted-foreground">
                  {rollLabel(t, row.rollNumber)} · {row.hostelCode}
                </span>
              </span>
              <span className="nb-tag nb-tag--red">
                {t("dash.nights", { count: row.streak })}
              </span>
            </li>
          ))}
          {flagged.total > flagged.latest.length ? (
            <li className="text-xs text-muted-foreground">
              {t("dash.moreCount", { count: flagged.total - flagged.latest.length })}
            </li>
          ) : null}
        </ul>
      )}
    </Widget>
  );
}

function OccupancyList({
  hostels,
  t,
}: {
  hostels: Dashboard["allocator"]["occupancy"];
  t: Translate;
}) {
  return (
    <ul className="space-y-2">
      {hostels.map((hostel) => (
        <li key={hostel.hostelId} className="nb-row text-sm">
          <span className="font-bold">{hostel.hostelName}</span>
          <span className="text-xs">
            {t("dash.occupancyBeds", {
              occupied: hostel.occupied,
              beds: hostel.beds,
              percent: hostel.beds
                ? Math.round((hostel.occupied / hostel.beds) * 100)
                : 0,
            })}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function StudentPanel({ data, t, locale }: PanelProps<Dashboard["student"]>) {
  if (!data.hasProfile) {
    return (
      <Grid>
        <Widget title={t("dash.getStarted")} href="/apply" openLabel={t("dash.openLink")} paper>
          <Muted>{t("dash.getStartedBody")}</Muted>
          <Link className="nb-btn nb-btn--primary" href="/apply">
            {t("dash.openApplication")}
          </Link>
        </Widget>
        <NoticesWidget notices={data.notices} t={t} locale={locale} />
      </Grid>
    );
  }

  const { mess, outpass, fee, marketplace, complaints } = data;
  return (
    <Grid>
      <Widget title={t("dash.messCard")} href="/mess" openLabel={t("dash.openLink")}>
        <p className="text-sm font-bold">
          {mess.name ?? t("dash.noMessYet")}
          {mess.name && !mess.subscribed ? t("dash.notSubscribed") : ""}
        </p>
        {mess.nextMeal ? (
          <p className="text-sm">
            {mess.nextMeal.windowOpen ? t("dash.nowServing") : t("dash.nextMeal")}:{" "}
            <span className="font-bold">{mealLabel(mess.nextMeal.meal, t)}</span>{" "}
            {mess.nextMeal.startTime}–{mess.nextMeal.endTime}
            {!mess.nextMeal.windowOpen
              ? ` (${inMinutes(mess.nextMeal.startsInMinutes, t)})`
              : ""}
          </p>
        ) : null}
        <Stats>
          <Stat value={mess.pendingLeaves} label={countLabel(t, "dash.leavesPending", mess.pendingLeaves)} />
        </Stats>
        <Link className="nb-btn nb-btn--primary" href="/mess">
          {t("dash.showMessCard")}
        </Link>
      </Widget>

      <CurfewWidget curfew={data.curfew} t={t} />

      <Widget title={t("dash.outpass")} href="/outpass" openLabel={t("dash.openLink")}>
        {outpass.active ? (
          <p className="text-sm">
            <span className="nb-tag nb-tag--yellow mr-2">
              {outpassLabel(outpass.active.status, t)}
            </span>
            {t("dash.outpassLine", {
              destination: outpass.active.destination,
              when: formatDateTime(outpass.active.expectedReturnAt, locale),
            })}
          </p>
        ) : (
          <Muted>{t("dash.noActiveOutpass")}</Muted>
        )}
        <Stats>
          <Stat value={outpass.pending} label={countLabel(t, "dash.awaitingApproval", outpass.pending)} />
        </Stats>
        {outpass.lastReturnAt ? (
          <Muted>
            {t("dash.lastReturn", { when: formatDateTime(outpass.lastReturnAt, locale) })}
          </Muted>
        ) : null}
      </Widget>

      <Widget title={t("dash.hostelFee")} href="/fees" openLabel={t("dash.openLink")}>
        {fee.status ? (
          <p className="text-sm">
            <span className="font-bold">{formatMoney(fee.amount ?? 0)}</span> ·{" "}
            {feeLabel(fee.status, t)}
          </p>
        ) : (
          <Muted>{t("dash.noFee")}</Muted>
        )}
        {/* The payment window only matters while something is still owed. */}
        {fee.status !== "verified" ? (
          <Muted>
            {/* Offer-based deadlines carry a time, so they show date and time (D-138). */}
            {fee.awaitingAcceptance && fee.closesAt
              ? t("dash.feeAfterAcceptance", { date: formatDateTime(fee.closesAt, locale) })
              : fee.windowOpen
                ? fee.closesAt
                  ? fee.byOffer
                    ? t("dash.feeDueBy", { date: formatDateTime(fee.closesAt, locale) })
                    : t("dash.paymentWindowOpenCloses", {
                        date: formatDate(fee.closesAt, locale),
                      })
                  : t("dash.paymentWindowOpen")
                : t("dash.paymentWindowClosed")}
          </Muted>
        ) : null}
      </Widget>

      <NoticesWidget notices={data.notices} t={t} locale={locale} />

      <Widget title={t("dash.complaintsTitle")} href="/complaints" openLabel={t("dash.openLink")}>
        <Muted>{t("dash.anonymousNote")}</Muted>
        <Stats>
          <Stat value={complaints.openRequests} label={countLabel(t, "dash.openMaintenance", complaints.openRequests)} />
        </Stats>
      </Widget>

      <Widget title={t("dash.marketplace")} href="/marketplace" openLabel={t("dash.openLink")}>
        <Stats>
          <Stat
            value={marketplace.unreadMessages}
            label={countLabel(t, "dash.unreadMessages", marketplace.unreadMessages)}
            alert={marketplace.unreadMessages > 0}
          />
          <Stat value={marketplace.activeListings} label={countLabel(t, "dash.myListings", marketplace.activeListings)} />
        </Stats>
        <Link className="nb-link text-sm" href="/marketplace/chats">
          {t("dash.openChats")}
        </Link>
      </Widget>
    </Grid>
  );
}

export function WardenPanel({ data, t, locale }: PanelProps<Dashboard["warden"]>) {
  return (
    <Grid>
      <CurfewWidget curfew={data.curfew} t={t} />
      <Widget title={t("dash.outpassesTitle")} href="/security" openLabel={t("dash.openLink")}>
        <Stats>
          <Stat
            value={data.outpass.pending}
            label={countLabel(t, "dash.toApprove", data.outpass.pending)}
            alert={data.outpass.pending > 0}
          />
          <Stat value={data.outpass.out} label={countLabel(t, "dash.outNow", data.outpass.out)} />
          <Stat
            value={data.outpass.overdue}
            label={countLabel(t, "dash.overdue", data.outpass.overdue)}
            alert={data.outpass.overdue > 0}
          />
        </Stats>
      </Widget>
      <AttendanceWidget attendance={data.attendance} t={t} />
      <ComplaintsWidget
        complaints={data.complaints}
        scope={t("dash.scopeNonMess")}
        t={t}
        locale={locale}
      />
      <NoticesWidget notices={data.notices} t={t} locale={locale} />
      <FlaggedWidget flagged={data.flagged} t={t} />
    </Grid>
  );
}

export function RectorPanel({ data, t, locale }: PanelProps<Dashboard["rector"]>) {
  return (
    <Grid>
      <NoticesWidget notices={data.notices} t={t} locale={locale} />
      <ComplaintsWidget
        complaints={data.complaints}
        scope={t("dash.scopeAll")}
        t={t}
        locale={locale}
      />
      <AttendanceWidget attendance={data.attendance} t={t} />
      <Widget title={t("dash.staffOnLeave")} href="/staff" openLabel={t("dash.openLink")}>
        <Stats>
          <Stat value={data.staffLeave.onLeaveToday.length} label={countLabel(t, "dash.onLeaveToday", data.staffLeave.onLeaveToday.length)} />
          <Stat
            value={data.staffLeave.pending}
            label={countLabel(t, "dash.toDecide", data.staffLeave.pending)}
            alert={data.staffLeave.pending > 0}
          />
        </Stats>
        {data.staffLeave.onLeaveToday.length > 0 ? (
          <ul className="space-y-2">
            {data.staffLeave.onLeaveToday.slice(0, 5).map((row) => (
              <li key={row.id} className="nb-row text-sm">
                <span className="font-bold">{row.name}</span>
                <span className="text-xs">
                  {formatDate(row.fromDate, locale)} – {formatDate(row.toDate, locale)}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
      </Widget>
      <FlaggedWidget flagged={data.flagged} t={t} />
    </Grid>
  );
}

export function MessManagerPanel({
  data,
  t,
  locale,
}: PanelProps<Dashboard["messManager"]>) {
  return (
    <Grid>
      <Widget
        title={t("dash.todayAt", { mess: data.mess.name })}
        href="/mess/manage"
        openLabel={t("dash.openLink")}
        paper
      >
        <Stats>
          <Stat value={data.scansToday} label={countLabel(t, "dash.mealsServed", data.scansToday)} />
          <Stat value={data.absentToday} label={countLabel(t, "dash.onLeaveToday", data.absentToday)} />
          <Stat value={data.subscribers} label={countLabel(t, "dash.subscribers", data.subscribers)} />
          <Stat
            value={data.pendingLeaves}
            label={countLabel(t, "dash.leavesToDecide", data.pendingLeaves)}
            alert={data.pendingLeaves > 0}
          />
        </Stats>
      </Widget>
      <Widget
        title={t("dash.todaysMenu")}
        href="/mess/manage"
        openLabel={t("dash.openLink")}
      >
        {data.menu.title ? (
          <Muted>{data.menu.title}</Muted>
        ) : (
          <Muted>{t("dash.noMenu")}</Muted>
        )}
        {data.menu.today.length > 0 ? (
          <ul className="space-y-2">
            {(["breakfast", "lunch", "dinner"] as const).map((meal) => {
              const items = data.menu.today.filter((item) => item.meal === meal);
              if (items.length === 0) return null;
              return (
                <li key={meal} className="nb-row items-start text-sm">
                  <span className="font-bold">{mealLabel(meal, t)}</span>
                  <span className="text-right">
                    {items.map((item) => item.name).join(", ")}
                  </span>
                </li>
              );
            })}
          </ul>
        ) : null}
        <Link className="nb-btn nb-btn--secondary nb-btn--sm" href="/mess/manage">
          {t("dash.editMenu")}
        </Link>
      </Widget>
      <ComplaintsWidget
        complaints={data.complaints}
        scope={t("dash.scopeMess")}
        t={t}
        locale={locale}
      />
    </Grid>
  );
}

export function MessStaffPanel({ data, t }: PanelProps<Dashboard["messStaff"]>) {
  if (!data.mess) {
    return <Muted>{t("dash.noMessAssigned")}</Muted>;
  }
  return (
    <Grid>
      <Widget title={data.mess.name} openLabel={t("dash.openLink")} paper>
        <p className="text-sm">
          {data.currentMeal
            ? t("dash.nowServingLine", { meal: mealLabel(data.currentMeal, t) })
            : t("dash.noMealWindow")}
        </p>
        <Stats>
          <Stat value={data.scansToday} label={countLabel(t, "dash.mealsServedToday", data.scansToday)} />
        </Stats>
        <ul className="space-y-1 text-xs">
          {data.slots.map((slot) => (
            <li key={slot.meal}>
              {mealLabel(slot.meal, t)}: {slot.startTime}–{slot.endTime}
            </li>
          ))}
        </ul>
      </Widget>
    </Grid>
  );
}

export function WatchmanPanel({
  data,
  t,
  locale,
}: PanelProps<Dashboard["watchman"]>) {
  if (data.zones.length === 0) {
    return <Muted>{t("dash.noZone")}</Muted>;
  }
  return (
    <Grid>
      <Widget
        title={t("dash.gateRegister")}
        href="/gate"
        openLabel={t("dash.openLink")}
        paper
      >
        <Muted>{t("dash.zones", { zones: data.zones.map((zone) => zone.name).join(", ") })}</Muted>
        <Stats>
          <Stat value={data.gate.outToday} label={countLabel(t, "dash.wentOut", data.gate.outToday)} />
          <Stat value={data.gate.inToday} label={countLabel(t, "dash.cameIn", data.gate.inToday)} />
          <Stat value={data.outNow.out} label={countLabel(t, "dash.stillOut", data.outNow.out)} />
          <Stat
            value={data.outNow.overdue}
            label={countLabel(t, "dash.overdue", data.outNow.overdue)}
            alert={data.outNow.overdue > 0}
          />
        </Stats>
        {data.gate.recent.length > 0 ? (
          <ul className="space-y-2">
            {data.gate.recent.map((row) => (
              <li key={row.id} className="nb-row text-sm">
                <span>
                  <span
                    className={`nb-tag mr-2 ${row.direction === "in" ? "nb-tag--green" : "nb-tag--yellow"}`}
                  >
                    {enumLabel(t, row.direction)}
                  </span>
                  {row.studentName}{" "}
                  <span className="text-muted-foreground">{row.hostelCode}</span>
                </span>
                <span className="text-xs">{formatDateTime(row.scannedAt, locale)}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </Widget>
      <Widget title={t("dash.visitors")} href="/gate" openLabel={t("dash.openLink")}>
        <Stats>
          <Stat
            value={data.visitors.insideCount}
            label={countLabel(t, "dash.insideNow", data.visitors.insideCount)}
            alert={data.visitors.insideCount > 0}
          />
          <Stat value={data.visitors.today} label={countLabel(t, "dash.today", data.visitors.today)} />
        </Stats>
        {data.visitors.inside.length > 0 ? (
          <ul className="space-y-2">
            {data.visitors.inside.map((visitor) => (
              <li key={visitor.id} className="nb-row text-sm">
                <span>
                  <span className="font-bold">{visitor.name}</span>{" "}
                  <span className="text-muted-foreground">{visitor.purpose ?? ""}</span>
                </span>
                <span className="text-xs">
                  {t("dash.since", { when: formatDateTime(visitor.inAt, locale) })}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
      </Widget>
    </Grid>
  );
}

export function AllocatorPanel({
  data,
  t,
  locale,
}: PanelProps<Dashboard["allocator"]>) {
  return (
    <Grid>
      <Widget
        title={t("dash.ranklist", { label: data.year.label })}
        href="/allocator"
        openLabel={t("dash.openLink")}
        paper
      >
        <Stats>
          <Stat value={data.toVerify} label={countLabel(t, "dash.toVerify", data.toVerify)} alert={data.toVerify > 0} />
          <Stat value={data.ranklist.verified} label={countLabel(t, "dash.verified", data.ranklist.verified)} />
          <Stat value={data.ranklist.generated} label={countLabel(t, "dash.ranked", data.ranklist.generated)} />
          <Stat value={data.ranklist.published} label={countLabel(t, "dash.published", data.ranklist.published)} />
        </Stats>
      </Widget>
      <Widget title={t("dash.offers")} href="/allocator" openLabel={t("dash.openLink")}>
        <Stats>
          <Stat value={data.offers.pending} label={countLabel(t, "dash.pending", data.offers.pending)} />
          <Stat
            value={data.offers.expiringSoon}
            label={countLabel(t, "dash.expire24", data.offers.expiringSoon)}
            alert={data.offers.expiringSoon > 0}
          />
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
                <span className="text-xs">
                  {t("dash.expires", { when: formatDateTime(offer.expiresAt, locale) })}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
      </Widget>
      <Widget
        title={t("dash.occupancy")}
        href="/structure"
        openLabel={t("dash.openLink")}
        wide
      >
        <OccupancyList hostels={data.occupancy} t={t} />
      </Widget>
    </Grid>
  );
}

export function AccountantPanel({
  data,
  t,
  locale,
}: PanelProps<Dashboard["accountant"]>) {
  return (
    <Grid>
      <Widget
        title={t("dash.verificationQueue")}
        href="/fees/manage"
        openLabel={t("dash.openLink")}
        paper
      >
        <Stats>
          <Stat
            value={data.queue.submitted}
            label={countLabel(t, "dash.paymentsToVerify", data.queue.submitted)}
            alert={data.queue.submitted > 0}
          />
          <Stat value={data.feeProofsToVerify} label={countLabel(t, "dash.feeProofsToVerify", data.feeProofsToVerify)} />
        </Stats>
        {data.queue.oldest.length > 0 ? (
          <ul className="space-y-2">
            {data.queue.oldest.map((payment) => (
              <li key={payment.id} className="nb-row text-sm">
                <span>
                  <span className="font-bold">{payment.studentName}</span>{" "}
                  <span className="text-muted-foreground">{rollLabel(t, payment.rollNumber)}</span>
                </span>
                <span className="text-xs">
                  {formatMoney(payment.amount)} ·{" "}
                  {t("dash.paidOn", { date: formatDate(payment.paidAt, locale) })}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
      </Widget>
      <Widget title={t("dash.feeWindow")} href="/fees/manage" openLabel={t("dash.openLink")}>
        {data.window ? (
          <p className="text-sm">
            <span
              className={`nb-tag mr-2 ${data.window.open ? "nb-tag--green" : "nb-tag--red"}`}
            >
              {data.window.open ? t("dash.open") : t("dash.closed")}
            </span>
            {data.window.opensAt ? `${formatDate(data.window.opensAt, locale)} – ` : ""}
            {data.window.closesAt
              ? formatDate(data.window.closesAt, locale)
              : t("dash.noEndDate")}
          </p>
        ) : (
          <Muted>{t("dash.noFeeWindow", { label: data.year.label })}</Muted>
        )}
      </Widget>
      <Widget title={t("dash.receipts")} href="/fees/manage" openLabel={t("dash.openLink")}>
        <Stats>
          <Stat value={data.receipts.thisYear} label={countLabel(t, "dash.issuedThisYear", data.receipts.thisYear)} />
        </Stats>
        {data.receipts.latest.length > 0 ? (
          <ul className="space-y-2">
            {data.receipts.latest.map((receipt) => (
              <li key={receipt.id} className="nb-row text-sm">
                <span className="font-bold">{receipt.number}</span>
                <span className="text-xs">
                  {formatMoney(receipt.amount)} · {formatDate(receipt.issuedAt, locale)}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
      </Widget>
    </Grid>
  );
}

export function AdminPanel({ data, t, locale }: PanelProps<Dashboard["admin"]>) {
  const { counts, occupancy } = data;
  return (
    <Grid>
      <Widget
        title={t("dash.collegeToday", { label: data.year.label })}
        openLabel={t("dash.openLink")}
        paper
        wide
      >
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Stat
            value={counts.applicationsToVerify}
            label={countLabel(t, "dash.applicationsToVerify", counts.applicationsToVerify)}
            alert={counts.applicationsToVerify > 0}
          />
          <Stat value={counts.pendingOffers} label={countLabel(t, "dash.pendingOffers", counts.pendingOffers)} />
          <Stat
            value={counts.feePaymentsToVerify}
            label={countLabel(t, "dash.feePaymentsToVerify", counts.feePaymentsToVerify)}
            alert={counts.feePaymentsToVerify > 0}
          />
          <Stat
            value={counts.openComplaints}
            label={countLabel(t, "dash.openComplaints", counts.openComplaints)}
            alert={counts.openComplaints > 0}
          />
          <Stat value={counts.pendingOutpasses} label={countLabel(t, "dash.outpassesToApprove", counts.pendingOutpasses)} />
          <Stat
            value={counts.overdueOutpasses}
            label={countLabel(t, "dash.overdueReturns", counts.overdueOutpasses)}
            alert={counts.overdueOutpasses > 0}
          />
          <Stat value={counts.pendingStaffLeave} label={countLabel(t, "dash.staffLeavePending", counts.pendingStaffLeave)} />
          <Stat value={counts.disabledAccounts} label={countLabel(t, "dash.disabledAccounts", counts.disabledAccounts)} />
        </div>
      </Widget>
      <Widget title={t("dash.occupancy")} href="/structure" openLabel={t("dash.openLink")}>
        <p className="text-sm font-bold">
          {t("dash.bedsFilled", { occupied: occupancy.occupied, beds: occupancy.beds })}
        </p>
        <OccupancyList hostels={occupancy.hostels} t={t} />
      </Widget>
      <Widget
        title={t("dash.latestAudit")}
        href="/admin/audit"
        openLabel={t("dash.openLink")}
      >
        {data.audit.length === 0 ? (
          <Muted>{t("dash.nothingLogged")}</Muted>
        ) : (
          <ul className="space-y-2">
            {data.audit.map((entry) => (
              <li key={entry.id} className="nb-row text-sm">
                <span>
                  <span className="font-bold">{entry.action}</span>{" "}
                  <span className="text-muted-foreground">
                    {entry.actorName ?? t("dash.system")}
                  </span>
                </span>
                <span className="text-xs">{formatDateTime(entry.createdAt, locale)}</span>
              </li>
            ))}
          </ul>
        )}
      </Widget>
    </Grid>
  );
}
