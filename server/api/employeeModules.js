import express from "express";
import { auth, firestore } from "../firebaseAdmin.js";
import { Timestamp } from "firebase-admin/firestore";
import { can } from "../../shared/aeisPermissions.js";
import { isCalendarDate, validateLeaveApplication } from "../../shared/leaveValidation.js";
import { attendanceDisplayState, parseDeadlineMinutes, summarizeAttendanceRegister } from "../../shared/attendanceRegister.js";
import { resolvePrincipal } from "../utils/authorization.js";

const router = express.Router();
const employeeRoles = new Set(["ADMIN", "HR", "FINANCE", "MARKETING", "TECH", "OPERATIONS", "STAFF"]);
const isManager = (role) => role === "ADMIN" || role === "HR";
const allowedModules = new Set(["attendance", "attendanceCorrectionRequests", "leaveRequests", "employeeTasks", "dailyReports", "employeeQueries", "customerQueries", "employeeDocuments", "announcements", "performanceReviews", "payroll", "auditLogs"]);
const permittedHrActivity = (action) => /^(employee_(created|edited|deactivated)|attendance_|leave_|task_|daily_report_|employee_query_|customer_query_|employee_document_|announcement_)/i.test(String(action || ""));

router.use(async (req, res, next) => {
  try {
    const header = req.header("Authorization");
    if (!header?.startsWith("Bearer ")) return res.status(401).json({ success: false, message: "Authentication is required." });
    req.firebaseUser = await auth.verifyIdToken(header.slice(7), true);
    req.principal = await resolvePrincipal(req.firebaseUser.uid);
    if (req.principal.data?.mustChangePassword === true) return res.status(403).json({ success: false, code: "PASSWORD_CHANGE_REQUIRED", message: "Change your temporary password before accessing employee features." });
    if (!employeeRoles.has(req.principal.role) && !(req.principal.role === "CUSTOMER" && (req.path.startsWith("/customerQueries") || req.path.startsWith("/customerDailyReports")))) return res.status(403).json({ success: false, message: "An active account is required." });
    return next();
  } catch (error) {
    console.error("Employee module authentication failed:", error);
    return res.status(401).json({ success: false, message: "Employee access could not be verified." });
  }
});

function employeeId(req) {
  return req.principal.data?.employeeId || req.principal.data?.staffId || null;
}

async function findEmployeeByPermanentId(value) {
  const requestedId = String(value || "").trim();
  if (!requestedId) return null;
  const [employees, staff] = await Promise.all([firestore.collection("employees").get(), firestore.collection("staff").get()]);
  for (const doc of [...employees.docs, ...staff.docs]) {
    const data = doc.data();
    if (String(data.employeeId || data.staffId || "").trim() !== requestedId) continue;
    const uid = data.firebaseUid || data.uid || (doc.id.length > 20 ? doc.id : null);
    if (uid) return { uid, employeeId: data.employeeId || data.staffId || requestedId, data };
  }
  return null;
}

async function logEmployeeActivity(req, action, targetId, targetEmployeeId = employeeId(req)) {
  return firestore.collection("auditLogs").add({ actorUid: req.firebaseUser.uid, actorRole: req.principal.role.toLowerCase(), action, targetId, employeeId: targetEmployeeId || null, createdAt: Timestamp.now() });
}

function canReadOwn(module, req, data) {
  const ownsRecord = data.uid === req.firebaseUser.uid || (module === "dailyReports" && !data.uid && data.staffId === req.firebaseUser.uid);
  if (!ownsRecord) return false;
  const permission = {
    attendance: "attendanceOwn", attendanceCorrectionRequests: "attendanceOwn", leaveRequests: "leaveApply",
    employeeTasks: "tasksOwn", dailyReports: "workReportsOwn", employeeQueries: "queriesSubmit",
    employeeDocuments: "documentsOwn", announcements: "announcementsRead", performanceReviews: "performanceManage",
  }[module];
  return permission ? can(req.principal.role, permission) : false;
}

function canReadModule(module, req, data) {
  const role = req.principal.role;
  if (module === "attendance") return can(role, "attendanceManage") || canReadOwn(module, req, data);
  if (module === "attendanceCorrectionRequests") return can(role, "attendanceManage") || canReadOwn(module, req, data);
  if (module === "leaveRequests") return can(role, "leaveManage") || canReadOwn(module, req, data);
  if (module === "employeeTasks") return can(role, "tasksAssign") || (can(role, "tasksOwn") && Array.isArray(data.assigneeUids) && data.assigneeUids.includes(req.firebaseUser.uid));
  if (module === "dailyReports") return role === "ADMIN" || (role === "STAFF" && canReadOwn(module, req, data));
  if (module === "employeeQueries") return can(role, "queriesManage") || canReadOwn(module, req, data);
  if (module === "customerQueries") return can(role, "queriesManage") || (role === "CUSTOMER" && data.customerUid === req.firebaseUser.uid);
  if (module === "employeeDocuments") return can(role, "documentsManage") || canReadOwn(module, req, data);
  if (module === "announcements") return can(role, "announcementsRead");
  if (module === "performanceReviews") return can(role, "performanceManage") || (data.employeeUid === req.firebaseUser.uid && data.employeeVisible === true);
  if (module === "payroll") return can(role, "financeRead");
  if (module === "auditLogs") {
    const action = String(data.action || "");
    const financial = /^(payment|invoice|receipt|payroll|refund)/i.test(action);
    return (can(role, "auditRead") && permittedHrActivity(action)) || (can(role, "financeAuditRead") && financial);
  }
  return false;
}

