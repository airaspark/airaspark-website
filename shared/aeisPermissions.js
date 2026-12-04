export const EMPLOYEE_ROLES = Object.freeze(["ADMIN", "HR", "FINANCE", "MARKETING", "TECH", "OPERATIONS", "STAFF"]);
export const EMPLOYEE_ROLE_LABELS = Object.freeze({ ADMIN: "Admin", HR: "HR", FINANCE: "Finance", MARKETING: "Marketing", TECH: "Tech", OPERATIONS: "Operations", STAFF: "Normal Staff" });

export const PERMISSIONS = Object.freeze({
  employeesRead: ["ADMIN", "HR"],
  employeesWrite: ["ADMIN", "HR"],
  employeesDeactivate: ["ADMIN", "HR"],
  employeesDelete: ["ADMIN"],
  employeeRolesWrite: ["ADMIN"],
  employeeQrManage: ["ADMIN"],
  attendanceOwn: EMPLOYEE_ROLES,
  attendanceManage: ["ADMIN", "HR"],
  leaveApply: EMPLOYEE_ROLES,
  leaveManage: ["ADMIN", "HR"],
  tasksAssign: ["ADMIN", "HR"],
  tasksOwn: EMPLOYEE_ROLES,
  workReportsOwn: EMPLOYEE_ROLES,
  workReportsRead: ["ADMIN", "HR"],
  queriesSubmit: EMPLOYEE_ROLES,
  queriesManage: ["ADMIN", "HR"],
  documentsOwn: EMPLOYEE_ROLES,
  documentsManage: ["ADMIN", "HR"],
  performanceManage: ["ADMIN", "HR"],
  announcementsRead: EMPLOYEE_ROLES,
  announcementsWrite: ["ADMIN", "HR"],
  financeRead: ["ADMIN", "FINANCE"],
  financeWrite: ["ADMIN", "FINANCE"],
  financeApproveHighValue: ["ADMIN"],
  financeAuditRead: ["ADMIN", "FINANCE"],
  marketingDashboard: ["ADMIN", "MARKETING"],
  marketingProjects: ["ADMIN", "MARKETING"],
  marketingCampaigns: ["ADMIN", "MARKETING"],
  marketingReports: ["ADMIN", "MARKETING"],
  technicalDashboard: ["ADMIN", "TECH"],
  technicalProjects: ["ADMIN", "TECH"],
  technicalIssues: ["ADMIN", "TECH"],
  technicalDocuments: ["ADMIN", "TECH"],
  operationsDashboard: ["ADMIN", "OPERATIONS"],
  operationsProjects: ["ADMIN", "OPERATIONS"],
  operationsReports: ["ADMIN", "OPERATIONS"],
  auditRead: ["ADMIN", "HR"],
  securityManage: ["ADMIN"],
});

export const ROLE_DASHBOARD_PATH = Object.freeze({
  ADMIN: "/admin/dashboard",
  HR: "/hr/dashboard",
  FINANCE: "/finance/dashboard",
  MARKETING: "/marketing/dashboard",
  TECH: "/tech/dashboard",
  OPERATIONS: "/operations/dashboard",
  STAFF: "/staff/dashboard",
});

export function normalizeEmployeeRole(value) {
  const role = String(value || "").trim().toUpperCase().replace(/[ -]+/g, "_");
  if (EMPLOYEE_ROLES.includes(role)) return role;
  if (["EMPLOYEE", "NORMAL_STAFF", "NORMAL_EMPLOYEE", "STAFF_MEMBER"].includes(role)) return "STAFF";
  return null;
}

export function can(role, permission) {
  const normalized = normalizeEmployeeRole(role);
  const allowed = PERMISSIONS[permission];
  return Boolean(normalized && allowed?.includes(normalized));
}
