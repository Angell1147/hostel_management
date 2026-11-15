"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@hostel/ui";
import { useLocale } from "@/lib/locale";
import { trpc } from "@/lib/trpc";

export function AdminGate({ children }: { children: ReactNode }) {
  const { t } = useLocale();
  const me = trpc.auth.me.useQuery(undefined, { retry: false });
  const isAdmin = me.data?.assignments.some((row) => row.role === "administrator") ?? false;

  if (me.isLoading) {
    return <main className="mx-auto max-w-5xl px-6 py-12">{t("checkingAccess")}</main>;
  }

  if (me.error || !isAdmin) {
    return (
      <main className="mx-auto max-w-3xl space-y-6 px-6 py-12">
        <Card>
          <CardHeader>
            <CardTitle>
              {me.error ? t("signInRequired") : t("administratorAccessRequired")}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <p>{t("adminOnly")}</p>
            <Link className="nb-btn nb-btn--primary" href={me.error ? "/login" : "/dashboard"}>
              {me.error ? t("goToSignIn") : t("backToDashboard")}
            </Link>
          </CardContent>
        </Card>
      </main>
    );
  }

  return <>{children}</>;
}

export function AdminHeader({ title, subtitle }: { title: string; subtitle: string }) {
  const { t } = useLocale();

  return (
    <header className="space-y-2">
      <p className="nb-tag nb-tag--yellow">{t("adminHome")}</p>
      <h1 className="text-3xl font-bold tracking-tight">{title}</h1>
      <p className="text-sm font-medium text-muted-foreground">{subtitle}</p>
      <div className="flex flex-wrap gap-3 text-sm">
        <Link className="nb-link" href="/dashboard">
          {t("dashboard")}
        </Link>
        <Link className="nb-link" href="/admin">
          {t("adminHome")}
        </Link>
        <Link className="nb-link" href="/admin/roles">
          {t("roles")}
        </Link>
        <Link className="nb-link" href="/admin/audit">
          {t("auditLog")}
        </Link>
        <Link className="nb-link" href="/admin/years">
          {t("academicYears")}
        </Link>
      </div>
    </header>
  );
}
