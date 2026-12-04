export const STAFF_DEPARTMENTS = Object.freeze([
  "Administration",
  "Human Resources",
  "Finance",
  "Technology / IT",
  "Engineering",
  "Marketing",
  "Sales",
  "Operations",
  "Research & Development",
  "Customer Support",
]);

export const STAFF_ACCESS_ROLES = Object.freeze([
  { value: "HR", label: "HR" },
  { value: "FINANCE", label: "Finance" },
  { value: "MARKETING", label: "Marketing" },
  { value: "TECH", label: "Tech" },
  { value: "OPERATIONS", label: "Operations" },
  { value: "STAFF", label: "Normal Staff" },
]);

const departmentByKey = new Map(STAFF_DEPARTMENTS.map((department) => [department.toLowerCase(), department]));
const accessRoleValues = new Set(STAFF_ACCESS_ROLES.map(({ value }) => value));

export function normalizeJoiningDate(value) {
  const input = String(value || "").trim();
  let year;
  let month;
  let day;
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(input);
  const local = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(input);
  if (iso) [, year, month, day] = iso;
  else if (local) [, day, month, year] = local;
  else return "";

  const yearNumber = Number(year);
  const monthNumber = Number(month);
  const dayNumber = Number(day);
  const parsed = new Date(Date.UTC(yearNumber, monthNumber - 1, dayNumber));
  if (parsed.getUTCFullYear() !== yearNumber || parsed.getUTCMonth() !== monthNumber - 1 || parsed.getUTCDate() !== dayNumber) return "";
  return `${String(yearNumber).padStart(4, "0")}-${String(monthNumber).padStart(2, "0")}-${String(dayNumber).padStart(2, "0")}`;
}

export function validateStaffInput(input = {}) {
  const errors = {};
  const name = String(input.name || "").replace(/[\u200B-\u200D\uFEFF]/g, "").trim();
  const email = String(input.email || "").trim().toLowerCase();
  const phone = String(input.phone || "").trim();
  const requestedDepartment = String(input.department || "").trim();
  const department = departmentByKey.get(requestedDepartment.toLowerCase()) || "";
  const employeeRole = String(input.employeeRole || "STAFF").trim().toUpperCase();
  const joiningDate = normalizeJoiningDate(input.joiningDate);
  const referenceName = String(input.referenceName || "").trim();
  const status = String(input.status || (input.active === false ? "Inactive" : "Active"));

  if (name.length < 2 || name.length > 120) errors.name = "Enter a name between 2 and 120 characters.";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.email = "Enter a valid official email address.";
  if (phone.length > 40) errors.phone = "Phone number must be 40 characters or fewer.";
  if (!department) errors.department = "Choose a department from the list.";
  if (!accessRoleValues.has(employeeRole)) errors.employeeRole = "Choose an employee role from the list.";
  if (!joiningDate) errors.joiningDate = "Enter a valid joining date.";
  if (referenceName.length > 120) errors.referenceName = "Reference name must be 120 characters or fewer.";
  if (!["Active", "Inactive"].includes(status)) errors.status = "Choose Active or Inactive.";

  return {
    errors,
    values: { name, email, phone, department, employeeRole, joiningDate, referenceName, active: status === "Active" },
  };
}

export async function createStaffWithValidation(input, createRecord) {
  const { errors, values } = validateStaffInput(input);
  if (Object.keys(errors).length) {
    const firstError = Object.values(errors)[0];
    const error = new Error(firstError);
    error.fieldErrors = errors;
    throw error;
  }
  return createRecord(values);
}