// Customer reports use a separate collection so customer updates can never be
// returned by the employee dailyReports endpoint.
router.get("/customerDailyReports", async (req, res) => {
  try {
    const manager = isManager(req.principal.role);
    if (!manager && req.principal.role !== "CUSTOMER") return res.status(403).json({ success: false, message: "Customer reports are not available to this account." });
    const snapshot = await firestore.collection("customerDailyReports").get();
    const records = snapshot.docs
      .filter((doc) => manager || doc.data().customerUid === req.firebaseUser.uid)
      .map((doc) => ({ id: doc.id, ...doc.data() }))
      .sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
    return res.json({ success: true, records });
  } catch (error) {
    console.error("Customer report read failed:", error);
    return res.status(500).json({ success: false, message: "Customer reports could not be loaded." });
  }
});

router.post("/customerDailyReports", async (req, res) => {
  try {
    if (req.principal.role !== "CUSTOMER") return res.status(403).json({ success: false, message: "Only a signed-in customer can submit a customer report." });
    const projectId = String(req.body?.projectId || "").trim();
    const description = String(req.body?.description || "").trim();
    if (!projectId || description.length < 10 || description.length > 5000) return res.status(400).json({ success: false, message: "Select a project and enter an update between 10 and 5000 characters." });
    const customerId = String(req.principal.data?.customerId || "");
    if (!customerId) return res.status(403).json({ success: false, message: "A linked customer account is required." });
    const projectSnap = await firestore.collection("projects").doc(projectId).get();
    if (!projectSnap.exists || String(projectSnap.data().customerId || "") !== customerId) return res.status(404).json({ success: false, message: "That project is not available to this account." });
    const now = Timestamp.now();
    const ref = await firestore.collection("customerDailyReports").add({ customerUid: req.firebaseUser.uid, customerId, projectId, projectTitle: String(projectSnap.data().title || projectSnap.data().projectName || "Project").slice(0, 200), description, status: "submitted", createdAt: now, updatedAt: now });
    return res.status(201).json({ success: true, id: ref.id });
  } catch (error) {
    console.error("Customer report submission failed:", error);
    return res.status(500).json({ success: false, message: "Could not submit your project update." });
  }
});

function dateInZone(value, timeZone) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(value);
  const get = (type) => parts.find((part) => part.type === type)?.value || "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

function isActiveEmployee(data = {}) {
  return data.active !== false && data.isActive !== false && !["inactive", "disabled", "terminated", "archived", "suspended", "separated", "deleted"].includes(String(data.status || data.accountStatus || "active").trim().toLowerCase());
}

