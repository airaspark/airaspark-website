import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { validateStrongPassword } from "../shared/passwordPolicy.js";

test("employee password policy requires a long mixed-character password", () => {
  assert.match(validateStrongPassword("short"), /12 characters/);
  assert.match(validateStrongPassword("alllowercase123!"), /upper- and lowercase/);
  assert.equal(validateStrongPassword("C0mpl3x!Password"), "");
});

test("staff creation uses cryptographic temporary credentials and stores metadata only", async () => {
  const api = await readFile(new URL("../server/api/employees.js", import.meta.url), "utf8");
  const create = api.slice(api.indexOf('router.post("/staff"'), api.indexOf('router.patch("/staff/:staffDocId"'));
  assert.match(create, /randomBytes\(24\)/);
  assert.match(create, /auth\.createUser\(\{ email: normalizedEmail, password: temporaryPassword/);
  assert.match(create, /firebaseUid: authUser\.uid/);
  assert.match(create, /mustChangePassword: true, credentialStatus: "temporary"/);
  assert.match(create, /res\.status\(201\)\.json\(\{ success: true, staff: created, temporaryPassword \}\)/);
  assert.doesNotMatch(create.slice(create.indexOf("const record = {"), create.indexOf("transaction.create")), /temporaryPassword/);
  assert.match(create, /createdStaffRef\.delete\(\)/);
  assert.match(create, /createdUserProfileRef\.delete\(\)/);
  assert.match(create, /auth\.deleteUser\(newAuthUid\)/);
});

test("Staff ID login resolves both canonical and legacy employee ID fields exactly once", async () => {
  const api = await readFile(new URL("../server/api/auth.js", import.meta.url), "utf8");
  const staffLogin = api.slice(api.indexOf("if (collectionName === 'staff')"), api.indexOf("const q = firestore.collection(collectionName)"));
  assert.match(staffLogin, /const \[byStaffId, byEmployeeId, byLegacyEmployeeId, byLegacyStaffId\] = await Promise\.all\(\[/);
  assert.match(staffLogin, /collection\('employees'\)\.where\('staffId', '==', loginId\)/);
  assert.match(staffLogin, /\.\.\.byLegacyStaffId\.docs/);
  assert.match(staffLogin, /new Map\(matches\.map\(\(item\) => \[item\.ref\.path, item\]\)\)/);
});

test("Admin password reset establishes the trusted first-login gate before changing existing Auth credentials", async () => {
  const api = await readFile(new URL("../server/api/employees.js", import.meta.url), "utf8");
  const reset = api.slice(api.indexOf('router.post("/staff/:staffDocId/temporary-password"'), api.indexOf('router.get("/staff/:staffDocId/login-credential"'));
  const profileGate = reset.indexOf("mustChangePassword: true, credentialStatus: \"temporary\"");
  const userGate = reset.indexOf("mustChangePassword: true, credentialStatus: \"temporary\"", profileGate + 1);
  const revoke = reset.indexOf("auth.revokeRefreshTokens(account.uid)");
  const passwordUpdate = reset.indexOf("auth.updateUser(account.uid, { password: temporaryPassword");
  assert.ok(profileGate >= 0 && userGate > profileGate);
  assert.ok(revoke > userGate && passwordUpdate > revoke);
  assert.match(reset, /auth\.deleteUser\(newlyCreatedAuthUid\)/);
});

test("Staff ID login validates against Firebase Auth and preserves SDK TOTP", async () => {
  const [api, authService, login] = await Promise.all([
    readFile(new URL("../server/api/auth.js", import.meta.url), "utf8"),
    readFile(new URL("../src/services/auth.service.ts", import.meta.url), "utf8"),
    readFile(new URL("../src/pages/auth/Login.tsx", import.meta.url), "utf8"),
  ]);
  assert.match(api, /accounts:signInWithPassword/);
  assert.match(api, /Staff ID or password is incorrect/);
  assert.match(api, /mfaPending \|\| Boolean\(account\.multiFactor\?\.enrolledFactors\?\.length\)/);
  assert.match(authService, /signInWithEmailAndPassword\(auth, body\.email, password\)/);
  assert.match(login, /if \(beginTotpChallenge\(err\)\) return;/);
});

test("temporary password is mandatory across routes, APIs, and direct Firestore access", async () => {
  const [guard, rules, authApi, page, resetApi] = await Promise.all([
    readFile(new URL("../src/routes/ProtectedRoute.tsx", import.meta.url), "utf8"),
    readFile(new URL("../firestore.rules", import.meta.url), "utf8"),
    readFile(new URL("../server/api/auth.js", import.meta.url), "utf8"),
    readFile(new URL("../src/pages/portal/SetNewPassword.tsx", import.meta.url), "utf8"),
    readFile(new URL("../server/api/employees.js", import.meta.url), "utf8"),
  ]);
  assert.match(guard, /user\.mustChangePassword[\s\S]*\/employee\/set-password/);
  assert.match(rules, /data\.mustChangePassword != true/);
  assert.match(authApi, /router\.post\('\/password\/complete'/);
  assert.match(authApi, /mustChangePassword: false, credentialStatus: 'active', passwordChangedAt/);
  assert.match(page, /completeRequiredPasswordChange/);
  assert.match(resetApi, /auth\.revokeRefreshTokens\(account\.uid\)/);
  assert.match(resetApi, /temporary_password_reset/);
});
