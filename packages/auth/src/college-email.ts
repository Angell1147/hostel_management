const COLLEGE_EMAIL_PATTERN = /^[a-z]+_[bmpd]\d{2}@[a-z]{2,16}\.vjti\.ac\.in$/i;

export const COLLEGE_EMAIL_ERROR =
  "Use your official VJTI college email to create an account.";

export function normalizeCollegeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isCollegeEmail(email: string): boolean {
  return COLLEGE_EMAIL_PATTERN.test(normalizeCollegeEmail(email));
}
