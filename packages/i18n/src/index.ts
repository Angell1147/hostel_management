import en, { type MessageKey } from "./messages/en";
import mr from "./messages/mr";
import hi from "./messages/hi";

export const locales = ["en", "mr", "hi"] as const;
export type Locale = (typeof locales)[number];
export const defaultLocale: Locale = "en";

export const messages: Record<Locale, Record<MessageKey, string>> = { en, mr, hi };

export type { MessageKey };

export function isLocale(value: string): value is Locale {
  return (locales as readonly string[]).includes(value);
}

export function translate(
  locale: Locale,
  key: MessageKey,
  vars?: Record<string, string | number>,
): string {
  let text: string = messages[locale][key] ?? messages[defaultLocale][key] ?? key;
  if (vars) {
    for (const [name, value] of Object.entries(vars)) {
      text = text.replaceAll(`{${name}}`, String(value));
    }
  }
  return text;
}