router.get("/attendance/register/:date", async (req, res) => {
  try {
    if (!can(req.principal.role, "attendanceManage")) return res.status(403).json({ success: false, message: "Only HR or Admin can view the staff attendance register." });
    const selectedDate = String(req.params.date || "");
    if (!isCalendarDate(selectedDate)) return res.status(400).json({ success: false, message: "Select a valid calendar date." });

    const [employees, staff, attendance, leaves, policySnapshot] = await Promise.all([
      firestore.collection("employees").get(),
      firestore.collection("staff").get(),
      firestore.collection("attendance").get(),
      firestore.collection("leaveRequests").get(),
      firestore.collection("settings").doc("attendancePolicy").get(),
    ]);
    const policy = policySnapshot.exists ? policySnapshot.data() : {};
    const timeZone = String(policy.timeZone || process.env.AEIS_ATTENDANCE_TIME_ZONE || "Asia/Kolkata");
    const configuredDeadline = String(policy.checkInDeadline || process.env.AEIS_ATTENDANCE_DEADLINE || "");
    const deadlineMinutes = parseDeadlineMinutes(configuredDeadline);
    const deadlineConfigured = deadlineMinutes !== null;
    const safeTimeZone = (() => { try { new Intl.DateTimeFormat("en-US", { timeZone }).format(new Date()); return timeZone; } catch { return "Asia/Kolkata"; } })();
    const now = new Date();
    const today = dateInZone(now, safeTimeZone);
    const timeParts = new Intl.DateTimeFormat("en-GB", { timeZone: safeTimeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now);
    const currentMinutes = Number(timeParts.find((part) => part.type === "hour")?.value || 0) * 60 + Number(timeParts.find((part) => part.type === "minute")?.value || 0);

    const profiles = new Map();
    for (const document of [...staff.docs, ...employees.docs]) {
      const data = document.data();
      const key = data.firebaseUid || data.uid || data.employeeId || data.staffId || document.id;
      if (!profiles.has(key)) profiles.set(key, { ...data, firebaseUid: data.firebaseUid || data.uid || null });
    }
    const activeProfiles = [...profiles.values()].filter(isActiveEmployee);
    const attendanceByUid = new Map();
    for (const document of attendance.docs) {
      const data = document.data();
      const recordDate = String(data.date || (data.checkInAt ? dateInZone(data.checkInAt.toDate?.() || new Date(data.checkInAt), safeTimeZone) : "")).slice(0, 10);
      if (recordDate !== selectedDate || !data.uid) continue;
      const existing = attendanceByUid.get(data.uid);
      if (!existing || (data.updatedAt?.toMillis?.() || 0) >= (existing.updatedAt?.toMillis?.() || 0)) attendanceByUid.set(data.uid, data);
    }
    const onLeave = new Set(leaves.docs.map((document) => document.data()).filter((leave) => String(leave.status || "").toLowerCase() === "approved" && selectedDate >= String(leave.startDate || "") && selectedDate <= String(leave.endDate || "")).map((leave) => leave.uid).filter(Boolean));

    const records = activeProfiles.map((profile) => {
      const uid = profile.firebaseUid;
      const attendanceRecord = uid ? attendanceByUid.get(uid) : null;
      const checkInTime = attendanceRecord?.checkInAt || null;
      const checkOutTime = attendanceRecord?.checkOutAt || null;
      const state = attendanceDisplayState({ hasCheckedIn: Boolean(checkInTime), hasCheckedOut: Boolean(checkOutTime), selectedDate, today, nowMinutes: currentMinutes, deadlineMinutes, deadlineConfigured, onApprovedLeave: Boolean(uid && onLeave.has(uid)) });
      return {
        employeeId: String(profile.employeeId || profile.staffId || ""),
        employeeName: String(profile.fullName || profile.name || profile.displayName || "Employee"),
        department: String(profile.department || "—"),
        attendanceStatus: state.attendanceStatus,
        workingStatus: state.workingStatus,
        checkInTime,
        checkOutTime,
      };
    }).sort((a, b) => a.employeeName.localeCompare(b.employeeName));
    return res.json({ success: true, date: selectedDate, deadlineConfigured, checkInDeadline: deadlineConfigured ? configuredDeadline : null, timeZone: safeTimeZone, summary: summarizeAttendanceRegister(records), records });
  } catch (error) {
    console.error("Attendance register load failed:", error);
    return res.status(500).json({ success: false, message: "The attendance register could not be loaded." });
  }
});

router.get("/:module", async (req, res) => {
  const module = req.params.module;
  if (!allowedModules.has(module)) return res.status(404).json({ success: false, message: "Module not found." });
  if (module === "dailyReports" && !["ADMIN", "STAFF"].includes(req.principal.role)) return res.json({ success: true, records: [] });
  try {
    const snapshot = await firestore.collection(module).get();
    const records = snapshot.docs.filter((item) => canReadModule(module, req, item.data()) && (module !== "announcements" || item.data().active !== false || isManager(req.principal.role))).map((item) => ({ id: item.id, ...item.data() }));
    if (module === "auditLogs" && isManager(req.principal.role)) {
      const activity = await firestore.collection("activityLogs").get();
      records.push(...activity.docs.filter((item) => permittedHrActivity(item.data().action)).map((item) => ({ id: item.id, ...item.data() })));
    }
    if (isManager(req.principal.role) && ["attendance", "attendanceCorrectionRequests", "leaveRequests", "dailyReports", "employeeQueries", "employeeDocuments", "employeeTasks", "performanceReviews"].includes(module)) {
      const [employees, staff] = await Promise.all([firestore.collection("employees").get(), firestore.collection("staff").get()]);
      const profiles = new Map();
      for (const doc of [...employees.docs, ...staff.docs]) {
        const data = doc.data();
        const uid = data.firebaseUid || data.uid;
        if (uid) profiles.set(uid, { employeeName: data.fullName || data.name || data.displayName || "", employeeId: data.employeeId || data.staffId || "", department: data.department || "" });
      }
      for (const record of records) {
        const uids = [record.uid, record.employeeUid, ...(Array.isArray(record.assigneeUids) ? record.assigneeUids : [])].filter(Boolean);
        const related = uids.map((uid) => profiles.get(uid)).filter(Boolean);
        if (related.length) Object.assign(record, { employeeName: related.map((profile) => profile.employeeName).filter(Boolean).join(", "), employeeId: related.map((profile) => profile.employeeId).filter(Boolean).join(", "), department: related.map((profile) => profile.department).filter(Boolean).join(", ") });
      }
    }
    records.sort((a, b) => String(b.createdAt || b.date || "").localeCompare(String(a.createdAt || a.date || "")));
    return res.json({ success: true, records });
  } catch (error) {
    console.error(`Employee module read failed (${module}):`, error);
    return res.status(500).json({ success: false, message: "Records could not be loaded." });
  }
});

router.post("/attendance/check-in", async (req, res) => {
  try {
    const date = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
    const ref = firestore.collection("attendance").doc(`${req.firebaseUser.uid}_${date}`);
    const now = Timestamp.now();
    const result = await firestore.runTransaction(async (tx) => {
      const snapshot = await tx.get(ref);
      if (snapshot.exists && snapshot.data().checkInAt) return false;
      tx.set(ref, { uid: req.firebaseUser.uid, employeeId: employeeId(req), date, status: "present", checkInAt: now, checkOutAt: null, updatedAt: now }, { merge: true });
      return true;
    });
    if (!result) return res.status(409).json({ success: false, message: "You have already checked in today." });
    await logEmployeeActivity(req, "attendance_check_in", `${req.firebaseUser.uid}_${date}`);
    return res.status(201).json({ success: true });
  } catch (error) { console.error(error); return res.status(500).json({ success: false, message: "Could not check in." }); }
});

router.post("/attendance/check-out", async (req, res) => {
  try {
    const date = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
    const ref = firestore.collection("attendance").doc(`${req.firebaseUser.uid}_${date}`);
    const now = Timestamp.now();
    const result = await firestore.runTransaction(async (tx) => {
      const snapshot = await tx.get(ref);
      if (!snapshot.exists || !snapshot.data().checkInAt || snapshot.data().checkOutAt) return false;
      tx.update(ref, { checkOutAt: now, updatedAt: now });
      return true;
    });
    if (!result) return res.status(409).json({ success: false, message: "Check in first, or you have already checked out." });
    await logEmployeeActivity(req, "attendance_check_out", `${req.firebaseUser.uid}_${date}`);
    return res.json({ success: true });
  } catch (error) { console.error(error); return res.status(500).json({ success: false, message: "Could not check out." }); }
});

router.post("/attendanceCorrectionRequests", async (req, res) => {
  try {
    if (!can(req.principal.role, "attendanceOwn")) return res.status(403).json({ success: false, message: "Attendance correction requests are not available to this account." });
    const date = String(req.body?.date || "");
    const reason = String(req.body?.reason || "").trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || reason.length < 5 || reason.length > 1000) return res.status(400).json({ success: false, message: "Enter a date and a short correction reason." });
    const ref = await firestore.collection("attendanceCorrectionRequests").add({ uid: req.firebaseUser.uid, employeeId: employeeId(req), date, reason, status: "pending", createdAt: Timestamp.now() });
    return res.status(201).json({ success: true, id: ref.id });
  } catch (error) { console.error(error); return res.status(500).json({ success: false, message: "Could not submit the correction request." }); }
});

