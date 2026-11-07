export function hasStaffRole(roles: readonly string[]): boolean {
  return roles.some((role) => role !== "student");
}

export function hasStudentRole(roles: readonly string[]): boolean {
  return roles.includes("student");
}
