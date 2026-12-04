import test from "node:test";
import assert from "node:assert/strict";
import { validateLeaveApplication } from "../shared/leaveValidation.js";
import { attendanceDisplayState, filterAttendanceRegister, summarizeAttendanceRegister } from "../shared/attendanceRegister.js";
import { readFile } from "node:fs/promises";

test("leave validation accepts calendar dates without timezone conversion", () => {
  const result = validateLeaveApplication({ leaveType: "Sick", startDate: "2026-12-31", endDate: "2027-01-01", reason: "Medical appointment" });
  assert.equal(result.valid, true);
  assert.deepEqual(result.values, { leaveType: "Sick", startDate: "2026-12-31", endDate: "2027-01-01", reason: "Medical appointment" });
});

test("leave validation identifies missing or malformed fields individually", () => {
  const missing = validateLeaveApplication({});
  assert.equal(missing.valid, false);
  assert.match(missing.fieldErrors.leaveType, /leave type/i);
  assert.match(missing.fieldErrors.startDate, /start date/i);
  assert.match(missing.fieldErrors.endDate, /end date/i);
  assert.match(missing.fieldErrors.reason, /reason/i);
  assert.match(validateLeaveApplication({ leaveType: "Sick", startDate: "2026-02-30", endDate: "2026-02-28", reason: "Enough reason" }).fieldErrors.startDate, /valid start date/i);
  assert.match(validateLeaveApplication({ leaveType: "Sick", startDate: "2026-03-10", endDate: "2026-03-09", reason: "Enough reason" }).fieldErrors.endDate, /on or after/i);
  assert.match(validateLeaveApplication({ leaveType: "Other", startDate: "2026-03-10", endDate: "2026-03-10", reason: "Enough reason" }).fieldErrors.leaveType, /valid leave type/i);
});

test("attendance is pending until the configured deadline and then marked no", () => {
  const common = { hasCheckedIn: false, hasCheckedOut: false, selectedDate: "2026-12-05", today: "2026-12-05", deadlineMinutes: 600, deadlineConfigured: true };
  assert.equal(attendanceDisplayState({ ...common, nowMinutes: 599 }).attendanceStatus, "PENDING");
  assert.equal(attendanceDisplayState({ ...common, nowMinutes: 600 }).attendanceStatus, "NO");
  assert.equal(attendanceDisplayState({ ...common, nowMinutes: 700, selectedDate: "2026-12-06" }).attendanceStatus, "PENDING");
});

test("attendance register filters by Staff ID, department, attendance and working status", () => {
  const records = [
    { employeeId: "STF-2026-010", employeeName: "Chummi", department: "Finance", attendanceStatus: "YES", workingStatus: "Currently Working" },
    { employeeId: "STF-2026-011", employeeName: "Another", department: "Tech", attendanceStatus: "PENDING", workingStatus: "Not Started" },
  ];
  assert.deepEqual(filterAttendanceRegister(records, { search: "stf-2026-010", department: "Finance", attendanceStatus: "YES", workingStatus: "Currently Working" }), [records[0]]);
  assert.deepEqual(summarizeAttendanceRegister(records), { totalActiveEmployees: 2, present: 1, absent: 0, pending: 1, onLeave: 0, currentlyWorking: 1, checkedOut: 0 });
});

test("employee document storage rules permit only the signed-in profile's Staff ID folder", async () => {
  const rules = await readFile(new URL("../storage.rules", import.meta.url), "utf8");
  assert.match(rules, /match \/employee-documents\/\{uid\}[\s\S]*request\.auth\.uid == uid \|\| getUserData\(\)\.entityId == uid \|\| getUserData\(\)\.employeeId == uid \|\| getUserData\(\)\.staffId == uid/);
});
