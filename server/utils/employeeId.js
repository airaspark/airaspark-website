import { findNextEmployeeId } from "../../shared/employeeId.js";

/** Reserve the next yearly STF ID inside the caller's Firestore transaction. */
export async function allocateEmployeeId(transaction, firestore, year, now = new Date()) {
  const counterRef = firestore.collection("counters").doc(String(year));
  const counterSnapshot = await transaction.get(counterRef);
  const counterData = counterSnapshot.data() || {};
  const startingSequence = Math.max(0, Number(counterData.staff) || 0) + 1;

  const allocation = await findNextEmployeeId(year, startingSequence, async employeeId => {
    const staff = firestore.collection("staff");
    const employees = firestore.collection("employees");
    const [staffByEmployeeId, staffByStaffId, employeesByEmployeeId, employeesByStaffId, staffDoc, employeeDoc] = await Promise.all([
      transaction.get(staff.where("employeeId", "==", employeeId).limit(1)),
      transaction.get(staff.where("staffId", "==", employeeId).limit(1)),
      transaction.get(employees.where("employeeId", "==", employeeId).limit(1)),
      transaction.get(employees.where("staffId", "==", employeeId).limit(1)),
      transaction.get(staff.doc(employeeId)),
      transaction.get(employees.doc(employeeId)),
    ]);
    return !staffByEmployeeId.empty || !staffByStaffId.empty
      || !employeesByEmployeeId.empty || !employeesByStaffId.empty
      || staffDoc.exists || employeeDoc.exists;
  });

  transaction.set(counterRef, { ...counterData, staff: allocation.sequence, updatedAt: now }, { merge: true });
  return allocation.employeeId;
}
