// One dashboard tab per role (D-130), in this order. Each tab's widgets live in
// panels.tsx; `tools` are the pages that have no widget of their own (D-129).

export const DASHBOARD_TAB_COOKIE = "hostel_dashboard_tab";

export type TabId =
  | "student"
  | "warden"
  | "rector"
  | "mess_manager"
  | "mess_staff"
  | "watchman"
  | "allocator"
  | "accountant"
  | "administrator";

type Tool = { href: string; label: string };

export const TABS: Array<{
  id: TabId;
  label: string;
  // Large button shown first on the tab (D-132).
  scanner?: Tool;
  tools: Tool[];
}> = [
  {
    id: "student",
    label: "Student",
    tools: [
      { href: "/apply", label: "My application" },
      { href: "/offers", label: "My offers" },
      { href: "/documents", label: "Document vault" },
      { href: "/feedback", label: "Food & service feedback" },
    ],
  },
  {
    id: "warden",
    label: "Warden",
    tools: [
      { href: "/security", label: "Security desk" },
      { href: "/notices/manage", label: "Notice manager" },
      { href: "/staff", label: "Staff leave" },
    ],
  },
  {
    id: "rector",
    label: "Rector",
    tools: [
      { href: "/security", label: "Security desk" },
      { href: "/notices/manage", label: "Notice manager" },
      { href: "/structure", label: "Structure manager" },
      { href: "/fees/manage", label: "Fee manager" },
      { href: "/allocator/reallotment", label: "Re-allotment" },
      { href: "/feedback", label: "Feedback" },
    ],
  },
  {
    id: "mess_manager",
    label: "Mess manager",
    scanner: { href: "/mess/scan", label: "Open mess scanner" },
    tools: [
      { href: "/mess/manage", label: "Mess manager" },
      { href: "/notices/manage", label: "Notice manager" },
      { href: "/feedback", label: "Feedback" },
      { href: "/staff", label: "Staff leave" },
    ],
  },
  {
    id: "mess_staff",
    label: "Mess staff",
    scanner: { href: "/mess/scan", label: "Open mess scanner" },
    tools: [{ href: "/staff", label: "Staff leave" }],
  },
  {
    id: "watchman",
    label: "Watchman",
    scanner: { href: "/gate", label: "Open gate scanner" },
    tools: [{ href: "/staff", label: "Staff leave" }],
  },
  {
    id: "allocator",
    label: "Allocator",
    tools: [
      { href: "/allocator", label: "Allocator console" },
      { href: "/allocator/import", label: "Resident import" },
      { href: "/allocator/reallotment", label: "Re-allotment" },
      { href: "/staff", label: "Staff leave" },
    ],
  },
  {
    id: "accountant",
    label: "Accountant",
    tools: [
      { href: "/fees/manage", label: "Fee manager" },
      { href: "/staff", label: "Staff leave" },
    ],
  },
  {
    id: "administrator",
    label: "Admin",
    tools: [
      { href: "/admin", label: "Admin tools" },
      { href: "/admin/roles", label: "Roles & accounts" },
      { href: "/admin/years", label: "Academic years" },
      { href: "/allocator", label: "Allocator console" },
      { href: "/structure", label: "Structure manager" },
      { href: "/fees/manage", label: "Fee manager" },
      { href: "/mess/manage", label: "Mess manager" },
      { href: "/mess/scan", label: "Mess scanner" },
      { href: "/security", label: "Security desk" },
      { href: "/gate", label: "Gate desk" },
      { href: "/notices/manage", label: "Notice manager" },
      { href: "/complaints", label: "Complaints" },
      { href: "/feedback", label: "Feedback" },
      { href: "/marketplace/admin", label: "Marketplace takedown" },
      { href: "/staff", label: "Staff leave" },
    ],
  },
];

export function tabsFor(roles: readonly string[], hasStudentProfile: boolean): TabId[] {
  const held = new Set(roles);
  const tabs = TABS.map((tab) => tab.id).filter((id) =>
    id === "student" ? held.has("student") || hasStudentProfile : held.has(id),
  );
  // A fresh account with no role yet is a student who hasn't applied.
  return tabs.length > 0 ? tabs : ["student"];
}
