import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  AUTHENTICATOR_CODE_TTL_MS,
  authenticatorCodeHash,
  deriveAuthenticatorCodeKey,
  generateAuthenticatorLoginCode,
  isAuthenticatorCodeUnexpired,
  isAuthenticatorLoginCode,
  isMobileAuthenticatorSession,
  normalizeAuthenticatorCode,
} from "../server/utils/authenticatorLoginCode.js";
import {
  AUTHENTICATOR_ROLES,
  isAuthenticatorCredentialBoundToProfile,
  isEligibleAuthenticatorPrincipal,
  isAuthenticatorRole,
  isLinkedActiveAuthenticatorProfile,
  resolveAuthenticatorProfileRole,
} from "../server/utils/authenticatorAccess.js";

test("phone-issued code generation is six-digit, cryptographic, and expires at 20 seconds", () => {
  const code = generateAuthenticatorLoginCode();
  assert.match(code, /^\d{6}$/);
  assert.equal(isAuthenticatorLoginCode(code), true);
  assert.equal(isAuthenticatorLoginCode("12345"), false);
  assert.equal(AUTHENTICATOR_CODE_TTL_MS, 20_000);
  const record = { status: "active", expiresAtMs: 20_000 };
  assert.equal(isAuthenticatorCodeUnexpired(record, 0), true);
  assert.equal(isAuthenticatorCodeUnexpired(record, 19_999), true);
  assert.equal(isAuthenticatorCodeUnexpired(record, 20_000), false);
  assert.equal(isAuthenticatorCodeUnexpired({ ...record, status: "consumed" }, 1), false);
});

test("only keyed digests are stable server lookups; user input is normalized to six digits", () => {
  const key = "test-only-key-with-at-least-32-bytes";
  const digest = authenticatorCodeHash("001234", key);
  assert.match(digest, /^[a-f0-9]{64}$/);
  assert.equal(authenticatorCodeHash("001234", key), digest);
  assert.notEqual(authenticatorCodeHash("001234", `${key}!`), digest);
  assert.equal(normalizeAuthenticatorCode("00a1234"), "001234");
  assert.throws(() => authenticatorCodeHash("12345", key), /six-digit/);
  assert.throws(() => authenticatorCodeHash("123456", "short"), /Firebase Admin credential/);
});

test("HMAC key is purpose-derived from the existing Firebase Admin private key", async () => {
  const adminKey = "test-only Firebase Admin private key material with adequate entropy";
  const derived = deriveAuthenticatorCodeKey(adminKey);
  assert.equal(Buffer.isBuffer(derived), true);
  assert.equal(derived.length, 32);
  assert.deepEqual(deriveAuthenticatorCodeKey(adminKey), derived);
  assert.notDeepEqual(deriveAuthenticatorCodeKey(`${adminKey}!`), derived);
  assert.equal(deriveAuthenticatorCodeKey("short"), null);

  const [api, firebaseAdmin, index, envExample, docs] = await Promise.all([
    readFile(new URL("../server/api/employeeLogin.js", import.meta.url), "utf8"),
    readFile(new URL("../server/firebaseAdmin.js", import.meta.url), "utf8"),
    readFile(new URL("../server/index.js", import.meta.url), "utf8"),
    readFile(new URL("../.env.example", import.meta.url), "utf8"),
    readFile(new URL("../docs/employee-identity.md", import.meta.url), "utf8"),
  ]);
  assert.match(firebaseAdmin, /deriveAuthenticatorCodeKey\(firebaseAdminPrivateKey\)/);
  assert.match(firebaseAdmin, /serviceAccount\.private_key/);
  assert.match(api, /authenticatorCodeHmacKey/);
  assert.match(api, /No credential value was logged/);
  assert.match(index, /^import "dotenv\/config";/);
  assert.doesNotMatch(envExample, /AEIS_LOGIN_CODE_HMAC_KEY/);
  assert.match(docs, /No additional environment variable is required/);
});

