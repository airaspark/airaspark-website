import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createStaffWithValidation, normalizeJoiningDate, STAFF_ACCESS_ROLES, STAFF_DEPARTMENTS, validateStaffInput } from "../shared/staffValidation.js";

const valid = {
  name: "chum\u200Bmi",
  email: "sfdg@dfgh.com",
  phone: "9876543567",
  department: "finance",
  employeeRole: "STAFF",
  joiningDate: "12/04/2026",
  referenceName: "minchu",
  status: "Active",
};

test("valid form data is normalized and assigned the default STAFF role", () => {
  const { errors, values } = validateStaffInput(valid);
  assert.deepEqual(errors, {});
  assert.equal(values.name, "chummi");
  assert.equal(values.email, "sfdg@dfgh.com");
  assert.equal(values.department, "Finance");
  assert.equal(values.employeeRole, "STAFF");
  assert.equal(values.joiningDate, "2026-04-12");
  assert.equal(values.employeeRole, "STAFF");
  assert.equal(STAFF_DEPARTMENTS.length, 10);
  assert.deepEqual(STAFF_ACCESS_ROLES.map(role => role.value), ["HR", "FINANCE", "MARKETING", "TECH", "OPERATIONS", "STAFF"]);
});

test("employee role is allowlisted separately from department", () => {
  assert.ok(validateStaffInput({ ...valid, employeeRole: "CEO" }).errors.employeeRole);
  assert.equal(validateStaffInput({ ...valid, department: "Finance" }).values.employeeRole, "STAFF");
  assert.equal(validateStaffInput({ ...valid, employeeRole: "FINANCE", department: "Marketing" }).values.employeeRole, "FINANCE");
});

test("date parser accepts browser ISO values and localized day/month/year values, rejecting impossible dates", () => {
  assert.equal(normalizeJoiningDate("2026-04-12"), "2026-04-12");
  assert.equal(normalizeJoiningDate("12/04/2026"), "2026-04-12");
  assert.equal(normalizeJoiningDate("31/02/2026"), "");
});

test("missing fields and invalid email/date produce field-specific validation errors", () => {
  const missing = validateStaffInput({ ...valid, name: "", department: "", joiningDate: "" });
  assert.ok(missing.errors.name);
  assert.ok(missing.errors.department);
  assert.ok(missing.errors.joiningDate);
  assert.equal(missing.errors.phone, undefined, "phone remains optional");
  assert.equal(missing.errors.referenceName, undefined, "reference name remains optional");

  const invalid = validateStaffInput({ ...valid, email: "not-an-email", joiningDate: "31/02/2026" });
  assert.ok(invalid.errors.email);
  assert.ok(invalid.errors.joiningDate);
});

test("invalid submissions never call the employee creation service", async () => {
  let called = false;
  await assert.rejects(createStaffWithValidation({ ...valid, email: "bad" }, async () => { called = true; }), error => {
    assert.ok(error.fieldErrors.email);
    return true;
  });
  assert.equal(called, false);
});

test("valid submission calls the existing create service once with the Firestore-ready profile", async () => {
  let saved;
  const result = await createStaffWithValidation(valid, async values => {
    saved = values;
    return { id: "staff-doc", employeeId: "STF-2026-001" };
  });
  assert.equal(result.employeeId, "STF-2026-001");
  assert.equal(saved.name, "chummi");
  assert.equal(saved.department, "Finance");
  assert.equal(saved.joiningDate, "2026-04-12");
  assert.equal(saved.employeeRole, "STAFF");
});

test("Firebase creation failures propagate without losing form validation or retry semantics", async () => {
  const firebaseError = new Error("Firebase unavailable");
  let attempts = 0;
  await assert.rejects(createStaffWithValidation(valid, async () => { attempts += 1; throw firebaseError; }), error => error === firebaseError);
  assert.equal(attempts, 1);
});

test("Create Staff uses a synchronous submission lock and always clears loading in finally", async () => {
  const modal = await readFile(new URL("../src/components/admin/staff/AddStaffModal.tsx", import.meta.url), "utf8");
  assert.match(modal, /submissionLocked\.current\) return/);
  assert.match(modal, /finally\s*\{[\s\S]*submissionLocked\.current = false;[\s\S]*setLoading\(false\)/);
  assert.match(modal, /setForm\(\{ \.\.\.emptyForm \}\)/);
  assert.match(modal, /catch \(error\)[\s\S]*cause\.fieldErrors/);
  assert.doesNotMatch(modal, /managerEmployeeId|photoUrl|Reporting Manager ID|Photo URL/);
});

test("server persists validated department/date and keeps permanent identity plus STAFF role in Firestore transaction", async () => {
  const api = await readFile(new URL("../server/api/employees.js", import.meta.url), "utf8");
  assert.match(api, /const \{ errors, values \} = validateStaffInput\(req\.body\)/);
  assert.match(api, /employeeId, staffId, firebaseUid: authUser\.uid, name, email: normalizedEmail, phone,[\s\S]*department, joiningDate, referenceName,[\s\S]*role: req\.principal\.role === "ADMIN" \? employeeRole : "STAFF"/);
  assert.match(api, /transaction\.create\(staffDoc, record\)/);
  assert.match(api, /employeeRole, joiningDate, referenceName, active/);
});

test("Staff profile edits cannot assign access roles; role changes use the Admin-only endpoint", async () => {
  const api = await readFile(new URL("../server/api/employees.js", import.meta.url), "utf8");
  const edit = api.slice(api.indexOf('router.patch("/staff/:staffDocId"'), api.indexOf('router.post("/staff/:staffDocId/role"'));
  assert.match(edit, /const allowed = \["name", "email", "phone", "active", "department"\]/);
  assert.doesNotMatch(edit, /role:\s*changes\.role|changes\.role/);
  const roleRoute = api.slice(api.indexOf('router.post("/staff/:staffDocId/role"'));
  assert.match(roleRoute, /requireAdminQr/);
  assert.match(roleRoute, /employeeRoles\.has\(role\)/);
  assert.match(api, /const employeeRoles = new Set\(\["STAFF", "HR", "FINANCE", "MARKETING", "TECH", "OPERATIONS"\]\)/);
});

test("only Admin can choose a non-default role in Create Staff and the server forces HR-created staff to Normal Staff", async () => {
  const [modal, page, api] = await Promise.all([
    readFile(new URL("../src/components/admin/staff/AddStaffModal.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/pages/admin/Staff.tsx", import.meta.url), "utf8"),
    readFile(new URL("../server/api/employees.js", import.meta.url), "utf8"),
  ]);
  assert.match(modal, /STAFF_ACCESS_ROLES\.filter\(employeeRole => canAssignRoles \|\| employeeRole\.value === "STAFF"\)/);
  assert.match(page, /canAssignRoles=\{isAdmin\}/);
  assert.match(api, /role: req\.principal\.role === "ADMIN" \? employeeRole : "STAFF"/);
  assert.match(api, /router\.post\("\/staff\/:staffDocId\/role", requireAdminQr/);
});
