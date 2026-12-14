import type { MessageKey } from "@hostel/i18n";

type Translate = (key: MessageKey, vars?: Record<string, string | number>) => string;

/**
 * Display label for a database enum value ("in_progress" -> "In progress"),
 * translated through the shared enum.* strings. Unknown values fall back to
 * a readable form instead of the raw snake_case value.
 */
export function enumLabel(t: Translate, value: string | null | undefined): string {
  if (!value) return "";
  const key = `enum.${value}` as MessageKey;
  const text = t(key);
  if (text !== key) return text;
  const words = value.replaceAll("_", " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * One display format for hostels, messes and zones: the name alone when it
 * already contains the code ("Block C"), otherwise "Name (code)".
 * Replaces the mix of "Block C (C)", "C - Block C" and "Block C".
 */
export function placeLabel(name: string | null | undefined, code: string | null | undefined): string {
  if (!name) return code ?? "";
  if (!code) return name;
  const escaped = code.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}($|[^\\p{L}\\p{N}])`, "iu").test(name)
    ? name
    : `${name} (${code})`;
}

/**
 * A student's roll number for display. FY students may not have one yet
 * (D-140), so show "No roll no. yet" instead of a blank.
 */
export function rollLabel(t: Translate, rollNumber: string | null | undefined): string {
  return rollNumber || t("shared.noRoll");
}

/** "Name (roll)", or just the name when there is no roll number yet. */
export function nameWithRoll(name: string, rollNumber: string | null | undefined): string {
  return rollNumber ? `${name} (${rollNumber})` : name;
}
