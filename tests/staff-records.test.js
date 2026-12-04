import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { filterStaffRecords, normalizeStaffRecords } from "../shared/staffRecords.js";

test("legacy and current staff schemas normalize without dropping profile identity", () => {
  const records = normalizeStaffRecords([
    { id: "old-1", sourceType: "staff", data: { staffId: "STF-001", name: "Legacy One", email: "one@example.com", role: "Staff", status: "Active", createdAt: "2020-01-01" } },
    { id: "new-1", sourceType: "employees", data: { employeeId: "AS-EMP-0002", fullName: "New Two", officialEmail: "two@example.com", departmentName: "Finance", jobTitle: "Analyst", role: "employee", status: "active" } },
    { id: "legacy-3", sourceType: "staff", data: { staffID: "STF-003", firstName: "Third", lastName: "Person", emailAddress: "three@example.com", role: "staff_member", active: true } },
  ]);
  assert.equal(records.length, 3);
  const legacyEmployee = records.find(record => record.staffId === "STF-001");
  assert.equal(legacyEmployee.name, "Legacy One");
  assert.equal(legacyEmployee.employeeId, "STF-001", "legacy staff IDs surface as the employee ID without changing the source document");
  const newEmployee = records.find(record => record.employeeId === "AS-EMP-0002");
  assert.equal(newEmployee.staffId, "AS-EMP-0002");
  assert.equal(newEmployee.name, "New Two");
  assert.equal(newEmployee.department, "Finance");
  assert.equal(newEmployee.jobRole, "Analyst", "legacy jobTitle remains available as a displayed job role");
  assert.equal(newEmployee.role, "STAFF");
  assert.equal(records.find(record => record.staffId === "STF-003").name, "Third Person");
});

test("canonical jobRole wins while legacy designation remains intact", () => {
  const [employee] = normalizeStaffRecords([{ id: "role-1", sourceType: "employees", data: { employeeId: "STF-2026-001", fullName: "Example Person", jobRole: "Software Developer", designation: "Legacy developer title", role: "STAFF", department: "Technology / IT" } }]);
  assert.equal(employee.jobRole, "Software Developer");
  assert.equal(employee.designation, "Legacy developer title");
  assert.equal(employee.role, "STAFF");
});

test("linked staff and employee mirrors show once while retaining the staff action target", () => {
  const records = normalizeStaffRecords([
    { id: "staff-doc", sourceType: "staff", data: { staffId: "STF-10", employeeId: "AS-EMP-10", firebaseUid: "same-uid", name: "", email: "person@example.com", active: true } },
    { id: "employee-doc", sourceType: "employees", data: { employeeId: "AS-EMP-10", firebaseUid: "same-uid", fullName: "Person Name", officialEmail: "person@example.com", department: "Engineering", role: "HR", status: "active" } },
  ]);
  assert.equal(records.length, 1);
  assert.equal(records[0].id, "staff-doc");
  assert.equal(records[0].sourceType, "staff");
  assert.equal(records[0].name, "Person Name");
  assert.equal(records[0].role, "HR");
});

test("status, role, and department filters include inactive records under All statuses", () => {
  const records = normalizeStaffRecords([
    { id: "active-finance", data: { staffId: "F-1", name: "Finance Active", department: "Finance", role: "finance", active: true } },
    { id: "inactive-finance", data: { staffId: "F-2", name: "Finance Inactive", department: "Finance", role: "FINANCE", status: "Inactive" } },
    { id: "hr", data: { staffId: "H-1", name: "HR", department: "Human Resources", role: "hr", active: true } },
  ]);
  assert.equal(filterStaffRecords(records).length, 3);
  assert.equal(filterStaffRecords(records, { status: "inactive" }).length, 1);
  assert.equal(filterStaffRecords(records, { role: "FINANCE" }).length, 2);
  assert.equal(filterStaffRecords(records, { role: "FINANCE", department: "Finance" }).length, 2);
});

test("Staff Management surfaces retrieval errors and the backend reads both profile collections without orderBy", async () => {
  const [page, api, rules] = await Promise.all([
    readFile(new URL("../src/pages/admin/Staff.tsx", import.meta.url), "utf8"),
    readFile(new URL("../server/api/employees.js", import.meta.url), "utf8"),
    readFile(new URL("../firestore.rules", import.meta.url), "utf8"),
  ]);
  assert.match(page, /Employee records could not be loaded/);
  assert.match(page, /filterStaffRecords\(staff/);
  assert.match(api, /firestore\.collection\("staff"\)\.get\(\)/);
  assert.match(api, /firestore\.collection\("employees"\)\.get\(\)/);
  assert.match(api, /normalizeStaffRecords\(records\)/);
  assert.match(api, /\["ADMIN", "HR"\]\.includes\(principal\.role\)/);
  assert.match(rules, /match \/staff\/\{staffId\}/);
  assert.match(rules, /match \/employees\/\{employeeId\}[\s\S]*allow read, write: if false/);
});
