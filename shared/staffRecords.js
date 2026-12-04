const inactiveStatuses = new Set(["inactive", "disabled", "terminated", "archived", "suspended", "separated", "deleted"]);
const canonicalDepartments = new Map([
  "Administration|Human Resources|Finance|Technology / IT|Engineering|Marketing|Sales|Operations|Research & Development|Customer Support"
    .split("|").map(department => [department.toLowerCase(), department]),
]);

function firstText(...values) {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return "";
}

function normalizeRole(value) {
  const role = String(value || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (["admin", "administrator", "super_admin", "superadmin"].includes(role)) return "ADMIN";
  if (["hr", "human_resources", "human_resource", "hr_manager"].includes(role)) return "HR";
  if (["finance", "financial", "accounting", "finance_manager"].includes(role)) return "FINANCE";
  if (["marketing", "marketing_manager"].includes(role)) return "MARKETING";
  if (["tech", "technology", "technical", "it", "technology_it"].includes(role)) return "TECH";
  if (["operations", "operations_manager"].includes(role)) return "OPERATIONS";
  // Legacy job labels still receive the least-privileged employee role.
  return "STAFF";
}

function normalizeActive(data) {
  if (typeof data.active === "boolean") return data.active;
  if (typeof data.isActive === "boolean") return data.isActive;
  const status = String(data.status || data.accountStatus || "").trim().toLowerCase();
  if (inactiveStatuses.has(status)) return false;
  if (["active", "enabled", "current", "employed", ""].includes(status)) return true;
  return true;
}

function isoDate(value) {
  if (!value) return "";
  if (typeof value?.toDate === "function") return value.toDate().toISOString();
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? "" : value.toISOString();
  if (typeof value === "number") return Number.isFinite(value) ? new Date(value).toISOString() : "";
  return typeof value === "string" ? value : "";
}

export function normalizeStaffRecord(id, data = {}, sourceType = "staff") {
  const source = sourceType === "employees" ? "employees" : "staff";
  const legacyStaffId = firstText(data.staffId, data.staffID, data.staffNumber);
  const employeeId = firstText(data.employeeId, data.employeeID, data.employeeNumber, legacyStaffId, source === "employees" ? id : "");
  const staffId = firstText(employeeId, legacyStaffId, id);
  const firstName = firstText(data.firstName, data.givenName);
  const lastName = firstText(data.lastName, data.familyName, data.surname);
  const active = normalizeActive(data);
  const rawStatus = firstText(data.status, data.accountStatus).toLowerCase();

  return {
    id: String(id),
    employeeId: employeeId || undefined,
    staffId,
    firebaseUid: firstText(data.firebaseUid, data.uid) || null,
    name: firstText(data.name, data.fullName, data.displayName, [firstName, lastName].filter(Boolean).join(" ")),
    email: firstText(data.email, data.officialEmail, data.workEmail, data.emailAddress),
    phone: firstText(data.phone, data.phoneNumber, data.mobile, data.mobileNumber),
    role: normalizeRole(data.role ?? data.userRole ?? data.accountType),
    active,
    status: rawStatus || (active ? "active" : "inactive"),
    createdAt: isoDate(data.createdAt ?? data.createdOn ?? data.dateCreated),
    department: (() => {
      const department = firstText(data.department, data.departmentName, data.team);
      return canonicalDepartments.get(department.toLowerCase()) || department;
    })(),
    jobRole: firstText(data.jobRole, data.designation, data.jobTitle, data.position, data.title),
    designation: firstText(data.designation, data.jobTitle, data.position, data.title),
    photo: firstText(data.photo, data.photoUrl, data.photoURL, data.profilePhoto),
    referenceName: firstText(data.referenceName, data.reference, data.referrerName),
    sourceType: source,
  };
}

function identityKeys(record) {
  return [
    record.firebaseUid && `uid:${record.firebaseUid.toLowerCase()}`,
    record.employeeId && `employee:${record.employeeId.toLowerCase()}`,
    record.staffId && `staff:${record.staffId.toLowerCase()}`,
    record.email && `email:${record.email.toLowerCase()}`,
  ].filter(Boolean);
}

/** Deduplicate legacy/current mirrors in the response only; this never writes or migrates Firestore data. */
export function normalizeStaffRecords(records) {
  const normalized = records.map(input => normalizeStaffRecord(input.id, input.data, input.sourceType));
  const parents = normalized.map((_, index) => index);
  const find = index => parents[index] === index ? index : (parents[index] = find(parents[index]));
  const union = (left, right) => { const a = find(left); const b = find(right); if (a !== b) parents[b] = a; };
  const ownerByKey = new Map();
  normalized.forEach((record, index) => {
    for (const key of identityKeys(record)) {
      if (ownerByKey.has(key)) union(index, ownerByKey.get(key));
      else ownerByKey.set(key, index);
    }
  });
  const groups = new Map();
  normalized.forEach((record, index) => {
    const root = find(index);
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root).push(record);
  });
  const merged = [...groups.values()].map(group => {
    group.sort((a, b) => Number(b.sourceType === "staff") - Number(a.sourceType === "staff"));
    const preferred = group[0];
    const combined = { ...preferred };
    for (const field of ["employeeId", "firebaseUid", "name", "email", "phone", "department", "jobRole", "designation", "photo", "referenceName", "createdAt"]) {
      if (!combined[field]) combined[field] = group.find(record => record[field])?.[field] || "";
    }
    const privilegedRole = group.find(record => record.sourceType === "employees" && record.role !== "STAFF");
    if (privilegedRole) combined.role = privilegedRole.role;
    if (group.some(record => record.active === false)) {
      combined.active = false;
      combined.status = group.find(record => record.active === false)?.status || "inactive";
    }
    return combined;
  });
  return merged.sort((a, b) => {
    const dateDifference = Date.parse(b.createdAt || "") - Date.parse(a.createdAt || "");
    if (Number.isFinite(dateDifference) && dateDifference !== 0) return dateDifference;
    return a.staffId.localeCompare(b.staffId);
  });
}

export function filterStaffRecords(records, { search = "", role = "all", department = "all", status = "all" } = {}) {
  const needle = String(search).trim().toLowerCase();
  return records.filter(record => {
    const searchable = `${record.staffId || ""} ${record.name || ""} ${record.email || ""} ${record.department || ""} ${record.jobRole || record.designation || ""}`.toLowerCase();
    return (!needle || searchable.includes(needle))
      && (role === "all" || record.role === role)
      && (department === "all" || record.department === department)
      && (status === "all" || (status === "active") === record.active);
  });
}
