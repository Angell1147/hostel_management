"use client";

import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle } from "@hostel/ui";
import { AdminGate, AdminHeader } from "@/components/admin-gate";

const TOOLS = [
  {
    href: "/admin/roles",
    title: "Roles & accounts",
    detail: "Assign or revoke staff roles with their hostel, mess or zone. Disable or re-enable accounts.",
  },
  {
    href: "/admin/audit",
    title: "Audit log",
    detail: "Every staff action, filterable by person, action, record and date.",
  },
  {
    href: "/admin/years",
    title: "Academic years",
    detail: "Create the next academic year and switch the active year. Residents keep their beds.",
  },
  {
    href: "/fees/manage",
    title: "Registration & fee window",
    detail: "Set the yearly registration and fee window for the active year (Fee manager).",
  },
  {
    href: "/notices/manage",
    title: "Curfew",
    detail: "Change curfew times and optionally publish a notice (Notice manager).",
  },
];

export default function AdminHomePage() {
  return (
    <AdminGate>
      <main className="mx-auto max-w-5xl space-y-6 px-6 py-12">
        <AdminHeader
          title="Admin tools"
          subtitle="Roles, accounts, audit trail and academic years. Administrator only."
        />
        <section className="grid gap-4 sm:grid-cols-2">
          {TOOLS.map((tool) => (
            <Card key={tool.href}>
              <CardHeader>
                <CardTitle>{tool.title}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 text-sm">
                <p className="text-muted-foreground">{tool.detail}</p>
                <Link className="nb-btn nb-btn--primary nb-btn--sm" href={tool.href}>
                  Open
                </Link>
              </CardContent>
            </Card>
          ))}
        </section>
      </main>
    </AdminGate>
  );
}
