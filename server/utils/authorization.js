import { firestore } from "../firebaseAdmin.js";
import { normalizeEmployeeRole } from "../../shared/aeisPermissions.js";

const inactiveStatuses = new Set(["inactive", "disabled", "terminated", "archived", "suspended", "separated", "deleted"]);
const active = (data = {}) => data.active !== false
  && data.isActive !== false
  && !inactiveStatuses.has(String(data.status || data.accountStatus || "").trim().toLowerCase());

async function firstByUid(collectionName, uid) {
  const snapshot = await firestore.collection(collectionName).where("firebaseUid", "==", uid).limit(1).get();
  return snapshot.docs.find((item) => active(item.data())) || null;
}

/** Resolves permissions from linked server-owned records, never request data or client user claims. */
export async function resolvePrincipal(uid) {
  const admin = await firstByUid("admins", uid);
  if (admin) return { uid, role: "ADMIN", source: "admins", recordId: admin.id, data: admin.data() };

  const employee = await firstByUid("employees", uid);
  if (employee) {
    const data = employee.data();
    const storedRole = normalizeEmployeeRole(data.role);
    const role = storedRole === "ADMIN" ? "STAFF" : storedRole || (Array.isArray(data.permissions) && data.permissions.includes("employee.write") ? "HR" : "STAFF");
    return { uid, role, source: "employees", recordId: employee.id, data };
  }

  const staff = await firstByUid("staff", uid);
  if (staff) {
    const data = staff.data();
    const storedRole = normalizeEmployeeRole(data.role);
    const role = storedRole === "ADMIN" ? "STAFF" : storedRole || "STAFF";
    return { uid, role, source: "staff", recordId: staff.id, data };
  }

  const customer = await firstByUid("customers", uid);
  if (customer) return { uid, role: "CUSTOMER", source: "customers", recordId: customer.id, data: customer.data() };
  return { uid, role: "PENDING", source: null, recordId: null, data: null };
}

export function requireRoles(...allowedRoles) {
  return async (req, res, next) => {
    try {
      if (!req.firebaseUser?.uid) return res.status(401).json({ success: false, message: "Authentication required." });
      const principal = await resolvePrincipal(req.firebaseUser.uid);
      if (!allowedRoles.includes(principal.role)) return res.status(403).json({ success: false, message: "Your account is not authorized for this operation." });
      req.principal = principal;
      return next();
    } catch (error) {
      console.error("Role authorization failed:", error);
      return res.status(500).json({ success: false, message: "Authorization could not be verified." });
    }
  };
}
