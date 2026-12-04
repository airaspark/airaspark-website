import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { roleSafeDestination } from "../src/utils/roleSafeDestination.js";

const dashboardPaths = {
  admin: "/admin/dashboard",
  hr: "/hr/dashboard",
  staff: "/staff/dashboard",
  customer: "/customer/dashboard",
};

test("Admin saved HR destination falls back to the Admin dashboard", () => {
  assert.equal(roleSafeDestination("admin", "/hr/staff", dashboardPaths), "/admin/dashboard");
});

test("Admin can resume a saved destination inside the Admin portal", () => {
  assert.equal(roleSafeDestination("admin", "/admin/staff", dashboardPaths), "/admin/staff");
});

test("Admin portal paths cannot traverse into another role's portal", () => {
  assert.equal(roleSafeDestination("admin", "/admin/../hr/staff", dashboardPaths), "/admin/dashboard");
  assert.equal(roleSafeDestination("admin", "/admin/%2e%2e/hr/staff", dashboardPaths), "/admin/dashboard");
});

test("HR saved Admin destination falls back to the HR dashboard", () => {
  assert.equal(roleSafeDestination("hr", "/admin/dashboard", dashboardPaths), "/hr/dashboard");
});

test("login without a saved destination uses the correct role dashboard", () => {
  assert.equal(roleSafeDestination("staff", null, dashboardPaths), "/staff/dashboard");
});

test("Login applies the role-safe resolver to auth-state and post-login redirects", async () => {
  const login = await readFile(new URL("../src/pages/auth/Login.tsx", import.meta.url), "utf8");
  assert.match(login, /roleSafeDestination\(user\.role, from, ROLE_DASHBOARD_PATHS\)/);
  assert.match(login, /function redirectAfterLogin\(role: string\)[\s\S]*roleSafeDestination\(role, from, ROLE_DASHBOARD_PATHS\)/);
  assert.match(login, /const profile = await signInWithGoogle\(rememberMe\);[\s\S]*redirectAfterLogin\(profile\.role\)/);
});