test("only an active mobile-browser session can issue, and revoked or desktop sessions cannot consume, a code", () => {
  assert.equal(isMobileAuthenticatorSession({ userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1", source: "firebase_signin" }), true);
  assert.equal(isMobileAuthenticatorSession({ userAgent: "Mozilla/5.0 (Linux; Android 15) Chrome/130 Mobile", source: "firebase_signin" }), true);
  assert.equal(isMobileAuthenticatorSession({ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X) Chrome/130", source: "firebase_signin" }), false);
  assert.equal(isMobileAuthenticatorSession({ userAgent: "iPhone", source: "authenticated_phone_code" }), false);
});

test("phone issue and computer login use distinct protected server routes and atomically consume code", async () => {
  const [api, page, login, service, rules, access] = await Promise.all([
    readFile(new URL("../server/api/employeeLogin.js", import.meta.url), "utf8"),
    readFile(new URL("../src/pages/portal/Authenticator.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/pages/auth/Login.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/services/employeeLogin.service.ts", import.meta.url), "utf8"),
    readFile(new URL("../firestore.rules", import.meta.url), "utf8"),
    readFile(new URL("../server/utils/authenticatorAccess.js", import.meta.url), "utf8"),
  ]);
  const loginRoute = api.slice(api.indexOf('router.post("/authenticator-code/login"'), api.indexOf("router.use(userFromToken)"));
  const issueRoute = api.slice(api.indexOf('router.post("/authenticator-code",'), api.indexOf('router.get("/history"'));
  assert.match(loginRoute, /firestore\.runTransaction/);
  assert.match(loginRoute, /tx\.update\(credentialRef, \{ status: "consumed"/);
  assert.match(loginRoute, /employeeAuthenticatorLoginCodePointers/);
  assert.match(loginRoute, /isActiveSessionRecord\(sourceSessionSnap\.data\(\), credential\.uid\)/);
  assert.match(loginRoute, /isAuthenticatorCredentialBoundToProfile\(credential, profile, credential\.profileCollection\)/);
  assert.match(loginRoute, /auth\.createCustomToken\(result\.uid/);
  assert.match(loginRoute, /authenticator_code_failed/);
  assert.ok(api.indexOf("router.use(requireEmployeeSession)") < api.indexOf('router.post("/authenticator-code",'));
  assert.match(issueRoute, /authenticatorCodeHash\(code, secret\)/);
  assert.match(issueRoute, /isEligibleAuthenticatorPrincipal\(principal, uid\)/);
  assert.match(access, /\["admins", "employees", "staff", "customers"\]/);
  assert.match(issueRoute, /customerId: role === "CUSTOMER" \? entityId : null/);
  assert.match(issueRoute, /profileCollection: collectionName, profileId: principal\.recordId/);
  assert.match(issueRoute, /isMobileAuthenticatorSession\(sessionSnap\.data\(\)\)/);
  assert.match(issueRoute, /Open Authenticator on your signed-in phone to generate a code/);
  assert.match(issueRoute, /authenticator_code_generated/);
  assert.match(issueRoute, /hasTotp && sessionSnap\.data\(\)\.mfaVerified !== true/);
  assert.match(page, /20 seconds/);
  assert.match(page, /Refreshes in/);
  assert.match(page, /issueAuthenticatorCode/);
  assert.doesNotMatch(page, /beginTotpEnrollment|confirmTotpEnrollment|secretKey/);
  assert.match(login, /loginWithAuthenticatorCode\(authenticatorCode\)/);
  assert.match(login, /pattern="\[0-9\]\{6\}"/);
  assert.match(service, /"\/api\/employee-login\/authenticator-code\/login"/);
  assert.match(rules, /match \/employeeAuthenticatorLoginCodes\/\{codeHash\}[\s\S]*allow read, write: if false/);
  assert.match(rules, /match \/employeeAuthenticatorLoginCodePointers\/\{uid\}[\s\S]*allow read, write: if false/);
});

test("Authenticator role resolution supports every trusted employee role and Customer separately", () => {
  assert.deepEqual(AUTHENTICATOR_ROLES, ["ADMIN", "HR", "FINANCE", "MARKETING", "TECH", "OPERATIONS", "STAFF", "CUSTOMER"]);
  const collectionFor = (role) => role === "ADMIN" ? "admins" : role === "CUSTOMER" ? "customers" : "employees";
  const entityFieldFor = (role) => role === "ADMIN" ? "adminId" : role === "CUSTOMER" ? "customerId" : "employeeId";
  const firestoreRoleFor = (role) => role === "STAFF" ? "Normal Staff" : role;

  for (const role of AUTHENTICATOR_ROLES) {
    const uid = `uid-${role.toLowerCase()}`;
    const collectionName = collectionFor(role);
    const entityId = `${role}-RECORD-1`;
    const profile = {
      firebaseUid: uid,
      isLinked: true,
      active: true,
      status: "active",
      role: firestoreRoleFor(role),
      [entityFieldFor(role)]: entityId,
    };
    const credential = { uid, role, entityId, profileCollection: collectionName };
    const principal = { uid, role, source: collectionName, data: profile };
    assert.equal(isAuthenticatorRole(role), true, `${role} must be eligible`);
    assert.equal(isEligibleAuthenticatorPrincipal(principal, uid), true, `${role} may use the shared issue endpoint`);
    assert.equal(resolveAuthenticatorProfileRole(profile, collectionName), role, `${role} must resolve from its trusted profile`);
    assert.equal(isLinkedActiveAuthenticatorProfile(profile, uid), true, `${role} profile must be active and linked`);
    assert.equal(isLinkedActiveAuthenticatorProfile({ ...profile, status: "inactive" }, uid), false, `${role} inactive profile must be rejected`);
    assert.equal(isLinkedActiveAuthenticatorProfile({ ...profile, isLinked: false }, uid), false, `${role} unlinked profile must be rejected`);
    assert.equal(isEligibleAuthenticatorPrincipal({ ...principal, data: { ...profile, status: "inactive" } }, uid), false, `${role} inactive account must not generate a code`);
    assert.equal(isEligibleAuthenticatorPrincipal({ ...principal, data: { ...profile, isLinked: false } }, uid), false, `${role} unlinked account must not generate a code`);
    assert.equal(isAuthenticatorCredentialBoundToProfile(credential, profile, collectionName), true, `${role} credential must bind to its own record`);
    assert.equal(isAuthenticatorCredentialBoundToProfile({ ...credential, role: role === "CUSTOMER" ? "STAFF" : "CUSTOMER" }, profile, collectionName), false, `${role} credential must not cross role boundaries`);
  }
});

test("Authenticator code issue and redemption reject inactive, unlinked, and UID-mismatched accounts", () => {
  const profile = { firebaseUid: "uid-hr", isLinked: true, status: "active", role: "HR", employeeId: "STF-2026-010" };
  assert.equal(isLinkedActiveAuthenticatorProfile({ ...profile, active: false }, "uid-hr"), false);
  assert.equal(isLinkedActiveAuthenticatorProfile({ ...profile, status: "terminated" }, "uid-hr"), false);
  assert.equal(isLinkedActiveAuthenticatorProfile({ ...profile, isLinked: false }, "uid-hr"), false);
  assert.equal(isLinkedActiveAuthenticatorProfile(profile, "another-uid"), false);
  assert.equal(isLinkedActiveAuthenticatorProfile(profile, "uid-hr"), true);
  assert.equal(isAuthenticatorCredentialBoundToProfile({ uid: "uid-hr", role: "HR", entityId: "STF-2026-010", profileCollection: "employees" }, profile, "employees"), true);
});
