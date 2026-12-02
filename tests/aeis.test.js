import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { randomBytes, scryptSync } from "node:crypto";
import { consumeRecoveryCode, employeeHasPermission, isActiveCardRecord, isActiveSessionRecord, isActiveStaffRecord, isUnexpiredEmployeeLoginCredential, isValidCardReference, isValidEmployeeLoginCredential } from "../server/utils/aeisSecurity.js";
import { emptyTotpDigits, enterTotpDigit, isFirebaseTotpChallenge, pasteTotpCode, totpBackspaceFocus } from "../src/utils/totpCode.js";
import { formatEmployeeLoginQr, parseEmployeeLoginQr } from "../src/utils/employeeLoginQr.ts";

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
  assert.match(addStaff, /autoGenerate=\{createdStaff\.active\}/);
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
