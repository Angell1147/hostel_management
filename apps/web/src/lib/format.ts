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
  return new Date(value).toLocaleDateString(intlLocale(locale), options);
}

export function formatDateTime(
  value: string | Date | null | undefined,
  locale: Locale,
  withYear = false,
) {
  if (!value) return "-";
  return new Date(value).toLocaleString(intlLocale(locale), {
    day: "2-digit",
    month: "short",
    ...(withYear ? { year: "numeric" } : {}),
    hour: "2-digit",
    minute: "2-digit",
  });
}