router.patch("/attendanceCorrectionRequests/:id", async (req, res) => {
  try {
    if (!can(req.principal.role, "attendanceManage")) return res.status(403).json({ success: false, message: "Only HR or Admin can review attendance corrections." });
    const decision = String(req.body?.status || "").toLowerCase();
    if (!["approved", "rejected"].includes(decision)) return res.status(400).json({ success: false, message: "Choose approved or rejected." });
    const requestRef = firestore.collection("attendanceCorrectionRequests").doc(req.params.id);
    const requestSnapshot = await requestRef.get();
    if (!requestSnapshot.exists) return res.status(404).json({ success: false, message: "Correction request not found." });
    const correction = requestSnapshot.data();
    if (correction.status !== "pending") return res.status(409).json({ success: false, message: "This correction request has already been reviewed." });
    const now = Timestamp.now();
    if (decision === "approved") {
      const status = ["present", "absent", "late", "on_leave"].includes(req.body?.attendanceStatus) ? req.body.attendanceStatus : "present";
      const attendanceRef = firestore.collection("attendance").doc(`${correction.uid}_${correction.date}`);
      await firestore.runTransaction(async (transaction) => {
        const currentRequest = await transaction.get(requestRef);
        if (!currentRequest.exists || currentRequest.data().status !== "pending") throw new Error("This correction request has already been reviewed.");
        transaction.set(attendanceRef, { uid: correction.uid, employeeId: correction.employeeId || null, date: correction.date, status, correctionNote: correction.reason, correctedBy: req.firebaseUser.uid, correctedAt: now, updatedAt: now }, { merge: true });
        transaction.update(requestRef, { status: "approved", reviewedBy: req.firebaseUser.uid, reviewedAt: now, updatedAt: now, attendanceStatus: status });
      });
    } else {
      await requestRef.update({ status: "rejected", reviewedBy: req.firebaseUser.uid, reviewedAt: now, updatedAt: now, response: String(req.body?.response || "").slice(0, 1000) });
    }
    await firestore.collection("auditLogs").add({ actorUid: req.firebaseUser.uid, actorRole: req.principal.role.toLowerCase(), action: `attendance_correction_${decision}`, targetId: requestRef.id, employeeId: correction.employeeId || null, createdAt: now });
    return res.json({ success: true });
  } catch (error) { console.error(error); return res.status(409).json({ success: false, message: error.message || "Could not review the correction request." }); }
});

router.post("/leaveRequests", async (req, res) => {
  try {
    if (!can(req.principal.role, "leaveApply")) return res.status(403).json({ success: false, message: "Leave applications are not available to this account." });
    const { values, fieldErrors } = validateLeaveApplication(req.body);
    if (Object.keys(fieldErrors).length) return res.status(400).json({ success: false, message: Object.values(fieldErrors)[0], fieldErrors });
    const { startDate, endDate, reason, leaveType } = values;
    const ref = await firestore.collection("leaveRequests").add({ uid: req.firebaseUser.uid, employeeId: employeeId(req), leaveType, startDate, endDate, reason, status: "pending", createdAt: Timestamp.now(), updatedAt: Timestamp.now() });
    await logEmployeeActivity(req, "leave_submitted", ref.id);
    return res.status(201).json({ success: true, id: ref.id });
  } catch (error) { console.error(error); return res.status(500).json({ success: false, message: "Could not submit your leave request." }); }
});

router.patch("/leaveRequests/:id", async (req, res) => {
  try {
    if (!can(req.principal.role, "leaveManage")) return res.status(403).json({ success: false, message: "Only HR or Admin can review leave requests." });
    const status = String(req.body?.status || "").toLowerCase();
    if (!["approved", "rejected"].includes(status)) return res.status(400).json({ success: false, message: "Choose approved or rejected." });
    const ref = firestore.collection("leaveRequests").doc(req.params.id);
    const snapshot = await ref.get();
    if (!snapshot.exists) return res.status(404).json({ success: false, message: "Leave request not found." });
    await ref.update({ status, reviewedBy: req.firebaseUser.uid, reviewedAt: Timestamp.now(), response: String(req.body?.response || "").slice(0, 1000), updatedAt: Timestamp.now() });
    await firestore.collection("auditLogs").add({ actorUid: req.firebaseUser.uid, actorRole: req.principal.role.toLowerCase(), action: `leave_${status}`, targetId: ref.id, employeeId: snapshot.data().employeeId, createdAt: Timestamp.now() });
    return res.json({ success: true });
  } catch (error) { console.error(error); return res.status(500).json({ success: false, message: "Could not review the leave request." }); }
});

