export type EmployeeRole = "ADMIN" | "HR" | "FINANCE" | "MARKETING" | "TECH" | "OPERATIONS" | "STAFF";
export type Permission = keyof typeof import("./aeisPermissions.js")["PERMISSIONS"];
export const EMPLOYEE_ROLES: readonly EmployeeRole[];
export const EMPLOYEE_ROLE_LABELS: Readonly<Record<EmployeeRole, string>>;
export const PERMISSIONS: Readonly<Record<Permission, readonly EmployeeRole[]>>;
export const ROLE_DASHBOARD_PATH: Readonly<Record<EmployeeRole, string>>;
export function normalizeEmployeeRole(value: unknown): EmployeeRole | null;
export function can(role: unknown, permission: Permission): boolean;
