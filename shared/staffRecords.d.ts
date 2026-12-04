export type StaffRole = "ADMIN" | "HR" | "FINANCE" | "MARKETING" | "TECH" | "OPERATIONS" | "STAFF";

export interface NormalizedStaffRecord {
  id: string;
  employeeId?: string;
  staffId: string;
  firebaseUid: string | null;
  name: string;
  email: string;
  phone: string;
  role: StaffRole;
  active: boolean;
  status: string;
  createdAt: string;
  department: string;
  jobRole: string;
  designation: string;
  photo: string;
  referenceName: string;
  sourceType: "staff" | "employees";
}

export function normalizeStaffRecord(id: string, data: Record<string, unknown>, sourceType?: string): NormalizedStaffRecord;
export function normalizeStaffRecords(records: Array<{id: string; data: Record<string, unknown>; sourceType?: string}>): NormalizedStaffRecord[];
export interface StaffFilterRecord {
  staffId?: string;
  name?: string;
  email?: string;
  department?: string;
  designation?: string;
  role: string;
  active: boolean;
}
export function filterStaffRecords<T extends StaffFilterRecord>(records: T[], filters?: {search?: string; role?: string; department?: string; status?: string}): T[];
