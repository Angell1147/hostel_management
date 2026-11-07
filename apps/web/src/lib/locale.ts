"use client";

import { useCallback, useEffect, useState } from "react";
import { defaultLocale, isLocale, translate, type Locale, type MessageKey } from "@hostel/i18n";

import { LOCALE_COOKIE } from "./locale-cookie";

// The chosen language lives on the account (D-122); this cookie mirrors it so
// pages render in the right language before the account loads.
export { LOCALE_COOKIE };

export function readLocaleCookie(): Locale {
  if (typeof document === "undefined") return defaultLocale;
  const match = document.cookie.match(new RegExp(`(?:^|; )${LOCALE_COOKIE}=([^;]*)`));
  const value = match ? decodeURIComponent(match[1]!) : "";
  return isLocale(value) ? value : defaultLocale;
}

export function writeLocaleCookie(locale: Locale) {
  document.cookie = `${LOCALE_COOKIE}=${locale}; path=/; max-age=${60 * 60 * 24 * 365}; samesite=lax`;
  window.dispatchEvent(new CustomEvent(LOCALE_COOKIE, { detail: locale }));
}

export function useLocale() {
  const [locale, setLocale] = useState<Locale>(defaultLocale);

  useEffect(() => {
    setLocale(readLocaleCookie());
    const onChange = (event: Event) => setLocale((event as CustomEvent<Locale>).detail);
    window.addEventListener(LOCALE_COOKIE, onChange);
    return () => window.removeEventListener(LOCALE_COOKIE, onChange);
  }, []);

  const t = useCallback(
    (key: MessageKey, vars?: Record<string, string | number>) => translate(locale, key, vars),
    [locale],
  );

  return { locale, t };
}

export const LOCALE_LABELS: Record<Locale, string> = {
  en: "English",
  mr: "मराठी",
  hi: "हिन्दी",
};
