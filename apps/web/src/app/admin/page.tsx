"use client";

import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle } from "@hostel/ui";
import { AdminGate, AdminHeader } from "@/components/admin-gate";
import { useLocale } from "@/lib/locale";

export default function AdminHomePage() {
  const { t } = useLocale();
  const tools: Array<{ href: string; title: string; detail: string; action?: string }> = [
    {
      href: "/admin/roles",
      title: t("admin.rolesTitle"),
      detail: t("admin.rolesDetail"),
    },
    {
      href: "/admin/audit",
      title: t("admin.auditTitle"),
      detail: t("admin.auditDetail"),
    },
    {
      href: "/admin/years",
      title: t("admin.yearsTitle"),
      detail: t("admin.yearsDetail"),
    },
    {
      href: "/fees/manage",
      title: t("admin.registrationTitle"),
      detail: t("admin.registrationDetail"),
    },
    {
      href: "/notices/manage",
      title: t("admin.curfewTitle"),
      detail: t("admin.curfewDetail"),
    },
    {
      href: "/api/exports?type=general&dataset=occupancy",
      title: t("admin.occupancyTitle"),
      detail: t("admin.occupancyDetail"),
      action: t("admin.download"),
    },
    {
      href: "/api/exports?type=general&dataset=attendance",
      title: t("admin.attendanceTitle"),
      detail: t("admin.attendanceDetail"),
      action: t("admin.download"),
    },
    {
      href: "/api/exports?type=general&dataset=movements",
      title: t("admin.movementsTitle"),
      detail: t("admin.movementsDetail"),
      action: t("admin.download"),
    },
  ];

  return (
    <AdminGate>
      <main className="mx-auto max-w-5xl space-y-6 px-6 py-12">
        <AdminHeader title={t("admin.title")} subtitle={t("admin.subtitle")} />
        <section className="grid gap-4 sm:grid-cols-2">
          {tools.map((tool) => (
            <Card key={tool.href}>
              <CardHeader>
                <CardTitle>{tool.title}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 text-sm">
                <p className="text-muted-foreground">{tool.detail}</p>
                {/* CSV downloads use a plain <a> so production prefetch doesn't build them on every visit. */}
                {tool.href.startsWith("/api/") ? (
                  <a className="nb-btn nb-btn--primary nb-btn--sm" href={tool.href} download>
                    {tool.action ?? t("admin.open")}
                  </a>
                ) : (
                  <Link className="nb-btn nb-btn--primary nb-btn--sm" href={tool.href}>
                    {tool.action ?? t("admin.open")}
                  </Link>
                )}
              </CardContent>
            </Card>
          ))}
        </section>
      </main>
    </AdminGate>
  );
}
