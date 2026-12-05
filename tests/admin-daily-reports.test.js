import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { filterDailyReports, normalizeDailyReports } from "../shared/dailyReports.js";

test("Admin report normalization survives missing and null fields and resolves trusted profile names", () => {
  const profiles = [
    { id: "staff-doc-1", staffId: "STF-2026-001", employeeId: "STF-2026-001", firebaseUid: "uid-1", name: "Asha Patel" },
    { id: "staff-doc-2", staffId: "STF-2026-002", employeeId: "STF-2026-002", firebaseUid: "uid-2", fullName: "Ravi Kumar" },
  ];
  const mixedReports = [
    { id: "complete", staffId: "STF-2026-001", staffName: "Asha Patel", work: "Reviewed the release", reportDate: "2026-12-05" },
    { id: "missing-name", uid: "uid-2", staffName: null, work: null, reportDate: "2026-12-05", hoursWorked: null },
    { id: "unknown", staffId: "unlinked-record", staffName: undefined, work: undefined, reportDate: null },
  ];

  const reports = normalizeDailyReports(mixedReports, profiles);
  assert.deepEqual(reports.map((report) => report.staffName), ["Asha Patel", "Ravi Kumar", "Unknown Staff"]);
  assert.deepEqual(reports.map((report) => report.work), ["Reviewed the release", "", ""]);
  assert.doesNotThrow(() => filterDailyReports(reports, "ravi", "2026-12-05"));
  assert.deepEqual(filterDailyReports(reports, "ravi", "2026-12-05").map((report) => report.id), ["missing-name"]);
  assert.deepEqual(filterDailyReports(reports, "unknown", "").map((report) => report.id), ["unknown"]);
  assert.deepEqual(filterDailyReports(reports, "", "2026-12-05").map((report) => report.id), ["complete", "missing-name"]);
});

test("Admin Daily Reports loads trusted profiles and renders optional report fields safely", async () => {
  const [page, service] = await Promise.all([
    readFile(new URL("../src/pages/admin/DailyReports.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/services/dailyReport.service.ts", import.meta.url), "utf8"),
  ]);
  assert.match(page, /getDailyReports\(\)[\s\S]*listStaffAccounts\(\)/);
  assert.match(page, /normalizeDailyReports\(data, staffProfiles\)/);
  assert.match(page, /filterDailyReports\(reports, search, filterDate\)/);
  assert.match(page, /r\.staffName \|\| "Unknown Staff"/);
  assert.match(page, /typeof r\.work === "string"/);
  assert.doesNotMatch(page, /r\.staffName\.toLowerCase\(\)/);
  assert.match(service, /staffName: typeof data\.staffName === "string" \? data\.staffName : ""/);
});

