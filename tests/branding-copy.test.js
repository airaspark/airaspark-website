import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const fromRepo = (path) => new URL(`../${path}`, import.meta.url);

test("QR controls use the concise label without changing scanner routes", async () => {
  const files = [
    "src/pages/auth/Login.tsx",
    "src/pages/EmployeeQrScanner.tsx",
    "src/components/admin/staff/StaffLoginQrModal.tsx",
    "src/components/admin/staff/StaffTable.tsx",
    "src/components/auth/DesktopQrLogin.tsx",
    "docs/employee-identity.md",
  ];
  const contents = await Promise.all(files.map((path) => readFile(fromRepo(path), "utf8")));
  const oldLabel = ["Scan", "Employee", "Login", "QR"].join(" ");
  const oldHeading = ["Employee", "Login", "QR"].join(" ");
  const oldTextPattern = new RegExp(`${oldLabel}|${oldHeading}`, "i");
  for (const source of contents) {
    assert.doesNotMatch(source, oldTextPattern);
  }
  assert.match(contents[0], />Login QR</);
  assert.match(contents[1], /<h1[^>]*>Login QR<\/h1>/);
  assert.match(contents[2], /: "Login QR"/);
  assert.match(contents[3], /title="Login QR"/);
  assert.match(contents[4], /alt="Short-lived Login QR"/);
});

test("audited website brand surfaces include a single trademark symbol", async () => {
  const files = [
    "index.html",
    "metadata.json",
    "src/components/Navbar.tsx",
    "src/components/Footer.tsx",
    "src/components/Hero.tsx",
    "src/components/About.tsx",
    "src/components/FutureVision.tsx",
    "src/components/Community.tsx",
    "src/layouts/AuthLayout.tsx",
    "src/layouts/PortalLayout.tsx",
    "src/pages/auth/Login.tsx",
    "src/pages/EmployeeQrScanner.tsx",
    "src/pages/EmployeeScan.tsx",
    "src/pages/EmployeeApproval.tsx",
    "src/pages/employee/RoleDashboard.tsx",
    "src/pages/employee/Sessions.tsx",
    "src/pages/customer/Payments.tsx",
    "src/pages/customer/Receipts.tsx",
    "src/pages/Review.tsx",
    "src/pages/ThankYou.tsx",
    "src/pages/portal/Authenticator.tsx",
    "src/pages/portal/SetNewPassword.tsx",
    "src/components/reviews/ReviewForm.tsx",
    "src/components/reviews/ReviewStats.tsx",
    "src/components/ui/LoadingScreen.tsx",
    "src/utils/constants.ts",
    "src/services/totp.service.ts",
    "src/services/razorpay.service.ts",
    "server/utils/invoice/constants.js",
    "server/utils/invoice/footer.js",
    "server/utils/invoice/qr.js",
  ];
  const contents = await Promise.all(files.map((path) => readFile(fromRepo(path), "utf8")));
  const duplicateTrademark = new RegExp(String.fromCharCode(0x2122).repeat(2));
  for (const [index, source] of contents.entries()) {
    assert.doesNotMatch(source, duplicateTrademark, `${files[index]} contains a duplicate trademark symbol`);
  }
  for (const path of ["index.html", "metadata.json", "src/components/Navbar.tsx", "src/components/Footer.tsx", "src/layouts/AuthLayout.tsx", "src/layouts/PortalLayout.tsx"]) {
    const source = await readFile(fromRepo(path), "utf8");
    assert.match(source, /AiraSpark|AIRASPARK/);
    assert.match(source, /™/);
  }
});
