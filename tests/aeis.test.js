import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { randomBytes, scryptSync } from "node:crypto";
import { consumeRecoveryCode, employeeHasPermission, isActiveCardRecord, isActiveSessionRecord, isActiveStaffRecord, isUnexpiredEmployeeLoginCredential, isValidCardReference, isValidEmployeeLoginCredential } from "../server/utils/aeisSecurity.js";
import { emptyTotpDigits, enterTotpDigit, isFirebaseTotpChallenge, pasteTotpCode, totpBackspaceFocus } from "../src/utils/totpCode.js";
import { formatEmployeeLoginQr, parseEmployeeLoginQr } from "../src/utils/employeeLoginQr.ts";
import { can, normalizeEmployeeRole, PERMISSIONS } from "../shared/aeisPermissions.js";

test("employee roles have centralized least-privilege permissions", () => {
  assert.equal(Object.keys(PERMISSIONS).length, 38);
  assert.equal(normalizeEmployeeRole("Normal Staff"), "STAFF");
  assert.equal(normalizeEmployeeRole("marketing"), "MARKETING");
  assert.equal(normalizeEmployeeRole("tech"), "TECH");
  assert.equal(normalizeEmployeeRole("operations"), "OPERATIONS");
  assert.equal(normalizeEmployeeRole("employee"), "STAFF");
  assert.equal(can("ADMIN", "employeeQrManage"), true);
  assert.equal(can("ADMIN", "workReportsRead"), true);
  assert.equal(can("HR", "employeeQrManage"), false);
  assert.equal(can("HR", "workReportsOwn"), true);
  assert.equal(can("HR", "workReportsRead"), false);
  assert.equal(can("FINANCE", "financeWrite"), true);
  assert.equal(can("FINANCE", "financeApproveHighValue"), false);
  assert.equal(can("FINANCE", "financeAuditRead"), true);
  assert.equal(can("STAFF", "employeesRead"), false);
  assert.equal(can("MARKETING", "marketingProjects"), true);
  assert.equal(can("MARKETING", "financeRead"), false);
  assert.equal(can("TECH", "technicalIssues"), true);
  assert.equal(can("OPERATIONS", "operationsReports"), true);
  assert.equal(can("HR", "employeeRolesWrite"), false);
  assert.equal(can("FINANCE", "employeesWrite"), false);
  assert.equal(can("TECH", "financeRead"), false);
  assert.equal(can("OPERATIONS", "employeeQrManage"), false);
});

test("each employee role has its intended dashboard and management boundary", async () => {
  const expected = {
    ADMIN: ["employeesDelete", "employeeRolesWrite", "employeeQrManage", "financeApproveHighValue"],
    HR: ["employeesWrite", "employeesDeactivate", "attendanceManage", "leaveManage", "queriesManage"],
    FINANCE: ["financeRead", "financeWrite", "financeAuditRead"],
    MARKETING: ["marketingDashboard", "marketingProjects", "marketingCampaigns", "marketingReports"],
    TECH: ["technicalDashboard", "technicalProjects", "technicalIssues", "technicalDocuments"],
    OPERATIONS: ["operationsDashboard", "operationsProjects", "operationsReports"],
    STAFF: ["attendanceOwn", "tasksOwn", "workReportsOwn", "leaveApply"],
  };
  for (const [role, allowed] of Object.entries(expected)) for (const permission of allowed) assert.equal(can(role, permission), true, `${role} should have ${permission}`);
  for (const role of ["HR", "FINANCE", "MARKETING", "TECH", "OPERATIONS", "STAFF"]) {
    assert.equal(can(role, "employeeQrManage"), false, `${role} cannot manage QR credentials`);
    assert.equal(can(role, "employeeRolesWrite"), false, `${role} cannot assign roles`);
  }
  for (const role of ["HR", "MARKETING", "TECH", "OPERATIONS", "STAFF"]) assert.equal(can(role, "financeRead"), false, `${role} cannot read finance records`);
  assert.equal(can("FINANCE", "employeesWrite"), false);
  assert.equal(can("FINANCE", "leaveManage"), false);
  assert.equal(can("HR", "financeRead"), false);

  const [routes, dashboardApi] = await Promise.all([
    readFile(new URL("../src/routes/index.tsx", import.meta.url), "utf8"),
    readFile(new URL("../server/api/roleDashboard.js", import.meta.url), "utf8"),
  ]);
  assert.match(routes, /\["marketing", "tech", "operations"\] as const/);
  assert.match(dashboardApi, /\["MARKETING", "TECH", "OPERATIONS"\]/);
  assert.match(dashboardApi, /requested !== principal\.role && principal\.role !== "ADMIN"/);
});

