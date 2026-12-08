import { and, eq, inArray, isNull, lte, or } from "drizzle-orm";
import type { Database } from "@hostel/db";
import {
  allocations,
  notices,
  notifications,
  roleAssignments,
  studentProfiles,
  subscriptions,
  user,
} from "@hostel/db/schema";
import { istMonthOf } from "./mess";

// In-app notifications (D-125 … D-128). Delivery never blocks or fails the
// action that triggered it: errors are logged and swallowed.

type Role = (typeof roleAssignments.$inferSelect)["role"];

export type NotificationPayload = {
  category:
    | "allotment"
    | "outpass"
    | "mess"
    | "fees"
    | "documents"
    | "notice"
    | "complaint"
    | "marketplace"
    | "approval"
    | "attendance";
  title: string;
  body?: string | null;
  link?: string | null;
};

const BATCH = 500;

export async function notify(
  db: Database,
  userIds: Array<string | null | undefined>,
  payload: NotificationPayload,
) {
  const recipients = [...new Set(userIds.filter((id): id is string => Boolean(id)))];
  if (recipients.length === 0) return 0;

  try {
    for (let index = 0; index < recipients.length; index += BATCH) {
      await db.insert(notifications).values(
        recipients.slice(index, index + BATCH).map((userId) => ({
          userId,
          category: payload.category,
          title: payload.title,
          body: payload.body ?? null,
          link: payload.link ?? null,
        })),
      );
    }
    return recipients.length;
  } catch (error) {
    console.error("[notify] delivery failed", payload.category, error);
    return 0;
  }
}

// Users holding any of the roles, optionally limited to one hostel or mess.
export async function usersWithRoles(
  db: Database,
  roles: Role[],
  scope: { hostelId?: string | null; messId?: string | null } = {},
) {
  const conditions = [inArray(roleAssignments.role, roles), isNull(user.disabledAt)];
  if (scope.hostelId) conditions.push(eq(roleAssignments.hostelId, scope.hostelId));
  if (scope.messId) conditions.push(eq(roleAssignments.messId, scope.messId));

  const rows = await db
    .select({ userId: roleAssignments.userId })
    .from(roleAssignments)
    .innerJoin(user, eq(roleAssignments.userId, user.id))
    .where(and(...conditions));
  return rows.map((row) => row.userId);
}

export async function userIdsForStudents(db: Database, studentIds: string[]) {
  if (studentIds.length === 0) return [];
  const rows = await db
    .select({ userId: studentProfiles.userId })
    .from(studentProfiles)
    .where(inArray(studentProfiles.id, studentIds));
  return rows.map((row) => row.userId);
}

// Readers of a notice, mirroring the notice board's audience rules (D-72).
async function noticeAudience(db: Database, notice: typeof notices.$inferSelect) {
  if (notice.scope === "college") {
    const rows = await db.select({ id: user.id }).from(user).where(isNull(user.disabledAt));
    return rows.map((row) => row.id);
  }

  if (notice.scope === "hostel" && notice.hostelId) {
    const residents = await db
      .select({ userId: studentProfiles.userId })
      .from(allocations)
      .innerJoin(studentProfiles, eq(allocations.studentId, studentProfiles.id))
      .where(and(eq(allocations.hostelId, notice.hostelId), isNull(allocations.endDate)));
    const staff = await usersWithRoles(db, ["warden", "rector"], { hostelId: notice.hostelId });
    return [...residents.map((row) => row.userId), ...staff];
  }

  if (notice.scope === "mess" && notice.messId) {
    const subscribers = await db
      .select({ userId: subscriptions.userId })
      .from(subscriptions)
      .where(and(eq(subscriptions.messId, notice.messId), eq(subscriptions.month, istMonthOf())));
    const staff = await usersWithRoles(db, ["mess_manager", "mess_staff"], {
      messId: notice.messId,
    });
    return [...subscribers.map((row) => row.userId), ...staff];
  }

  return [];
}

/** Deep link to one notice card on /notices (the card carries this id). */
export function noticeLink(noticeId: string) {
  return `/notices#notice-${noticeId}`;
}

export async function notifyNotice(
  db: Database,
  notice: typeof notices.$inferSelect,
  kind: "new" | "edited",
) {
  const audience = (await noticeAudience(db, notice)).filter((id) => id !== notice.authorId);
  await notify(db, audience, {
    category: "notice",
    title: kind === "new" ? `New notice: ${notice.title}` : `Notice updated: ${notice.title}`,
    body: notice.body.slice(0, 160),
    link: noticeLink(notice.id),
  });
  await db.update(notices).set({ notifiedAt: new Date() }).where(eq(notices.id, notice.id));
}

// Scheduled notices are announced the first time someone loads the bell after
// they go live (no background job, D-128).
export async function deliverDueNotices(db: Database) {
  const due = await db
    .select()
    .from(notices)
    .where(
      and(
        isNull(notices.notifiedAt),
        isNull(notices.archivedAt),
        or(isNull(notices.publishAt), lte(notices.publishAt, new Date())),
      ),
    )
    .limit(20);

  for (const notice of due) {
    // Claim it first so concurrent bell loads don't announce it twice.
    const claimed = await db
      .update(notices)
      .set({ notifiedAt: new Date() })
      .where(and(eq(notices.id, notice.id), isNull(notices.notifiedAt)))
      .returning({ id: notices.id });
    if (claimed.length > 0) await notifyNotice(db, notice, "new");
  }
}
