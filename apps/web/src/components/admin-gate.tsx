"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@hostel/ui";
import { trpc } from "@/lib/trpc";

export function AdminGate({ children }: { children: ReactNode }) {
  const me = trpc.auth.me.useQuery(undefined, { retry: false });
  const isAdmin = me.data?.assignments.some((row) => row.role === "administrator") ?? false;

  if (me.isLoading) {
    return <main className="mx-auto max-w-5xl px-6 py-12">Checking access...</main>;
  }

  if (me.error || !isAdmin) {
    return (
      <main className="mx-auto max-w-3xl space-y-6 px-6 py-12">
        <Card>
          <CardHeader>
            <CardTitle>{me.error ? "Sign in required" : "Administrator access required"}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <p>Only the Administrator can open the admin tools.</p>
            <Link className="nb-btn nb-btn--primary" href={me.error ? "/login" : "/dashboard"}>
              {me.error ? "Go to sign in" : "Back to dashboard"}
            </Link>
          </CardContent>
        </Card>
      </main>
    );
  }

  return <>{children}</>;
}

export function AdminHeader({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <header className="space-y-2">
      <p className="nb-tag nb-tag--yellow">M7 - Admin</p>
      <h1 className="text-3xl font-bold tracking-tight">{title}</h1>
      <p className="text-sm font-medium text-muted-foreground">{subtitle}</p>
      <div className="flex flex-wrap gap-3 text-sm">
        <Link className="nb-link" href="/dashboard">
          Dashboard
        </Link>
        <Link className="nb-link" href="/admin">
          Admin home
        </Link>
        <Link className="nb-link" href="/admin/roles">
          Roles
        </Link>
        <Link className="nb-link" href="/admin/audit">
          Audit log
        </Link>
        <Link className="nb-link" href="/admin/years">
          Academic years
        </Link>
      </div>
    </header>
  );
}