test("HR portal exposes the complete management navigation and protects the finance boundary", async () => {
  const [routes, modules, dashboard, rules] = await Promise.all([
    readFile(new URL("../src/routes/index.tsx", import.meta.url), "utf8"),
    readFile(new URL("../server/api/employeeModules.js", import.meta.url), "utf8"),
    readFile(new URL("../server/api/roleDashboard.js", import.meta.url), "utf8"),
    readFile(new URL("../firestore.rules", import.meta.url), "utf8"),
  ]);
  for (const item of ["Dashboard", "Staff Management", "Attendance Management", "Leave Management", "Employee Documents", "Staff Tasks", "Daily Work Reports", "Staff Queries", "Customer Queries", "Performance Management", "Announcements", "Employee Activity", "My Work", "Profile", "Settings", "Authenticator", "Change Password"]) {
    assert.ok(routes.includes(`label: "${item}"`), `HR navigation includes ${item}`);
  }
  const nav = routes.slice(routes.indexOf("const hrNav"), routes.indexOf("const financeNav"));
  assert.doesNotMatch(nav, /Payments|Invoices|Receipts|Payroll|QR Management|Finance/);
  for (const path of ["attendance", "leave", "documents", "tasks", "reports", "staff-queries", "customer-queries", "performance", "announcements", "activity"]) assert.ok(routes.includes(`path="${path}"`));
  assert.match(modules, /can\(role, "auditRead"\) && permittedHrActivity\(action\)/);
  assert.match(modules, /Only Admin can review employee reports/);
  assert.match(modules, /findEmployeeByPermanentId/);
  assert.match(modules, /storageIdentifier = delegatedProfile \? targetEmployeeId : req\.firebaseUser\.uid/);
  assert.match(dashboard, /presentToday/);
  assert.match(dashboard, /approvedLeave/);
  assert.match(dashboard, /recentActivity/);
  assert.match(rules, /financial and security events stay hidden[\s\S]*allow read: if isAdmin\(\)/);
});

