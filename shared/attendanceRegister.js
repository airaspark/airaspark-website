export function parseDeadlineMinutes(value) {
  if (typeof value !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) return null;
  const [hour, minute] = value.split(":").map(Number);
  return hour * 60 + minute;
}

export function attendanceDisplayState({
  hasCheckedIn,
  hasCheckedOut,
  selectedDate,
  today,
  nowMinutes,
  deadlineMinutes,
  deadlineConfigured,
  onApprovedLeave = false,
}) {
  const attendanceStatus = hasCheckedIn
    ? "YES"
    : onApprovedLeave
      ? "ON LEAVE"
      : !deadlineConfigured || deadlineMinutes === null || selectedDate > today
        ? "PENDING"
        : selectedDate < today || nowMinutes >= deadlineMinutes
          ? "NO"
          : "PENDING";
  const workingStatus = hasCheckedIn ? (hasCheckedOut ? "Checked Out" : "Currently Working") : "Not Started";
  return { attendanceStatus, workingStatus };
}

export function summarizeAttendanceRegister(records = []) {
  return records.reduce((summary, record) => {
    summary.totalActiveEmployees += 1;
    if (record.attendanceStatus === "YES") summary.present += 1;
    if (record.attendanceStatus === "NO") summary.absent += 1;
    if (record.attendanceStatus === "PENDING") summary.pending += 1;
    if (record.attendanceStatus === "ON LEAVE") summary.onLeave += 1;
    if (record.workingStatus === "Currently Working") summary.currentlyWorking += 1;
    if (record.workingStatus === "Checked Out") summary.checkedOut += 1;
    return summary;
  }, { totalActiveEmployees: 0, present: 0, absent: 0, pending: 0, onLeave: 0, currentlyWorking: 0, checkedOut: 0 });
}

export function filterAttendanceRegister(records = [], filters = {}) {
  const query = String(filters.search || "").trim().toLowerCase();
  return records.filter((record) => {
    const matchesQuery = !query || `${record.employeeName || ""} ${record.employeeId || ""}`.toLowerCase().includes(query);
    const matchesDepartment = !filters.department || record.department === filters.department;
    const matchesAttendance = !filters.attendanceStatus || record.attendanceStatus === filters.attendanceStatus;
    const matchesWorking = !filters.workingStatus || record.workingStatus === filters.workingStatus;
    return matchesQuery && matchesDepartment && matchesAttendance && matchesWorking;
  });
}
