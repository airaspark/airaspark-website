import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("every role portal exposes the shared Authenticator page and the Customer link is in Account", async () => {
  const [routes, layout, authService] = await Promise.all([
    read("src/routes/index.tsx"), read("src/layouts/PortalLayout.tsx"), read("src/services/auth.service.ts"),
  ]);
  const customerNav = routes.slice(routes.indexOf("const customerNav"), routes.indexOf("const staffNav"));
  const accountLinks = layout.slice(layout.indexOf("const accountLinks"), layout.indexOf("async function handleLogout"));
  assert.doesNotMatch(customerNav, /Authenticator/);
  assert.match(accountLinks, /"operations", "customer"\].includes\(role\).*Authenticator/s);
  assert.match(accountLinks, /Profile[\s\S]*Settings[\s\S]*Authenticator/);
  assert.match(routes, /\{ label: "Authenticator", path: "\/hr\/authenticator"/);
  for (const role of ["admin", "hr", "finance", "staff", "customer"]) {
    assert.match(routes, new RegExp(`path="/${role}"[\\s\\S]*?path="authenticator" element=\\{<Authenticator \\/>\\}`, "s"), `${role} portal must route to the shared Authenticator`);
  }
  assert.match(routes, /\{\(\["marketing", "tech", "operations"\] as const\)\.map[\s\S]*?<Route path="authenticator" element=\{<Authenticator \/>\} \/>/);
  assert.match(routes, /<Route path="\/employee\/authenticator" element=\{<ProtectedRoute allowedRoles=\{\["admin", "staff", "employee", "hr", "finance", "marketing", "tech", "operations", "customer"\]\}><Authenticator \/><\/ProtectedRoute>\} \/>/);
  assert.match(routes, /label: "Daily Reports", path: "\/customer\/daily-reports"/);
  assert.match(routes, /allowedRoles=\{\["admin", "staff", "employee", "hr", "finance", "marketing", "tech", "operations", "customer"\]\}/);
  assert.match(authService, /if \(auth\.currentUser\) await signOut\(\)/);
  assert.match(authService, /api\/auth\/profile/);
  assert.doesNotMatch(authService.slice(authService.indexOf("export async function signInWithGoogle"), authService.indexOf("export async function signInWithEmail")), /upsertUserFromAuth/);
});

test("auth state ignores stale Firebase profile responses after an account switch", async () => {
  const context = await read("src/contexts/AuthContext.tsx");
  assert.match(context, /authEventVersion = useRef\(0\)/);
  assert.match(context, /eventVersion === authEventVersion\.current && firebaseAuth\.currentUser\?\.uid === fbUser\.uid/);
  assert.match(context, /throw new Error\("The signed-in account could not be verified by the AiraSpark server\."\)/);
});

test("Authenticator codes bind customer and employee identities to the server record", async () => {
  const [api, loginService, access] = await Promise.all([read("server/api/employeeLogin.js"), read("src/services/employeeLogin.service.ts"), read("server/utils/authenticatorAccess.js")]);
  assert.match(api, /isEligibleAuthenticatorPrincipal\(principal, uid\)/);
  assert.match(api, /isAuthenticatorCredentialBoundToProfile\(credential, profile, credential\.profileCollection\)/);
  assert.match(access, /resolveAuthenticatorProfileRole\(profile, collectionName\)/);
  assert.match(access, /profile\.firebaseUid !== uid \|\| profile\.isLinked === false/);
  assert.match(api, /employeeLogin: result\.role !== "CUSTOMER"/);
  assert.match(api, /sourceSessionId: sessionId/);
  assert.match(api, /tx\.update\(credentialRef, \{ status: "consumed"/);
  assert.match(loginService, /authenticator-code\/login/);
});

test("staff attendance stays owner-scoped and staff daily reports are readable only by Staff and Admin", async () => {
  const [rules, api, staffPage] = await Promise.all([read("firestore.rules"), read("server/api/employeeModules.js"), read("src/pages/staff/DailyReports.tsx")]);
  assert.match(rules, /match \/attendance\/\{[^}]+\}[\s\S]*allow read: if isAdmin\(\) \|\| isHR\(\) \|\| \(isEmployee\(\) && resource\.data\.uid == request\.auth\.uid\)/);
  assert.match(api, /module === "attendance"\) return can\(role, "attendanceManage"\) \|\| canReadOwn\(module, req, data\)/);
  assert.match(api, /data\.uid === req\.firebaseUser\.uid \|\| \(module === "dailyReports" && !data\.uid && data\.staffId === req\.firebaseUser\.uid\)/);
  assert.match(api, /module === "dailyReports"\) return role === "ADMIN" \|\| \(role === "STAFF" && canReadOwn\(module, req, data\)\)/);
  assert.match(rules, /match \/dailyReports\/\{[^}]+\}[\s\S]*allow read: if isAdmin\(\) \|\| \(isStaff\(\) && resource\.data\.uid == request\.auth\.uid\)/);
  assert.match(rules, /allow create: if isEmployee\(\) && request\.resource\.data\.uid == request\.auth\.uid/);
  assert.match(api, /router\.get\("\/attendance\/register\/\:date"/);
  assert.match(api, /if \(!can\(req\.principal\.role, "workReportsOwn"\)\)/);
  assert.match(staffPage, /Your submission history/);
  assert.match(staffPage, /api\/employee-modules\/dailyReports/);
  assert.doesNotMatch(staffPage, /createDailyReport\(|getTodayReport\(/);
});

test("staff daily-report backend mutations allow writes by policy but restrict review to Admin", async () => {
  const [permissions, api] = await Promise.all([read("shared/aeisPermissions.js"), read("server/api/employeeModules.js")]);
  assert.match(permissions, /workReportsOwn: EMPLOYEE_ROLES/);
  assert.match(permissions, /workReportsRead: \["ADMIN"\]/);
  assert.match(api, /if \(!can\(req\.principal\.role, "workReportsOwn"\)\)/);
  assert.match(api, /Only Admin can review employee reports/);
});

test("non-Staff role dashboards do not query staff daily-report records", async () => {
  const dashboard = await read("server/api/roleDashboard.js");
  assert.doesNotMatch(dashboard, /collection\("dailyReports"\)/);
});

test("customer reports use a separate project-scoped store and cannot expose staff reports", async () => {
  const [api, rules, page, routes] = await Promise.all([
    read("server/api/employeeModules.js"), read("firestore.rules"), read("src/pages/customer/DailyReports.tsx"), read("src/routes/index.tsx"),
  ]);
  assert.match(api, /router\.get\("\/customerDailyReports"/);
  assert.match(api, /doc\.data\(\)\.customerUid === req\.firebaseUser\.uid/);
  assert.match(api, /projectSnap\.data\(\)\.customerId \|\| ""\) !== customerId/);
  assert.match(api, /collection\("customerDailyReports"\)\.add/);
  assert.match(rules, /match \/customerDailyReports\/\{[^}]+\}/);
  assert.match(rules, /request\.resource\.data\.customerUid == request\.auth\.uid/);
  assert.match(rules, /projects\/\$\(request\.resource\.data\.projectId\)/);
  assert.match(page, /customerDailyReports/);
  assert.match(routes, /path="daily-reports" element=\{<CustomerDailyReports \/>\}/);
});
