export const STAFF_DEPARTMENTS: readonly string[];
export const STAFF_ACCESS_ROLES: readonly { value: string; label: string }[];

export interface StaffFormInput {
  name?: string;
  email?: string;
  phone?: string;
  department?: string;
  employeeRole?: string;
  joiningDate?: string;
  referenceName?: string;
  status?: string;
  active?: boolean;
}

export interface StaffFormValues extends Record<string, unknown> {
  name: string;
  email: string;
  phone: string;
  department: string;
  employeeRole: "HR" | "FINANCE" | "MARKETING" | "TECH" | "OPERATIONS" | "STAFF";
  joiningDate: string;
  referenceName: string;
  active: boolean;
}

export function normalizeJoiningDate(value: string): string;
export function validateStaffInput(input?: StaffFormInput): { errors: Partial<Record<keyof StaffFormInput, string>>; values: StaffFormValues };
export function createStaffWithValidation<T>(input: StaffFormInput, createRecord: (values: StaffFormValues) => Promise<T>): Promise<T>;
