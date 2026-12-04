import {
  collection,
  getDocs,
  limit,
  query,
  where,
  updateDoc,
  doc,
} from "firebase/firestore";

import { db } from "@/firebase";
import { COLLECTIONS } from "@/utils/constants";
import { auth } from "@/firebase";
import { assignStaffRole, createStaffAccount, listStaffAccounts, permanentlyDeleteStaffAccount, updateStaffAccount } from "@/services/employee.service";
import { normalizeStaffRecord } from "../../shared/staffRecords.js";

export interface Staff {
  id: string;
  employeeId?: string;
  staffId: string;
  firebaseUid: string | null;
  name: string;
  email: string;
  phone?: string;
  role: "ADMIN" | "STAFF" | "HR" | "FINANCE" | "MARKETING" | "TECH" | "OPERATIONS";
  active: boolean;
  status?: string;
  createdAt: string;
  department?: string;
  designation?: string;
  jobRole?: string;
  sourceType: "staff" | "employees";
}

function mapStaffDoc(
  id: string,
  data: Record<string, unknown>
): Staff {
  return normalizeStaffRecord(id, data, String(data.sourceType || "staff")) as Staff;
}

export async function getStaffByEmail(
  email: string
): Promise<Staff | null> {

  const q = query(
    collection(db, COLLECTIONS.staff),
    where("email", "==", email),
    limit(1)
  );

  const snap = await getDocs(q);

  if (snap.empty) return null;

  return mapStaffDoc(
    snap.docs[0].id,
    snap.docs[0].data()
  );
}

export async function getStaffByUid(
  uid: string
): Promise<Staff | null> {

  const q = query(
    collection(db, COLLECTIONS.staff),
    where("firebaseUid", "==", uid),
    limit(1)
  );

  const snap = await getDocs(q);

  if (snap.empty) return null;

  return mapStaffDoc(
    snap.docs[0].id,
    snap.docs[0].data()
  );
}

export async function getStaffByPhone(
  phone: string
): Promise<(Staff & Record<string, unknown>) | null> {

  const q = query(
    collection(db, COLLECTIONS.staff),
    where("phone", "==", phone),
    limit(1)
  );

  const snap = await getDocs(q);

  if (snap.empty) return null;

  return {
    id: snap.docs[0].id,
    ...(snap.docs[0].data() as Record<string, unknown>),
  } as Staff & Record<string, unknown>;
}

export async function getStaff() {
  const records = await listStaffAccounts();
  return records.map((record) => mapStaffDoc(record.id, record));
}

export async function createStaff(
  data: Record<string, unknown>
): Promise<{ id: string; staffId: string; employeeId?: string; temporaryPassword?: string; role?: Staff["role"]; email?: string }> {
  const result = await createStaffAccount(data);
  const employeeId = typeof result.staff.employeeId === "string" ? result.staff.employeeId : undefined;
  return { id: result.staff.id, staffId: employeeId || String(result.staff.staffId), employeeId, temporaryPassword: typeof result.temporaryPassword === "string" ? result.temporaryPassword : undefined, role: result.staff.role as Staff["role"], email: String(result.staff.email || "") };
}

export async function updateStaff(
  id: string,
  data: Record<string, unknown>
) {

  const { role, ...profile } = data;
  await updateStaffAccount(id, { ...profile, sourceType: data.sourceType });
  if (typeof role === "string" && ["STAFF", "HR", "FINANCE", "MARKETING", "TECH", "OPERATIONS"].includes(role)) await assignStaffRole(id, role as "STAFF" | "HR" | "FINANCE" | "MARKETING" | "TECH" | "OPERATIONS", data.sourceType === "employees" ? "employees" : "staff");
}

export async function deleteStaff(
  id: string,
  sourceType: "staff" | "employees" = "staff"
) {
  return updateStaffAccount(id, { active: false, sourceType });
}

export async function permanentlyDeleteStaff(id: string, sourceType: "staff" | "employees" = "staff") {
  return permanentlyDeleteStaffAccount(id, sourceType);
}

export async function getStaffByStaffId(
  staffId: string
): Promise<(Staff & Record<string, unknown>) | null> {

  console.log("========== STAFF LOGIN ==========");
  console.log("Current User:", auth.currentUser);
  console.log("UID:", auth.currentUser?.uid);
  console.log("Authenticated:", !!auth.currentUser);

  console.log("Searching staff:", staffId);

  const q = query(
    collection(db, COLLECTIONS.staff),
    where("staffId", "==", staffId),
    limit(1)
  );

  console.log("About to query Firestore...");

  try {
    const snap = await getDocs(q);

    console.log("Empty:", snap.empty);

    if (!snap.empty) {
      console.log("Staff data:", snap.docs[0].data());
    }

    if (snap.empty) return null;

    return {
      id: snap.docs[0].id,
      ...(snap.docs[0].data() as Record<string, unknown>),
    } as Staff & Record<string, unknown>;

  } catch (e) {
    console.error("🔥 Firestore Error:", e);
    throw e;
  }
}

export async function verifyStaffPassword(
  staff: Record<string, unknown>,
  password: string
): Promise<boolean> {

  return staff.password === password;
}

export async function completeStaffProfile(
  id: string,
  data: {
    name: string;
    email: string;
    phone: string;
    firebaseUid: string;
    googleLinked?: boolean;
  }
) {

  return await updateDoc(
    doc(db, COLLECTIONS.staff, id),
    {
      name: data.name,
      email: data.email,
      phone: data.phone,
      firebaseUid: data.firebaseUid,
      profileCompleted: true,
      googleLinked: data.googleLinked ?? false,
      updatedAt: new Date(),
    }
  );
}