router.post("/employeeTasks", async (req, res) => {
  try {
    if (!can(req.principal.role, "tasksAssign")) return res.status(403).json({ success: false, message: "Only HR or Admin can assign tasks." });
    const title = String(req.body?.title || "").trim();
    const assigneeEmployeeIds = Array.isArray(req.body?.assigneeEmployeeIds) ? [...new Set(req.body.assigneeEmployeeIds.map(String))].slice(0, 100) : [];
    const assigneeUids = [];
    const employeeIdByUid = {};
    for (const permanentId of assigneeEmployeeIds) {
      const profile = await findEmployeeByPermanentId(permanentId);
      if (profile && profile.data.active !== false && profile.data.isActive !== false) {
        assigneeUids.push(profile.uid);
        employeeIdByUid[profile.uid] = profile.employeeId;
      }
    }
    if (title.length < 3 || title.length > 160 || !assigneeUids.length) return res.status(400).json({ success: false, message: "Enter a task title and at least one assignee." });
    const ref = await firestore.collection("employeeTasks").add({ title, description: String(req.body?.description || "").slice(0, 4000), deadline: String(req.body?.deadline || ""), priority: ["low", "normal", "high"].includes(req.body?.priority) ? req.body.priority : "normal", status: "open", progress: 0, assigneeUids, assigneeEmployeeIds: Object.values(employeeIdByUid), assignedBy: req.firebaseUser.uid, createdAt: Timestamp.now(), updatedAt: Timestamp.now() });
    await firestore.collection("auditLogs").add({ actorUid: req.firebaseUser.uid, actorRole: req.principal.role.toLowerCase(), action: "task_assigned", targetId: ref.id, createdAt: Timestamp.now() });
    return res.status(201).json({ success: true, id: ref.id });
  } catch (error) { console.error(error); return res.status(500).json({ success: false, message: "Could not create the task." }); }
});

router.patch("/employeeTasks/:id", async (req, res) => {
  try {
    const ref = firestore.collection("employeeTasks").doc(req.params.id);
    const snapshot = await ref.get();
    if (!snapshot.exists) return res.status(404).json({ success: false, message: "Task not found." });
    const manager = can(req.principal.role, "tasksAssign");
    if (!manager && (!can(req.principal.role, "tasksOwn") || !snapshot.data().assigneeUids?.includes(req.firebaseUser.uid))) return res.status(403).json({ success: false, message: "This task is not assigned to you." });
    const status = String(req.body?.status || "");
    if (!manager && !["open", "in_progress", "completed"].includes(status)) return res.status(400).json({ success: false, message: "Invalid task status." });
    const update = manager ? { ...(req.body.title !== undefined ? { title: String(req.body.title).slice(0, 160) } : {}), ...(req.body.description !== undefined ? { description: String(req.body.description).slice(0, 4000) } : {}), ...(req.body.deadline !== undefined ? { deadline: String(req.body.deadline) } : {}), ...(req.body.priority !== undefined ? { priority: req.body.priority } : {}), ...(req.body.status !== undefined ? { status } : {}) } : { status, progress: status === "completed" ? 100 : Math.max(0, Math.min(99, Number(req.body?.progress || 0))) };
    await ref.update({ ...update, updatedAt: Timestamp.now() });
    await firestore.collection("auditLogs").add({ actorUid: req.firebaseUser.uid, actorRole: req.principal.role.toLowerCase(), action: manager ? "task_updated" : "task_status_changed", targetId: ref.id, createdAt: Timestamp.now() });
    return res.json({ success: true });
  } catch (error) { console.error(error); return res.status(500).json({ success: false, message: "Could not update this task." }); }
});

router.post("/dailyReports", async (req, res) => {
  try {
    if (!can(req.principal.role, "workReportsOwn")) return res.status(403).json({ success: false, message: "Work reports are not available to this account." });
    const description = String(req.body?.description || req.body?.work || "").trim();
    if (description.length < 10 || description.length > 5000) return res.status(400).json({ success: false, message: "Enter a work description between 10 and 5000 characters." });
    const hoursWorked = req.body?.hoursWorked === undefined ? null : Number(req.body.hoursWorked);
    if (hoursWorked !== null && (!Number.isFinite(hoursWorked) || hoursWorked < 0 || hoursWorked > 24)) return res.status(400).json({ success: false, message: "Hours worked must be between 0 and 24." });
    const workStatus = String(req.body?.workStatus || req.body?.status || "").trim();
    if (workStatus && !["Completed", "In Progress", "Pending"].includes(workStatus)) return res.status(400).json({ success: false, message: "Choose a valid work status." });
    const reportDate = dateInZone(new Date(), "Asia/Kolkata");
    const collection = firestore.collection("dailyReports");
    const priorReports = await collection.where("uid", "==", req.firebaseUser.uid).get();
    const alreadySubmitted = priorReports.docs.find((item) => String(item.data().reportDate || "") === reportDate);
    if (alreadySubmitted) return res.status(409).json({ success: false, code: "REPORT_ALREADY_SUBMITTED", message: "You have already submitted today's report." });
    const ref = collection.doc(`${req.firebaseUser.uid}_${reportDate}`);
    const now = Timestamp.now();
    const created = await firestore.runTransaction(async (tx) => {
      const existing = await tx.get(ref);
      if (existing.exists) return false;
      tx.create(ref, { uid: req.firebaseUser.uid, employeeId: employeeId(req), description, work: description, hoursWorked, workStatus: workStatus || "Completed", achievement: String(req.body?.achievement || "").slice(0, 3000), completedTasks: String(req.body?.completedTasks || req.body?.achievement || "").slice(0, 3000), pendingTasks: String(req.body?.pendingTasks || req.body?.tomorrowPlan || "").slice(0, 3000), tomorrowPlan: String(req.body?.tomorrowPlan || "").slice(0, 3000), problems: String(req.body?.problems || "").slice(0, 3000), challenges: String(req.body?.challenges || req.body?.problems || "").slice(0, 3000), attachmentPaths: [], status: workStatus || "Completed", submissionStatus: "submitted", reportDate, createdAt: now, submittedAt: now });
      return true;
    });
    if (!created) return res.status(409).json({ success: false, code: "REPORT_ALREADY_SUBMITTED", message: "You have already submitted today's report." });
    const id = ref.id;
    await logEmployeeActivity(req, "daily_report_submitted", id);
    return res.status(201).json({ success: true, id });
  } catch (error) { console.error(error); return res.status(500).json({ success: false, message: "Could not submit your daily report." }); }
});

