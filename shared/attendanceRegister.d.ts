export interface AttendanceRegisterRow {
  employeeId: string;
  employeeName: string;
  department: string;
  attendanceStatus: "YES" | "NO" | "PENDING" | "ON LEAVE";
  workingStatus: "Currently Working" | "Checked Out" | "Not Started";
  checkInTime: unknown;
  checkOutTime: unknown;
}
export function parseDeadlineMinutes(value: unknown): number | null;
export function attendanceDisplayState(input: { hasCheckedIn: boolean; hasCheckedOut: boolean; selectedDate: string; today: string; nowMinutes: number; deadlineMinutes: number | null; deadlineConfigured: boolean; onApprovedLeave?: boolean }): { attendanceStatus: AttendanceRegisterRow["attendanceStatus"]; workingStatus: AttendanceRegisterRow["workingStatus"] };
export function summarizeAttendanceRegister(records?: AttendanceRegisterRow[]): { totalActiveEmployees: number; present: number; absent: number; pending: number; onLeave: number; currentlyWorking: number; checkedOut: number };
export function filterAttendanceRegister(records?: AttendanceRegisterRow[], filters?: { search?: string; department?: string; attendanceStatus?: string; workingStatus?: string }): AttendanceRegisterRow[];
