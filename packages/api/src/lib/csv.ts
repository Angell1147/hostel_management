// CSV helpers for the role-scoped exports (M7.5, D-97).

export type CsvFile = { filename: string; csv: string };

function cell(value: unknown) {
  if (value === null || value === undefined) return "";
  let text = String(value);
  // Guard against spreadsheet formula injection from user-entered text.
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toCsv(headers: string[], rows: unknown[][]): string {
  const lines = [headers, ...rows].map((row) => row.map(cell).join(","));
  // BOM so Excel opens Devanagari and currency characters correctly.
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

export function csvFile(
  prefix: string,
  headers: string[],
  rows: unknown[][],
  stamp: string,
): CsvFile {
  return { filename: `${prefix}-${stamp}.csv`, csv: toCsv(headers, rows) };
}

export function timestamp(value: Date | string | null | undefined): string {
  if (!value) return "";
  return new Date(value).toISOString();
}