router.patch("/dailyReports/:id", async (req, res) => {
  try {
    if (!can(req.principal.role, "workReportsRead")) return res.status(403).json({ success: false, message: "Only Admin can review employee reports." });
    const ref = firestore.collection("dailyReports").doc(req.params.id);
    const snapshot = await ref.get();
    if (!snapshot.exists) return res.status(404).json({ success: false, message: "Daily report not found." });
    const reviewRemarks = String(req.body?.reviewRemarks || "").trim().slice(0, 2000);
    if (!reviewRemarks) return res.status(400).json({ success: false, message: "Enter review remarks." });
    const now = Timestamp.now();
    await ref.update({ reviewRemarks, reviewedBy: req.firebaseUser.uid, reviewedAt: now, updatedAt: now });
    await firestore.collection("auditLogs").add({ actorUid: req.firebaseUser.uid, actorRole: req.principal.role.toLowerCase(), action: "daily_report_reviewed", targetId: ref.id, employeeId: snapshot.data().employeeId || null, createdAt: now });
    return res.json({ success: true });
  } catch (error) { console.error(error); return res.status(500).json({ success: false, message: "Could not save the report review." }); }
});

router.post("/employeeQueries", async (req, res) => {
  try {
    if (!can(req.principal.role, "queriesSubmit")) return res.status(403).json({ success: false, message: "Queries are not available to this account." });
    const subject = String(req.body?.subject || "").trim();
    const description = String(req.body?.description || "").trim();
    if (subject.length < 3 || subject.length > 160 || description.length < 10 || description.length > 4000) return res.status(400).json({ success: false, message: "Enter a subject and a query description." });
    const ref = await firestore.collection("employeeQueries").add({ uid: req.firebaseUser.uid, employeeId: employeeId(req), subject, description, category: String(req.body?.category || "general").slice(0, 80), status: "open", responses: [], createdAt: Timestamp.now(), updatedAt: Timestamp.now() });
    await logEmployeeActivity(req, "employee_query_submitted", ref.id);
    return res.status(201).json({ success: true, id: ref.id });
  } catch (error) { console.error(error); return res.status(500).json({ success: false, message: "Could not submit your query." }); }
});

router.post("/customerQueries", async (req, res) => {
  try {
    if (req.principal.role !== "CUSTOMER") return res.status(403).json({ success: false, message: "Only a signed-in customer can submit a customer query." });
    const subject = String(req.body?.subject || "").trim();
    const description = String(req.body?.description || "").trim();
    if (subject.length < 3 || subject.length > 160 || description.length < 10 || description.length > 4000) return res.status(400).json({ success: false, message: "Enter a subject and query description." });
    const ref = await firestore.collection("customerQueries").add({ customerUid: req.firebaseUser.uid, customerId: req.principal.data?.customerId || "", subject, description, category: String(req.body?.category || "general").slice(0, 80), status: "open", responses: [], createdAt: Timestamp.now(), updatedAt: Timestamp.now() });
    return res.status(201).json({ success: true, id: ref.id });
  } catch (error) { console.error(error); return res.status(500).json({ success: false, message: "Could not submit your query." }); }
});

router.patch("/customerQueries/:id", async (req, res) => {
  try {
    if (!can(req.principal.role, "queriesManage")) return res.status(403).json({ success: false, message: "Only HR or Admin can manage customer queries." });
    const ref = firestore.collection("customerQueries").doc(req.params.id);
    const snapshot = await ref.get();
    if (!snapshot.exists) return res.status(404).json({ success: false, message: "Customer query not found." });
    const status = ["open", "in_progress", "resolved"].includes(req.body?.status) ? req.body.status : snapshot.data().status;
    const response = String(req.body?.response || "").trim();
    const responses = [...(Array.isArray(snapshot.data().responses) ? snapshot.data().responses : []), ...(response ? [{ uid: req.firebaseUser.uid, body: response.slice(0, 3000), createdAt: Timestamp.now() }] : [])];
    await ref.update({ status, responses, assignedHrUid: req.body?.assignedHrUid || req.firebaseUser.uid, updatedAt: Timestamp.now() });
    await firestore.collection("auditLogs").add({ actorUid: req.firebaseUser.uid, actorRole: req.principal.role.toLowerCase(), action: "customer_query_updated", targetId: ref.id, createdAt: Timestamp.now() });
    return res.json({ success: true });
  } catch (error) { console.error(error); return res.status(500).json({ success: false, message: "Could not update this query." }); }
});

