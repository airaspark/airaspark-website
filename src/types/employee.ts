export type EmployeeStatus = "active" | "inactive" | "terminated";
export type EmployeePermission = "employee.read" | "employee.write" | "employee.cards.write";
export interface EmployeeProfile { id: string; employeeId: string; fullName: string; photoUrl: string; designation: string; department: string; officialEmail: string; phone: string; joiningDate: string; managerEmployeeId: string; status: EmployeeStatus; permissions: EmployeePermission[]; firebaseUid: string | null; cardReference: string; cardVersion: number; createdAt: string; updatedAt: string; }
export type EmployeeDraft = Pick<EmployeeProfile, "fullName" | "photoUrl" | "designation" | "department" | "officialEmail" | "phone" | "joiningDate" | "managerEmployeeId" | "status" | "permissions">;