test("employee and finance role boundaries are enforced against active linked profiles", async () => {
  assert.equal(can("ADMIN", "employeesDelete"), true);
  assert.equal(can("HR", "employeesDelete"), false);
  assert.equal(can("HR", "employeeQrManage"), false);
  assert.equal(can("STAFF", "financeRead"), false);
  const [rules, api, policy] = await Promise.all([
    readFile(new URL("../firestore.rules", import.meta.url), "utf8"),
    readFile(new URL("../server/api/employees.js", import.meta.url), "utf8"),
    readFile(new URL("../server/utils/authorization.js", import.meta.url), "utf8"),
  ]);
  assert.match(rules, /function hasActiveProfile\(\)/);
  assert.match(rules, /data\.accountActive != false/);
  assert.match(api, /router\.delete\("\/staff\/:staffDocId", requireAdminQr/);
  assert.match(api, /accountActive: false/);
  assert.match(policy, /resolvePrincipal\(uid\)/);
});

const cardReference = "550e8400-e29b-41d4-a716-446655440000";

test("employee passwordless QR credentials are format checked and expire server-side", () => {
  const credential = randomBytes(32).toString("base64url");
  assert.equal(isValidEmployeeLoginCredential(credential), true);
  assert.equal(isValidEmployeeLoginCredential(`${credential}x`), false);
  assert.equal(isUnexpiredEmployeeLoginCredential({ tokenHash: "sha256", expiresAt: new Date(2_000) }, 1_000), true);
  assert.equal(isUnexpiredEmployeeLoginCredential({ tokenHash: null, expiresAt: new Date(2_000) }, 1_000), false);
  assert.equal(isUnexpiredEmployeeLoginCredential({ tokenHash: "sha256", expiresAt: new Date(1_000) }, 1_000), false);
});

test("Staff QR PNG payload is accepted by the mobile scanner parser", () => {
  const credential = randomBytes(32).toString("base64url");
  const payload = formatEmployeeLoginQr(credential);
  assert.equal(parseEmployeeLoginQr(payload), credential);
  assert.equal(parseEmployeeLoginQr("AS-EMP-LOGIN:short"), null);
});

test("the existing Add Staff save path creates once and opens automatic QR issuance", async () => {
  const [addStaff, qrModal, staffPage, table] = await Promise.all([
    readFile(new URL("../src/components/admin/staff/AddStaffModal.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/components/admin/staff/StaffLoginQrModal.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/pages/admin/Staff.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/components/admin/staff/StaffTable.tsx", import.meta.url), "utf8"),
  ]);
  assert.match(addStaff, /await createStaff\(/);
  assert.match(addStaff, /setCreatedStaff\(staffTarget\)/);
  assert.match(addStaff, /autoGenerate=\{createdStaff\.active && canManageQr\}/);
  assert.match(qrModal, /issueStaffLoginCredential\(staff\.id, expiresAt\)/);
  assert.match(qrModal, /Download QR as PNG/);
  assert.match(qrModal, /Retry QR PNG/);
  assert.match(staffPage, /onLoginQr=\{/);
  assert.match(table, /onClick=\{\(\) => onLoginQr\(member\)\}/);
});

test("Staff login QR eligibility follows the existing active Staff record", () => {
  assert.equal(isActiveStaffRecord({ active: true }), true);
  assert.equal(isActiveStaffRecord({ active: false }), false);
  assert.equal(isActiveStaffRecord({ active: true, status: "terminated" }), false);
});

test("physical employee QR references must be UUID v4 values", () => {
  assert.equal(isValidCardReference(cardReference), true);
  assert.equal(isValidCardReference("employee-123"), false);
  assert.equal(isValidCardReference("550e8400-e29b-11d4-a716-446655440000"), false);
  assert.equal(isValidCardReference(""), false);
});

test("card verification rejects invalid, reissued, inactive, and expired references", () => {
  const active = { cardReference, status: "active" };
  assert.equal(isActiveCardRecord(active, cardReference), true);
  assert.equal(isActiveCardRecord(active, "550e8400-e29b-41d4-a716-446655440001"), false);
  assert.equal(isActiveCardRecord({ ...active, status: "terminated" }, cardReference), false);
  assert.equal(isActiveCardRecord({ ...active, cardExpiresAt: new Date(1_000) }, cardReference, 2_000), false);
  assert.equal(isActiveCardRecord({ ...active, cardExpiresAt: "not-a-date" }, cardReference, 2_000), false);
});

test("employee APIs require an active session belonging to the authenticated user", () => {
  const active = { uid: "uid-a", status: "active" };
  assert.equal(isActiveSessionRecord(active, "uid-a"), true);
  assert.equal(isActiveSessionRecord(active, "uid-b"), false);
  assert.equal(isActiveSessionRecord({ ...active, status: "revoked" }, "uid-a"), false);
  assert.equal(isActiveSessionRecord(null, "uid-a"), false);
});

test("only active employees with the explicit write permission can manage employee records", () => {
  assert.equal(employeeHasPermission({ status: "active", permissions: ["employee.read", "employee.write"] }, "employee.write"), true);
  assert.equal(employeeHasPermission({ status: "active", permissions: ["employee.read"] }, "employee.write"), false);
  assert.equal(employeeHasPermission({ status: "terminated", permissions: ["employee.write"] }, "employee.write"), false);
  assert.equal(employeeHasPermission({ status: "active", permissions: ["employee.write"] }, "employee.delete"), false);
});

test("recovery codes are salted-hash checked and become unusable after consumption", () => {
  const code = "0123456789ABCDEF0123";
  const salt = randomBytes(16).toString("hex");
  const stored = [{ salt, hash: scryptSync(code, salt, 32).toString("hex"), usedAt: null }];
  const consumedAt = new Date(1_000);
  const consumed = consumeRecoveryCode(stored, code, consumedAt);
  assert.ok(consumed);
  assert.equal(consumed[0].usedAt, consumedAt);
  assert.equal(stored[0].usedAt, null, "the input record is not mutated before Firestore commits");
  assert.equal(consumeRecoveryCode(consumed, code), null);
  assert.equal(consumeRecoveryCode(stored, "FFFFFFFFFFFFFFFFFFFF"), null);
});

test("TOTP challenge shows six independent digits with paste and backspace support", () => {
  assert.deepEqual(emptyTotpDigits(), ["", "", "", "", "", ""]);
  assert.deepEqual(pasteTotpCode("12a3456"), ["1", "2", "3", "4", "5", "6"]);
  assert.deepEqual(enterTotpDigit(emptyTotpDigits(), 0, "918273").digits, ["9", "1", "8", "2", "7", "3"]);
  assert.equal(enterTotpDigit(emptyTotpDigits(), 0, "9").focusIndex, 1);
  assert.equal(totpBackspaceFocus(["1", "2", "", "", "", ""], 2), 1);
  assert.equal(isFirebaseTotpChallenge({ code: "auth/multi-factor-auth-required" }), true);
  assert.equal(isFirebaseTotpChallenge({ code: "auth/wrong-password" }), false);
});

test("existing portal role redirects remain mapped", () => {
  return readFile(new URL("../src/utils/constants.ts", import.meta.url), "utf8").then(source => {
    for (const [role, path] of [["admin", "/admin/dashboard"], ["staff", "/staff/dashboard"], ["customer", "/customer/dashboard"], ["employee", "/employee"]]) {
      assert.match(source, new RegExp(`${role}:\\s*"${path.replaceAll("/", "\\/")}"`));
    }
  });
});