router.patch("/employeeQueries/:id", async (req, res) => {
  try {
    if (!can(req.principal.role, "queriesManage")) return res.status(403).json({ success: false, message: "Only HR or Admin can manage employee queries." });
    const ref = firestore.collection("employeeQueries").doc(req.params.id);
    const snapshot = await ref.get();
    if (!snapshot.exists) return res.status(404).json({ success: false, message: "Query not found." });
    const status = ["open", "in_progress", "resolved"].includes(req.body?.status) ? req.body.status : snapshot.data().status;
    const response = String(req.body?.response || "").trim();
    const responses = [...(Array.isArray(snapshot.data().responses) ? snapshot.data().responses : []), ...(response ? [{ uid: req.firebaseUser.uid, body: response.slice(0, 3000), createdAt: Timestamp.now() }] : [])];
    await ref.update({ status, responses, assignedHrUid: req.body?.assignedHrUid || req.firebaseUser.uid, updatedAt: Timestamp.now() });
    await firestore.collection("auditLogs").add({ actorUid: req.firebaseUser.uid, actorRole: req.principal.role.toLowerCase(), action: "employee_query_updated", targetId: ref.id, createdAt: Timestamp.now() });
    return res.json({ success: true });
  } catch (error) { console.error(error); return res.status(500).json({ success: false, message: "Could not update this query." }); }
});

router.post("/announcements", async (req, res) => {
  try {
    if (!can(req.principal.role, "announcementsWrite")) return res.status(403).json({ success: false, message: "Only HR or Admin can publish announcements." });
    const title = String(req.body?.title || "").trim();
    const body = String(req.body?.body || "").trim();
    if (title.length < 3 || title.length > 160 || body.length < 5 || body.length > 5000) return res.status(400).json({ success: false, message: "Enter a title and announcement text." });
    const ref = await firestore.collection("announcements").add({ title, body, audience: "employees", publishedBy: req.firebaseUser.uid, createdAt: Timestamp.now(), updatedAt: Timestamp.now(), active: true });
    await logEmployeeActivity(req, "announcement_published", ref.id);
    return res.status(201).json({ success: true, id: ref.id });
  } catch (error) { console.error(error); return res.status(500).json({ success: false, message: "Could not publish the announcement." }); }
});

router.patch("/announcements/:id", async (req, res) => {
  try {
    if (!can(req.principal.role, "announcementsWrite")) return res.status(403).json({ success: false, message: "Only HR or Admin can edit announcements." });
    const ref = firestore.collection("announcements").doc(req.params.id);
    const snapshot = await ref.get();
    if (!snapshot.exists) return res.status(404).json({ success: false, message: "Announcement not found." });
    const title = req.body?.title === undefined ? snapshot.data().title : String(req.body.title).trim();
    const body = req.body?.body === undefined ? snapshot.data().body : String(req.body.body).trim();
    if (String(title).length < 3 || String(title).length > 160 || String(body).length < 5 || String(body).length > 5000) return res.status(400).json({ success: false, message: "Enter a title and announcement text." });
    await ref.update({ title, body, ...(req.body?.active !== undefined ? { active: req.body.active === true } : {}), updatedBy: req.firebaseUser.uid, updatedAt: Timestamp.now() });
    await firestore.collection("auditLogs").add({ actorUid: req.firebaseUser.uid, actorRole: req.principal.role.toLowerCase(), action: "announcement_updated", targetId: ref.id, createdAt: Timestamp.now() });
    return res.json({ success: true });
  } catch (error) { console.error(error); return res.status(500).json({ success: false, message: "Could not update this announcement." }); }
});

router.post("/employeeDocuments", async (req, res) => {
  try {
    if (!can(req.principal.role, "documentsOwn")) return res.status(403).json({ success: false, message: "Employee documents are not available to this account." });
    const storagePath = String(req.body?.storagePath || "");
    const name = String(req.body?.name || "").trim();
    const requestedEmployeeId = isManager(req.principal.role) ? String(req.body?.employeeId || "").trim() : "";
    const delegatedProfile = requestedEmployeeId ? await findEmployeeByPermanentId(requestedEmployeeId) : null;
    if (requestedEmployeeId && !delegatedProfile) return res.status(404).json({ success: false, message: "The employee Staff ID could not be found." });
    const targetUid = delegatedProfile?.uid || req.firebaseUser.uid;
    const targetEmployeeId = delegatedProfile?.employeeId || employeeId(req);
    const storageIdentifier = delegatedProfile ? targetEmployeeId : req.firebaseUser.uid;
    if (!storagePath.startsWith(`employee-documents/${storageIdentifier}/`) || name.length < 1 || name.length > 200) return res.status(400).json({ success: false, message: "Use the employee's private document folder and a valid name." });
    const ref = await firestore.collection("employeeDocuments").add({ uid: targetUid, employeeId: targetEmployeeId, uploadedBy: req.firebaseUser.uid, name, category: String(req.body?.category || "other").slice(0, 80), storagePath, createdAt: Timestamp.now() });
    await firestore.collection("auditLogs").add({ actorUid: req.firebaseUser.uid, actorRole: req.principal.role.toLowerCase(), action: "employee_document_uploaded", targetId: ref.id, createdAt: Timestamp.now() });
    return res.status(201).json({ success: true, id: ref.id });
  } catch (error) { console.error(error); return res.status(500).json({ success: false, message: "Could not save the document record." }); }
});

