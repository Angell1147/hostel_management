"use client";

import Link from "next/link";
import { useEffect } from "react";
import { Button, Card, CardContent, CardHeader, CardTitle } from "@hostel/ui";
import { useLocale } from "@/lib/locale";

export default function AppError({
  error,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const { t } = useLocale();
  // A full reload asks the server again (e.g. after a brief database failure
  // on /dashboard). reset() alone re-renders the same failed server result,
  // and router.refresh() + reset() left the page on "Loading page..." here.
  function retry() {
    window.location.reload();
  }

  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="mx-auto max-w-3xl px-6 py-12">
      <Card>
        <CardHeader>
          <CardTitle>{t("shared.errorTitle")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4 text-sm">
          <p>{t("shared.errorBody")}</p>
          <div className="flex flex-wrap gap-3">
            <Button onClick={retry}>{t("shared.retry")}</Button>
            <Link className="nb-btn nb-btn--secondary" href="/dashboard">
              {t("shared.backToDashboard")}
            </Link>
          </div>
        </CardContent>
      </Card>
    </main>
  );
}
