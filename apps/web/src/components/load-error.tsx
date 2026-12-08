"use client";

import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle } from "@hostel/ui";
import { useLocale } from "@/lib/locale";

type QueryError = { data?: { code?: string } | null } | null | undefined;

/** True only when the server said the session is missing or expired. */
export function isSignedOut(error: QueryError) {
  return error?.data?.code === "UNAUTHORIZED";
}

/**
 * Shown when a page's access check fails for any reason other than a missing
 * session (network drop, server error, timeout). Before this, every failure
 * told a signed-in user to "Sign in", which sent them round in circles.
 */
export function LoadError({ onRetry }: { onRetry: () => void }) {
  const { t } = useLocale();

  return (
    <main className="mx-auto max-w-3xl space-y-6 px-6 py-12">
      <Card>
        <CardHeader>
          <CardTitle>{t("shared.errorTitle")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4 text-sm">
          <p>{t("shared.errorBody")}</p>
          <div className="flex flex-wrap gap-3">
            <button type="button" className="nb-btn nb-btn--primary" onClick={onRetry}>
              {t("shared.retry")}
            </button>
            <Link className="nb-btn nb-btn--secondary" href="/dashboard">
              {t("shared.backToDashboard")}
            </Link>
          </div>
        </CardContent>
      </Card>
    </main>
  );
}
