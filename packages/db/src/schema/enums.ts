import { pgEnum } from "drizzle-orm/pg-core";

export const roleEnum = pgEnum("role", [
  "student",
  "allocator",
  "warden",
  "rector",
  "mess_manager",
  "mess_staff",
  "accountant",
  "watchman",
  "administrator",
]);

export const genderEnum = pgEnum("gender", ["male", "female"]);
export const hostelTypeEnum = pgEnum("hostel_type", ["girls", "boys"]);

export const residentStatusEnum = pgEnum("resident_status", [
  "applicant",
  "waitlisted",
  "resident",
  "vacated",
  "mess_only",
]);

export const documentTypeEnum = pgEnum("document_type", [
  "admission_letter",
  "id_proof",
  "medical",
  "photo",
  "marksheet",
  "fee_proof",
  "other",
]);

export const applicationStatusEnum = pgEnum("application_status", [
  "applied",
  "verified",
  "ranklisted",
  "offered",
  "allotted",
  "rejected",
  "withdrawn",
]);

export const offerStatusEnum = pgEnum("offer_status", [
  "pending",
  "accepted",
  "expired",
  "declined",
]);

export const mealEnum = pgEnum("meal", ["breakfast", "lunch", "dinner"]);

export const scanStatusEnum = pgEnum("scan_status", [
  "ok",
  "duplicate",
  "out_of_window",
  "no_subscription",
  "manual",
]);

export const leaveStatusEnum = pgEnum("leave_status", [
  "pending",
  "approved",
  "rejected",
  "auto",
]);

export const billStatusEnum = pgEnum("bill_status", ["draft", "issued", "paid"]);

export const feeStatusEnum = pgEnum("fee_status", [
  "unpaid",
  "submitted",
  "verified",
  "rejected",
]);

export const noticeScopeEnum = pgEnum("notice_scope", ["college", "hostel", "mess"]);

export const noticeCategoryEnum = pgEnum("notice_category", [
  "general",
  "urgent",
  "mess",
  "fees",
  "curfew",
]);

export const complaintCategoryEnum = pgEnum("complaint_category", [
  "mess",
  "hygiene",
  "discipline",
  "maintenance",
  "other",
]);

export const complaintStatusEnum = pgEnum("complaint_status", [
  "open",
  "in_progress",
  "resolved",
  "closed",
  "spam",
]);

export const listingCategoryEnum = pgEnum("listing_category", [
  "furniture",
  "electronics",
  "books",
  "other",
]);

export const listingStatusEnum = pgEnum("listing_status", [
  "available",
  "reserved",
  "sold",
  "removed",
]);

export const attendanceStatusEnum = pgEnum("attendance_status", [
  "present",
  "absent",
  "on_out",
]);

export const outpassStatusEnum = pgEnum("outpass_status", [
  "pending",
  "approved",
  "rejected",
  "out",
  "returned",
  "overdue",
  "cancelled",
]);

export const staffLeaveStatusEnum = pgEnum("staff_leave_status", [
  "pending",
  "approved",
  "rejected",
]);

export const gateDirectionEnum = pgEnum("gate_direction", ["out", "in"]);

export const feedbackTargetEnum = pgEnum("feedback_target", ["mess", "hostel_service"]);