router.post("/performanceReviews", async (req, res) => {
  try {
    if (!can(req.principal.role, "performanceManage")) return res.status(403).json({ success: false, message: "Only HR or Admin can create performance reviews." });
    const targetProfile = await findEmployeeByPermanentId(req.body?.employeeId);
    const employeeUid = targetProfile?.uid || "";
    const notes = String(req.body?.notes || "").trim();
    if (!employeeUid || notes.length < 5 || notes.length > 4000) return res.status(400).json({ success: false, message: "Choose an employee and enter review notes." });
    const ref = await firestore.collection("performanceReviews").add({ employeeUid, employeeId: targetProfile.employeeId, employeeVisible: req.body?.employeeVisible === true, rating: Math.max(1, Math.min(5, Number(req.body?.rating || 3))), notes, createdBy: req.firebaseUser.uid, createdAt: Timestamp.now() });
    return res.status(201).json({ success: true, id: ref.id });
  } catch (error) { console.error(error); return res.status(500).json({ success: false, message: "Could not create the performance review." }); }
});

router.post("/payroll", async (req, res) => {
  try {
    if (!can(req.principal.role, "financeWrite")) return res.status(403).json({ success: false, message: "Finance access is required." });
    const targetProfile = await findEmployeeByPermanentId(req.body?.employeeId);
    const employeeUid = targetProfile?.uid || "";
    const period = String(req.body?.period || "").trim();
    const amount = Number(req.body?.amount);
    if (!employeeUid || period.length < 4 || !Number.isFinite(amount) || amount <= 0) return res.status(400).json({ success: false, message: "Enter an employee, pay period, and positive amount." });
    const ref = await firestore.collection("payroll").add({ employeeUid, employeeId: targetProfile.employeeId, period, amount, currency: String(req.body?.currency || "INR").slice(0, 3).toUpperCase(), status: "pending", createdBy: req.firebaseUser.uid, createdAt: Timestamp.now(), updatedAt: Timestamp.now() });
    await firestore.collection("auditLogs").add({ actorUid: req.firebaseUser.uid, actorRole: req.principal.role.toLowerCase(), action: "payroll_record_created", targetId: ref.id, createdAt: Timestamp.now() });
    return res.status(201).json({ success: true, id: ref.id });
  } catch (error) { console.error(error); return res.status(500).json({ success: false, message: "Could not create payroll record." }); }
});

router.patch("/payroll/:id", async (req, res) => {
  try {
    if (!can(req.principal.role, "financeWrite")) return res.status(403).json({ success: false, message: "Finance access is required." });
    const ref = firestore.collection("payroll").doc(req.params.id);
    const snapshot = await ref.get();
    if (!snapshot.exists) return res.status(404).json({ success: false, message: "Payroll record not found." });
    const status = ["pending", "approved", "paid", "rejected"].includes(req.body?.status) ? req.body.status : snapshot.data().status;
    await ref.update({ status, updatedBy: req.firebaseUser.uid, updatedAt: Timestamp.now() });
    await firestore.collection("auditLogs").add({ actorUid: req.firebaseUser.uid, actorRole: req.principal.role.toLowerCase(), action: "payroll_record_updated", targetId: ref.id, createdAt: Timestamp.now() });
    return res.json({ success: true });
  } catch (error) { console.error(error); return res.status(500).json({ success: false, message: "Could not update payroll record." }); }
});

router.patch("/attendance/:id", async (req, res) => {
  try {
    if (!can(req.principal.role, "attendanceManage")) return res.status(403).json({ success: false, message: "Only HR or Admin can correct attendance." });
    const ref = firestore.collection("attendance").doc(req.params.id);
    const snapshot = await ref.get();
    if (!snapshot.exists) return res.status(404).json({ success: false, message: "Attendance record not found." });
    const status = ["present", "absent", "late", "on_leave"].includes(req.body?.status) ? req.body.status : snapshot.data().status;
    await ref.update({ status, correctionNote: String(req.body?.reason || "").slice(0, 1000), correctedBy: req.firebaseUser.uid, correctedAt: Timestamp.now(), updatedAt: Timestamp.now() });
    await firestore.collection("auditLogs").add({ actorUid: req.firebaseUser.uid, actorRole: req.principal.role.toLowerCase(), action: "attendance_corrected", targetId: ref.id, createdAt: Timestamp.now() });
    return res.json({ success: true });
  } catch (error) { console.error(error); return res.status(500).json({ success: false, message: "Could not correct attendance." }); }
});

router.patch("/performanceReviews/:id", async (req, res) => {
  try {
    if (!can(req.principal.role, "performanceManage")) return res.status(403).json({ success: false, message: "Only HR or Admin can update performance reviews." });
    const ref = firestore.collection("performanceReviews").doc(req.params.id);
    const snapshot = await ref.get();
    if (!snapshot.exists) return res.status(404).json({ success: false, message: "Performance review not found." });
    const notes = req.body?.notes === undefined ? snapshot.data().notes : String(req.body.notes).slice(0, 4000);
    const employeeVisible = req.body?.employeeVisible === undefined ? snapshot.data().employeeVisible : req.body.employeeVisible === true;
    await ref.update({ notes, employeeVisible, updatedAt: Timestamp.now() });
    return res.json({ success: true });
  } catch (error) { console.error(error); return res.status(500).json({ success: false, message: "Could not update the performance review." }); }
});

export default router;
