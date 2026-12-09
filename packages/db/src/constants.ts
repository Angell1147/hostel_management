// Fixed option lists shared by the API and the web forms. This file has no
// imports so client components can use it without pulling in the DB client.

/** Branches offered on the student profile form (stored as-is in student_profile.branch). */
export const BRANCHES = [
  "Computer Science",
  "Information Technology",
  "EXTC",
  "Electrical",
  "Electronics",
  "Production",
  "Mechanical",
  "Civil",
  "Textile",
] as const;

export type Branch = (typeof BRANCHES)[number];

export function isBranch(value: string): value is Branch {
  return (BRANCHES as readonly string[]).includes(value);
}

/**
 * Current academic year of study. Stored as student_profile.study_year
 * (1-4) so the priority-score rules (year 1 uses CET) keep working.
 */
export const STUDY_YEARS = [
  { value: 1, code: "FY" },
  { value: 2, code: "SY" },
  { value: 3, code: "TY" },
  { value: 4, code: "LY" },
] as const;

export type StudyYearCode = (typeof STUDY_YEARS)[number]["code"];

export function studyYearCode(value: number): StudyYearCode | null {
  return STUDY_YEARS.find((year) => year.value === value)?.code ?? null;
}

/** Hostels a student may list as preferences, by hostel type. */
export const PREFERENCE_HOSTEL_CODES = {
  boys: ["C", "D", "PG"],
  girls: ["A", "E"],
} as const satisfies Record<"boys" | "girls", readonly string[]>;
