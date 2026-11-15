import { cookies } from "next/headers";
import {
  defaultLocale,
  isLocale,
  translate,
  type Locale,
  type MessageKey,
} from "@hostel/i18n";

import { LOCALE_COOKIE } from "./locale-cookie";

// Server components read the cookie mirror. Pages that know the account
// (e.g. the dashboard) prefer the saved `user.locale` over this.
export async function getLocale(): Promise<Locale> {
  const store = await cookies();
  const value = store.get(LOCALE_COOKIE)?.value ?? "";
  return isLocale(value) ? value : defaultLocale;
}

export async function getTranslator() {
  const locale = await getLocale();
  return {
    locale,
    t: (key: MessageKey, vars?: Record<string, string | number>) =>
      translate(locale, key, vars),
  };
}
