import { normalizeEmployeeRole } from "../../shared/aeisPermissions.js";

export const AUTHENTICATOR_ROLES = Object.freeze([
  "ADMIN",
  "HR",
  "FINANCE",
  "MARKETING",
  "TECH",
  "OPERATIONS",
  "STAFF",
  "CUSTOMER",
]);

const inactiveStatuses = new Set([
  "pending",
  "inactive",
  "disabled",
  "terminated",
  "archived",
  "suspended",
  "separated",
  "deleted",
]);

export function isLinkedActiveAuthenticatorProfile(profile, uid) {
  if (!profile || !uid || profile.firebaseUid !== uid || profile.isLinked === false) return false;
  if (profile.active === false || profile.isActive === false || profile.accountActive === false || profile.mustChangePassword === true) return false;
  const status = String(profile.status || profile.accountStatus || "active").trim().toLowerCase();
  return !inactiveStatuses.has(status);
}

export function resolveAuthenticatorProfileRole(profile, collectionName) {
  if (collectionName === "admins") return "ADMIN";
  if (collectionName === "customers") return "CUSTOMER";
  const employeeRole = normalizeEmployeeRole(profile?.role);
  return employeeRole === "ADMIN"
    ? "STAFF"
    : employeeRole || (Array.isArray(profile?.permissions) && profile.permissions.includes("employee.write") ? "HR" : "STAFF");
}

export function isAuthenticatorRole(role) {
  return AUTHENTICATOR_ROLES.includes(role);
}

export function isEligibleAuthenticatorPrincipal(principal, uid) {
  return Boolean(
    principal?.data
      && ["admins", "employees", "staff", "customers"].includes(principal.source)
      && isAuthenticatorRole(principal.role)
      && isLinkedActiveAuthenticatorProfile(principal.data, uid)
      && resolveAuthenticatorProfileRole(principal.data, principal.source) === principal.role,
  );
}

export function isAuthenticatorCredentialBoundToProfile(credential, profile, collectionName) {
  if (!credential || !profile || !isLinkedActiveAuthenticatorProfile(profile, credential.uid)) return false;
  const role = resolveAuthenticatorProfileRole(profile, collectionName);
  const entityId = String(profile.employeeId || profile.staffId || profile.adminId || profile.customerId || "");
  return isAuthenticatorRole(role)
    && credential.profileCollection === collectionName
    && role === credential.role
    && entityId !== ""
    && entityId === credential.entityId;
}
