const leaveTypes = new Set(["Annual", "Sick", "Personal", "Unpaid"]);

export function isCalendarDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

export function validateLeaveApplication(input = {}) {
  const values = {
    leaveType: String(input.leaveType || "").trim(),
    startDate: String(input.startDate || "").trim(),
    endDate: String(input.endDate || "").trim(),
    reason: String(input.reason || "").trim(),
  };
  const fieldErrors = {};

  if (!values.leaveType) fieldErrors.leaveType = "Select a leave type.";
  else if (!leaveTypes.has(values.leaveType)) fieldErrors.leaveType = "Choose a valid leave type.";

  if (!values.startDate) fieldErrors.startDate = "Select a start date.";
  else if (!isCalendarDate(values.startDate)) fieldErrors.startDate = "Enter a valid start date.";

  if (!values.endDate) fieldErrors.endDate = "Select an end date.";
  else if (!isCalendarDate(values.endDate)) fieldErrors.endDate = "Enter a valid end date.";
  else if (isCalendarDate(values.startDate) && values.endDate < values.startDate) fieldErrors.endDate = "End date must be on or after the start date.";

  if (!values.reason) fieldErrors.reason = "Enter a reason for your leave.";
  else if (values.reason.length < 5) fieldErrors.reason = "Reason must be at least 5 characters.";
  else if (values.reason.length > 2000) fieldErrors.reason = "Reason must be 2,000 characters or fewer.";

  return { values, fieldErrors, valid: Object.keys(fieldErrors).length === 0 };
}
