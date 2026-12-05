import { AsyncLocalStorage } from "node:async_hooks";

// Bulk flows (resident import) create accounts with a temporary password and
// mark them verified. Better Auth would otherwise fire a verification code to
// every imported address, including placeholder ones, and the mail provider
// bounces each one. This scoped switch silences mail for the import only,
// without leaking the flag into concurrent requests.
const suppression = new AsyncLocalStorage<boolean>();

export function isEmailSuppressed(): boolean {
  return suppression.getStore() === true;
}

export function withoutEmails<T>(fn: () => Promise<T>): Promise<T> {
  return suppression.run(true, fn);
}
