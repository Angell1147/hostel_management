import type { Locale } from "@hostel/i18n";

const INTL_LOCALE: Record<Locale, string> = {
  en: "en-IN",
  mr: "mr-IN",
  hi: "hi-IN",
};

export function intlLocale(locale: Locale): string {
  return INTL_LOCALE[locale];
}

export function formatMoney(value: string | number | null | undefined) {
  if (value === null || value === undefined || value === "") return "-";
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(Number(value));
}

// The hostel runs on India time. Pinning the zone keeps server-rendered pages
// (Vercel runs in UTC) and the browser in agreement, and h23 gives one clock
// format everywhere ("18:30", not "06:30 pm" on some pages and "18:30" on others).
export const APP_TIME_ZONE = "Asia/Kolkata";

export function formatDate(
  value: string | Date | null | undefined,
  locale: Locale,
  options: Intl.DateTimeFormatOptions = {
    day: "2-digit",
    month: "short",
    year: "numeric",
  },
) {
  if (!value) return "-";
  return new Date(value).toLocaleDateString(intlLocale(locale), {
    timeZone: APP_TIME_ZONE,
    ...options,
  });
}

export function formatDateTime(
  value: string | Date | null | undefined,
  locale: Locale,
  withYear = false,
) {
  if (!value) return "-";
  return new Date(value).toLocaleString(intlLocale(locale), {
    timeZone: APP_TIME_ZONE,
    day: "2-digit",
    month: "short",
    ...(withYear ? { year: "numeric" } : {}),
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
}

export function formatTime(value: string | Date | null | undefined, locale: Locale) {
  if (!value) return "-";
  return new Date(value).toLocaleTimeString(intlLocale(locale), {
    timeZone: APP_TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
}

/** "2026-12" -> "Dec 2026" (billing and subscription months). */
export function formatMonth(value: string | null | undefined, locale: Locale) {
  if (!value) return "-";
  const match = /^(\d{4})-(\d{2})/.exec(value);
  if (!match) return value;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, 15));
  return date.toLocaleDateString(intlLocale(locale), {
    timeZone: APP_TIME_ZONE,
    month: "short",
    year: "numeric",
  });
}
