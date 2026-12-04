import express from "express";
import { auth, firestore } from "../firebaseAdmin.js";
import { resolvePrincipal } from "../utils/authorization.js";
import { normalizeEmployeeRole } from "../../shared/aeisPermissions.js";

const router = express.Router();

router.get("/:role", async (req, res) => {
  try {
    const header = req.header("Authorization");
    if (!header?.startsWith("Bearer ")) return res.status(401).json({ success: false, message: "Authentication is required." });
    const token = await auth.verifyIdToken(header.slice(7), true);
    const principal = await resolvePrincipal(token.uid);
    if (principal.data?.mustChangePassword === true) return res.status(403).json({ success: false, code: "PASSWORD_CHANGE_REQUIRED", message: "Change your temporary password before accessing dashboards." });
    const requested = String(req.params.role).toUpperCase();
    if (requested !== principal.role && principal.role !== "ADMIN") return res.status(403).json({ success: false, message: "This dashboard is not available to your account." });

    if (requested === "HR" || requested === "ADMIN") {
      const [employees, staff, attendance, leaves, employeeQueries, customerQueries, tasks, reviews, corrections, auditLogs, activityLogs] = await Promise.all([
        firestore.collection("employees").get(),
        firestore.collection("staff").get(),
        firestore.collection("attendance").get(),
        firestore.collection("leaveRequests").get(),
        firestore.collection("employeeQueries").get(),
        firestore.collection("customerQueries").get(),
        firestore.collection("employeeTasks").get(),
        firestore.collection("performanceReviews").get(),
        firestore.collection("attendanceCorrectionRequests").get(),
        firestore.collection("auditLogs").orderBy("createdAt", "desc").limit(100).get(),
        firestore.collection("activityLogs").orderBy("createdAt", "desc").limit(100).get(),
      ]);
      const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
      const recordDate = (value) => {
        const date = value?.toDate?.() || (value instanceof Date ? value : value ? new Date(value) : null);
        return date && !Number.isNaN(date.getTime()) ? new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(date) : "";
      };
      const uniqueProfiles = new Map();
      for (const doc of [...staff.docs, ...employees.docs]) {
        const data = doc.data();
        const key = data.firebaseUid || data.uid || doc.id;
        if (!uniqueProfiles.has(key)) uniqueProfiles.set(key, data);
      }
      const profiles = [...uniqueProfiles.values()];
      const isActive = (data) => data.active !== false && data.isActive !== false && !["inactive", "terminated", "disabled", "archived", "suspended", "separated"].includes(String(data.status || data.accountStatus || "active").toLowerCase());
      const activeProfiles = profiles.filter(isActive);
      const activeCount = activeProfiles.length;
      const roleCount = (role) => activeProfiles.filter((data) => normalizeEmployeeRole(data.role) === role).length;
      const isOpen = (snapshot) => snapshot.docs.filter((doc) => !["resolved", "approved", "rejected", "closed"].includes(String(doc.data().status || "").toLowerCase())).length;
      const todayRecords = attendance.docs.filter((doc) => (String(doc.data().date || "").slice(0, 10) || recordDate(doc.data().checkInAt)) === today);
      const statuses = todayRecords.map((doc) => String(doc.data().status || "present").toLowerCase());
      const presentToday = statuses.filter((status) => status === "present").length;
      const lateToday = statuses.filter((status) => status === "late").length;
      const explicitlyAbsent = statuses.filter((status) => status === "absent").length;
      const checkedToday = new Set(todayRecords.map((doc) => doc.data().uid).filter(Boolean)).size;
      const absentToday = explicitlyAbsent + Math.max(0, activeCount - checkedToday);
      const total = profiles.length;
      const isPermittedActivity = (action) => /^(employee_(created|edited|deactivated)|attendance_|leave_|task_|daily_report_|employee_query_|customer_query_|employee_document_|announcement_)/i.test(String(action || ""));
      const employeeActivity = [...auditLogs.docs, ...activityLogs.docs].map((doc) => ({ id: doc.id, ...doc.data() })).filter((item) => isPermittedActivity(item.action)).sort((a, b) => (b.createdAt?.toMillis?.() || new Date(b.createdAt || 0).getTime()) - (a.createdAt?.toMillis?.() || new Date(a.createdAt || 0).getTime()));
      const recentEmployees = profiles.filter((data) => recordDate(data.createdAt)).sort((a, b) => (b.createdAt?.toMillis?.() || new Date(b.createdAt || 0).getTime()) - (a.createdAt?.toMillis?.() || new Date(a.createdAt || 0).getTime())).slice(0, 8).map((data) => ({ employeeId: data.employeeId || data.staffId || "", name: data.fullName || data.name || data.displayName || "Employee", department: data.department || "", createdAt: data.createdAt || null }));
      let financeStats = {};
      if (requested === "ADMIN") {
        const [payments, invoices, receipts] = await Promise.all([
          firestore.collection("payments").get(),
          firestore.collection("invoices").get(),
          firestore.collection("receipts").get(),
        ]);
        const statusCount = (snapshot, names) => snapshot.docs.filter((doc) => names.includes(String(doc.data().status || "").toLowerCase())).length;
        financeStats = {
          totalPayments: payments.size,
          pendingPayments: statusCount(payments, ["pending", "processing"]),
          completedPayments: statusCount(payments, ["paid", "completed", "captured"]),
          failedPayments: statusCount(payments, ["failed", "cancelled"]),
          invoices: invoices.size,
          receipts: receipts.size,
        };
      }
      return res.json({ success: true, role: requested, stats: {
        totalEmployees: total,
        activeEmployees: activeCount,
        inactiveEmployees: Math.max(0, total - activeCount),
        hrEmployees: roleCount("HR"),
        financeEmployees: roleCount("FINANCE"),
        marketingEmployees: roleCount("MARKETING"),
        techEmployees: roleCount("TECH"),
        operationsEmployees: roleCount("OPERATIONS"),
        staffEmployees: roleCount("STAFF"),
        todayAttendance: todayRecords.length,
        presentToday,
        lateToday,
        absentToday,
        pendingLeave: leaves.docs.filter((doc) => String(doc.data().status || "").toLowerCase() === "pending").length,
        approvedLeave: leaves.docs.filter((doc) => String(doc.data().status || "").toLowerCase() === "approved").length,
        rejectedLeave: leaves.docs.filter((doc) => String(doc.data().status || "").toLowerCase() === "rejected").length,
        pendingAttendanceCorrections: isOpen(corrections),
        employeeQueries: isOpen(employeeQueries),
        customerQueries: isOpen(customerQueries),
        recentEmployeeAdditions: profiles.filter((data) => recordDate(data.createdAt) === today).length,
        pendingTasks: isOpen(tasks),
        performanceReviews: reviews.size,
        ...financeStats,
      }, recentActivity: employeeActivity.slice(0, 8), recentEmployees });
    }

    if (requested === "FINANCE") {
      const [payments, invoices, receipts, payroll, tasks, reports, attendance, leaves] = await Promise.all([
        firestore.collection("payments").get(),
        firestore.collection("invoices").get(),
        firestore.collection("receipts").get(),
        firestore.collection("payroll").get(),
        firestore.collection("employeeTasks").get(),
        firestore.collection("dailyReports").where("uid", "==", token.uid).get(),
        firestore.collection("attendance").where("uid", "==", token.uid).get(),
        firestore.collection("leaveRequests").where("uid", "==", token.uid).get(),
      ]);
      const statusCount = (snapshot, names) => snapshot.docs.filter((doc) => names.includes(String(doc.data().status || "").toLowerCase())).length;
      return res.json({ success: true, role: requested, stats: {
        totalPayments: payments.size,
        pendingPayments: statusCount(payments, ["pending", "processing"]),
        completedPayments: statusCount(payments, ["paid", "completed", "captured"]),
        failedPayments: statusCount(payments, ["failed", "cancelled"]),
        invoices: invoices.size,
        receipts: receipts.size,
        payrollRecords: payroll.size,
        pendingTasks: tasks.docs.filter((doc) => Array.isArray(doc.data().assigneeUids) && doc.data().assigneeUids.includes(token.uid) && !["completed", "closed"].includes(String(doc.data().status || "").toLowerCase())).length,
        ownWorkReports: reports.size,
        ownAttendanceDays: attendance.size,
        ownLeaveRequests: leaves.size,
      } });
    }
    if (["MARKETING", "TECH", "OPERATIONS"].includes(requested)) {
      const [tasks, reports, attendance, leaves, announcements, projects] = await Promise.all([
        firestore.collection("employeeTasks").get(),
        firestore.collection("dailyReports").where("uid", "==", token.uid).get(),
        firestore.collection("attendance").where("uid", "==", token.uid).get(),
        firestore.collection("leaveRequests").where("uid", "==", token.uid).get(),
        firestore.collection("announcements").get(),
        firestore.collection("projects").get(),
      ]);
      const assignedTasks = tasks.docs.filter((item) => Array.isArray(item.data().assigneeUids) && item.data().assigneeUids.includes(token.uid));
      const assignedProjects = projects.docs.filter((item) => Array.isArray(item.data().assignedStaffIds) && item.data().assignedStaffIds.includes(token.uid));
      return res.json({ success: true, role: requested, stats: {
        assignedTasks: assignedTasks.filter((item) => !["completed", "closed"].includes(String(item.data().status || "").toLowerCase())).length,
        activeProjects: assignedProjects.filter((item) => !["completed", "closed", "archived"].includes(String(item.data().status || "").toLowerCase())).length,
        ownWorkReports: reports.size,
        ownAttendanceDays: attendance.size,
        ownLeaveRequests: leaves.size,
        announcements: announcements.size,
      } });
    }
    return res.status(400).json({ success: false, message: "Unknown employee dashboard." });
  } catch (error) {
    console.error("Role dashboard load failed:", error);
    return res.status(500).json({ success: false, message: "Dashboard data could not be loaded." });
  }
});

export default router;
