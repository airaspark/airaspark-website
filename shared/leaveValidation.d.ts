export interface LeaveApplicationInput {
  leaveType?: unknown;
  startDate?: unknown;
  endDate?: unknown;
  reason?: unknown;
}
export type LeaveFieldErrors = Partial<Record<"leaveType" | "startDate" | "endDate" | "reason", string>>;
export function isCalendarDate(value: unknown): boolean;
export function validateLeaveApplication(input?: LeaveApplicationInput): { values: { leaveType: string; startDate: string; endDate: string; reason: string }; fieldErrors: LeaveFieldErrors; valid: boolean };
