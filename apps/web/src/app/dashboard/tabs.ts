// One dashboard tab per role (D-130), in this order. Each tab's widgets live in
// panels.tsx; `tools` are the pages that have no widget of their own (D-129).
// Labels are i18n keys; the dashboard translates them for the active locale.

import type { MessageKey } from "@hostel/i18n";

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

type Tool = { href: string; label: MessageKey };

export const TABS: Array<{
  id: TabId;
  label: MessageKey;
  // Large button shown first on the tab (D-132).
  scanner?: Tool;
  tools: Tool[];
}> = [
  {
    id: "student",
    label: "tabStudent",
    tools: [
      { href: "/apply", label: "toolMyApplication" },
      { href: "/offers", label: "toolMyOffers" },
      { href: "/documents", label: "toolDocumentVault" },
      { href: "/feedback", label: "toolFoodFeedback" },
    ],
  },
  {
    id: "warden",
    label: "tabWarden",
    tools: [
      { href: "/security", label: "toolSecurityDesk" },
      { href: "/notices/manage", label: "toolNoticeManager" },
      { href: "/staff", label: "toolStaffLeave" },
    ],
  },
  {
    id: "rector",
    label: "tabRector",
    tools: [
      { href: "/security", label: "toolSecurityDesk" },
      { href: "/notices/manage", label: "toolNoticeManager" },
      { href: "/structure", label: "toolStructureManager" },
      { href: "/fees/manage", label: "toolFeeManager" },
      { href: "/allocator/reallotment", label: "toolReallotment" },
      { href: "/feedback", label: "toolFeedback" },
    ],
  },
  {
    id: "mess_manager",
    label: "tabMessManager",
    scanner: { href: "/mess/scan", label: "toolOpenMessScanner" },
    tools: [
      { href: "/mess/manage", label: "toolMessManager" },
      { href: "/notices/manage", label: "toolNoticeManager" },
      { href: "/feedback", label: "toolFeedback" },
      { href: "/staff", label: "toolStaffLeave" },
    ],
  },
  {
    id: "mess_staff",
    label: "tabMessStaff",
    scanner: { href: "/mess/scan", label: "toolOpenMessScanner" },
    tools: [{ href: "/staff", label: "toolStaffLeave" }],
  },
  {
    id: "watchman",
    label: "tabWatchman",
    scanner: { href: "/gate", label: "toolOpenGateScanner" },
    tools: [{ href: "/staff", label: "toolStaffLeave" }],
  },
  {
    id: "allocator",
    label: "tabAllocator",
    tools: [
      { href: "/allocator", label: "toolAllocatorConsole" },
      { href: "/allocator/import", label: "toolResidentImport" },
      { href: "/allocator/reallotment", label: "toolReallotment" },
      { href: "/staff", label: "toolStaffLeave" },
    ],
  },
  {
    id: "accountant",
    label: "tabAccountant",
    tools: [
      { href: "/fees/manage", label: "toolFeeManager" },
      { href: "/staff", label: "toolStaffLeave" },
    ],
  },
  {
    id: "administrator",
    label: "tabAdmin",
    tools: [
      { href: "/admin", label: "toolAdminTools" },
      { href: "/admin/roles", label: "toolRolesAccounts" },
      { href: "/admin/years", label: "toolAcademicYears" },
      { href: "/allocator", label: "toolAllocatorConsole" },
      { href: "/structure", label: "toolStructureManager" },
      { href: "/fees/manage", label: "toolFeeManager" },
      { href: "/mess/manage", label: "toolMessManager" },
      { href: "/mess/scan", label: "toolMessScanner" },
      { href: "/security", label: "toolSecurityDesk" },
      { href: "/gate", label: "toolGateDesk" },
      { href: "/notices/manage", label: "toolNoticeManager" },
      { href: "/complaints", label: "toolComplaints" },
      { href: "/feedback", label: "toolFeedback" },
      { href: "/marketplace/admin", label: "toolMarketplaceTakedown" },
      { href: "/staff", label: "toolStaffLeave" },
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
