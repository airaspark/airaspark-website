import {
  addDoc,
  collection,
  doc,
  getDocs,
  orderBy,
  query,
  where,
  updateDoc,
  deleteDoc,
  Timestamp,
} from "firebase/firestore";

import { db } from "@/firebase";
import { COLLECTIONS } from "@/utils/constants";

import type {
  DailyReport,
  CreateDailyReport,
} from "@/types/dailyReport";

function mapReport(
  id: string,
  data: Record<string, unknown>
): DailyReport {
  return {
    id,

    reportId: data.reportId as string,

    staffId: (typeof data.staffId === "string" ? data.staffId : ""),

    uid: typeof data.uid === "string" ? data.uid : undefined,

    employeeUid: typeof data.employeeUid === "string" ? data.employeeUid : undefined,

    employeeId: typeof data.employeeId === "string" ? data.employeeId : undefined,

    staffName: typeof data.staffName === "string" ? data.staffName : "",

    work: typeof data.work === "string" ? data.work : typeof data.description === "string" ? data.description : "",

    hoursWorked: typeof data.hoursWorked === "number" ? data.hoursWorked : 0,

    status: data.status === "Completed" || data.status === "In Progress" || data.status === "Pending"
      ? data.status
      : "Pending",

    achievement: typeof data.achievement === "string" ? data.achievement : "",

    problems: typeof data.problems === "string" ? data.problems : "",

    tomorrowPlan: typeof data.tomorrowPlan === "string" ? data.tomorrowPlan : "",

    reportDate: typeof data.reportDate === "string" ? data.reportDate : "",

    submittedAt: data.submittedAt instanceof Timestamp
      ? data.submittedAt.toDate().toISOString()
      : typeof data.submittedAt === "string" || typeof data.submittedAt === "number"
        ? String(data.submittedAt)
        : "",
  };
}

export async function createDailyReport(
  report: CreateDailyReport
) {
  const docRef = await addDoc(
    collection(db, COLLECTIONS.dailyReports),
    {
      reportId: "",

      staffId: report.staffId,

      staffName: report.staffName,

      work: report.work,

      hoursWorked: report.hoursWorked,

      status: report.status,

      achievement: report.achievement,

      problems: report.problems,
      
      tomorrowPlan: report.tomorrowPlan,

      reportDate: new Date()
        .toISOString()
        .split("T")[0],

      submittedAt: new Date(),
    }
  );

  await updateDoc(docRef, {
    reportId: docRef.id,
  });

  return docRef.id;
}

export async function getDailyReports() {
  const q = query(
    collection(db, COLLECTIONS.dailyReports),
    orderBy("submittedAt", "desc")
  );

  const snapshot = await getDocs(q);

  return snapshot.docs.map((docSnap) =>
    mapReport(docSnap.id, docSnap.data())
  );
}

export async function getDailyReportsByStaff(
  staffId: string
) {
  const q = query(
    collection(db, COLLECTIONS.dailyReports),
    where("staffId", "==", staffId),
    orderBy("submittedAt", "desc")
  );

  const snapshot = await getDocs(q);

  return snapshot.docs.map((docSnap) =>
    mapReport(docSnap.id, docSnap.data())
  );
}

export async function getTodayReport(
  staffId: string
) {
  const today = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Kolkata",
}).format(new Date());

  const q = query(
    collection(db, COLLECTIONS.dailyReports),
    where("staffId", "==", staffId),
    where("reportDate", "==", today)
  );

  const snapshot = await getDocs(q);

  if (snapshot.empty) return null;

  return mapReport(
    snapshot.docs[0].id,
    snapshot.docs[0].data()
  );
}

export async function updateDailyReport(
  id: string,
  data: Partial<CreateDailyReport>
) {
  await updateDoc(
    doc(db, COLLECTIONS.dailyReports, id),
    {
      ...data,
    }
  );
}

export async function deleteDailyReport(
  id: string
) {
  await deleteDoc(
    doc(db, COLLECTIONS.dailyReports, id)
  );
}
