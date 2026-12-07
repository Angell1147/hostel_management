import { eq } from "drizzle-orm";
import type { Database } from "@hostel/db";
import { settings } from "@hostel/db/schema";

export type QuotaConfig = {
  enabled: boolean;
  percentages: Record<string, number>;
};

export const QUOTA_SETTING_KEY = "allotment.quotas";

export const QUOTA_CATEGORIES = ["OPEN", "OBC", "SCST", "JK", "PWD", "ORPHAN"] as const;

export const DEFAULT_QUOTAS: QuotaConfig = {
  enabled: true,
  percentages: {
    OPEN: 50,
    OBC: 19,
    SCST: 20,
    JK: 5,
    PWD: 5,
    ORPHAN: 1,
  },
};

export async function getQuotaConfig(db: Database): Promise<QuotaConfig> {
  const [row] = await db
    .select({ value: settings.value })
    .from(settings)
    .where(eq(settings.key, QUOTA_SETTING_KEY))
    .limit(1);

  const raw = row?.value as Partial<QuotaConfig> | undefined;
  if (!raw || typeof raw !== "object") {
    return DEFAULT_QUOTAS;
  }

  return {
    enabled: typeof raw.enabled === "boolean" ? raw.enabled : DEFAULT_QUOTAS.enabled,
    percentages:
      raw.percentages && typeof raw.percentages === "object"
        ? raw.percentages
        : DEFAULT_QUOTAS.percentages,
  };
}

export function prioritySourceLabel(profile: {
  isDsy: boolean;
  studyYear: number;
}): "Diploma" | "CET" | "CGPA" {
  if (profile.isDsy) return "Diploma";
  if (profile.studyYear === 1) return "CET";
  return "CGPA";
}

export type QuotaAssignment = {
  quotaBucket: string;
  quotaPool: "Ladies" | "General" | "Combined";
};

function assignPoolBuckets<
  T extends { applicationId: string; rank: number; categoryCode: string },
>(
  entries: T[],
  freeBedsCount: number,
  pool: "Ladies" | "General",
  config: QuotaConfig,
  assigned: Set<string>,
  result: Map<string, QuotaAssignment>,
) {
  const remaining = entries.filter((e) => !assigned.has(e.applicationId));
  if (remaining.length === 0) return;

  const totalSeats = Math.min(freeBedsCount, remaining.length);

  if (!config.enabled) {
    for (let i = 0; i < remaining.length; i++) {
      const item = remaining[i]!;
      result.set(item.applicationId, {
        quotaBucket: i < totalSeats ? `${pool} · MERIT` : "WAITLIST",
        quotaPool: pool,
      });
      assigned.add(item.applicationId);
    }
    return;
  }

  // All categories except ORPHAN split across Ladies and General pools.
  const reservedEntries = Object.entries(config.percentages).filter(
    ([code, pct]) => code !== "OPEN" && code !== "ORPHAN" && Number(pct) > 0,
  );
  const reservedTotalPct = reservedEntries.reduce((acc, [, pct]) => acc + Number(pct), 0);
  const openPct = Math.max(Number(config.percentages.OPEN ?? 0), Math.max(0, 100 - reservedTotalPct));

  const openSeats = Math.max(
    openPct > 0 && totalSeats > 0 ? 1 : 0,
    Math.floor((totalSeats * openPct) / 100),
  );

  let poolUsed = 0;
  let openFilled = 0;

  for (const item of remaining) {
    if (openFilled >= openSeats || poolUsed >= totalSeats) break;
    result.set(item.applicationId, { quotaBucket: `${pool} · OPEN`, quotaPool: pool });
    assigned.add(item.applicationId);
    openFilled += 1;
    poolUsed += 1;
  }

  for (const [code, pct] of reservedEntries) {
    const seats = Math.max(1, Math.round((totalSeats * Number(pct)) / 100));
    let filled = 0;
    for (const item of remaining) {
      if (filled >= seats || poolUsed >= totalSeats) break;
      if (assigned.has(item.applicationId)) continue;
      if (item.categoryCode === code) {
        result.set(item.applicationId, { quotaBucket: `${pool} · ${code}`, quotaPool: pool });
        assigned.add(item.applicationId);
        filled += 1;
        poolUsed += 1;
      }
    }
  }

  for (const item of remaining) {
    if (assigned.has(item.applicationId)) continue;
    if (poolUsed < totalSeats) {
      result.set(item.applicationId, { quotaBucket: `${pool} · OPEN`, quotaPool: pool });
      poolUsed += 1;
    } else {
      result.set(item.applicationId, { quotaBucket: "WAITLIST", quotaPool: pool });
    }
    assigned.add(item.applicationId);
  }
}

export function assignQuotaBuckets<
  T extends {
    applicationId: string;
    rank: number;
    gender: "male" | "female";
    categoryCode: string;
  },
>(
  entries: T[],
  freeBeds: { female: number; male: number },
  config: QuotaConfig,
): Map<string, QuotaAssignment> {
  const result = new Map<string, QuotaAssignment>();
  if (entries.length === 0) return result;

  const sorted = entries.slice().sort((a, b) => a.rank - b.rank);
  const assigned = new Set<string>();
  let femaleLeft = freeBeds.female;
  let maleLeft = freeBeds.male;

  // ORPHAN is common (no Ladies/General split).
  const orphanPct = Math.max(0, Number(config.percentages.ORPHAN ?? 0));
  if (config.enabled && orphanPct > 0) {
    const totalSeats = Math.min(femaleLeft + maleLeft, sorted.length);
    const orphanSeats = Math.max(1, Math.round((totalSeats * orphanPct) / 100));
    let orphanFilled = 0;
    for (const item of sorted) {
      if (orphanFilled >= orphanSeats) break;
      if (item.categoryCode !== "ORPHAN") continue;
      if (item.gender === "female" && femaleLeft <= 0) continue;
      if (item.gender === "male" && maleLeft <= 0) continue;

      result.set(item.applicationId, { quotaBucket: "ORPHAN", quotaPool: "Combined" });
      assigned.add(item.applicationId);
      orphanFilled += 1;
      if (item.gender === "female") femaleLeft -= 1;
      else maleLeft -= 1;
    }
  }

  assignPoolBuckets(
    sorted.filter((e) => e.gender === "female"),
    femaleLeft,
    "Ladies",
    config,
    assigned,
    result,
  );
  assignPoolBuckets(
    sorted.filter((e) => e.gender === "male"),
    maleLeft,
    "General",
    config,
    assigned,
    result,
  );

  return result;
}
