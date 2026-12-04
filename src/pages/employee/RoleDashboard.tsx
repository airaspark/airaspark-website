import { useEffect, useState } from "react";
import { CreditCard, Users, CalendarCheck, ClipboardList, FileText, Receipt } from "lucide-react";
import { auth } from "@/firebase";
import { useAuth } from "@/hooks/useAuth";

type DashboardRole = "hr" | "finance" | "marketing" | "tech" | "operations";
type DashboardData = { role: string; stats: Record<string, number>; recentActivity?: { id: string; action: string; employeeId?: string; targetId?: string; createdAt?: unknown }[]; recentEmployees?: { employeeId: string; name: string; department: string; createdAt?: unknown }[] };

const labels: Record<string, string> = {
  totalEmployees: "Employees", activeEmployees: "Active employees", inactiveEmployees: "Inactive employees",
  hrEmployees: "HR employees", financeEmployees: "Finance employees", marketingEmployees: "Marketing employees", techEmployees: "Tech employees", operationsEmployees: "Operations employees", staffEmployees: "Normal Staff",
  todayAttendance: "Attendance today", presentToday: "Present today", absentToday: "Absent today", lateToday: "Late today", pendingLeave: "Pending leave requests", approvedLeave: "Approved leaves", rejectedLeave: "Rejected leaves", pendingAttendanceCorrections: "Pending attendance corrections",
  employeeQueries: "Employee queries", customerQueries: "Customer queries", recentEmployeeAdditions: "Added today",
  pendingTasks: "Pending tasks", performanceReviews: "Performance reviews", totalPayments: "Payments", pendingPayments: "Pending payments",
  completedPayments: "Completed payments", failedPayments: "Failed payments", invoices: "Invoices",
  receipts: "Receipts", payrollRecords: "Payroll records", ownWorkReports: "Submitted work reports",
  assignedTasks: "Assigned tasks", activeProjects: "Assigned projects", ownAttendanceDays: "Attendance days", ownLeaveRequests: "Leave requests", announcements: "Company announcements",
};

export default function RoleDashboard({ role }: { role: DashboardRole }) {
  const { user } = useAuth();
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const token = await auth.currentUser?.getIdToken();
        if (!token) throw new Error("Sign in again to continue.");
        const response = await fetch(`/api/role-dashboard/${role}`, { headers: { Authorization: `Bearer ${token}` } });
        const result = await response.json();
        if (!response.ok || !result.success) throw new Error(result.message || "Dashboard data unavailable.");
        if (active) setData(result as DashboardData);
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : "Dashboard data unavailable.");
      } finally { if (active) setLoading(false); }
    })();
    return () => { active = false; };
  }, [role]);

  const title = role === "hr" ? "Human Resources" : role === "finance" ? "Finance" : role === "marketing" ? "Marketing" : role === "tech" ? "Technology" : "Operations";
  const icon = role === "hr" ? Users : role === "finance" ? CreditCard : role === "marketing" ? Receipt : role === "tech" ? FileText : ClipboardList;
  const Icon = icon;
  const keys = role === "hr"
    ? ["totalEmployees", "activeEmployees", "inactiveEmployees", "hrEmployees", "financeEmployees", "marketingEmployees", "techEmployees", "operationsEmployees", "staffEmployees", "todayAttendance", "presentToday", "absentToday", "lateToday", "pendingLeave", "approvedLeave", "rejectedLeave", "pendingAttendanceCorrections", "employeeQueries", "customerQueries", "recentEmployeeAdditions", "pendingTasks", "performanceReviews"]
    : role === "finance" ? ["totalPayments", "pendingPayments", "completedPayments", "failedPayments", "invoices", "receipts", "payrollRecords", "pendingTasks", "ownWorkReports"]
    : ["activeProjects", "assignedTasks", "ownWorkReports", "ownAttendanceDays", "ownLeaveRequests", "announcements"];
  const icons = [CalendarCheck, ClipboardList, FileText, Receipt];
  const recentActivity = data?.recentActivity || [];
  const recentEmployees = data?.recentEmployees || [];

  return <section className="space-y-7">
    <header><p className="text-sm font-semibold uppercase tracking-[.2em] text-[var(--portal-accent)]">{title} Portal</p><h1 className="mt-2 text-3xl font-bold text-[var(--portal-text)]">Welcome, {user?.displayName?.split(" ")[0] || title}</h1><p className="mt-2 text-[var(--portal-muted)]">Live totals from the current AiraSpark™ records.</p></header>
    {loading ? <div className="portal-card p-10 text-center text-[var(--portal-muted)]">Loading dashboard…</div> : error ? <div role="alert" className="portal-card border border-red-500/40 p-6 text-red-300">{error}</div> : <>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{keys.map((key, index) => { const MetricIcon = role === "hr" && index > 2 ? icons[index % icons.length] : Icon; return <article key={key} className="portal-card p-5"><div className="flex items-center justify-between gap-4"><div><p className="text-sm text-[var(--portal-muted)]">{labels[key]}</p><p className="mt-3 text-3xl font-bold text-[var(--portal-text)]">{data?.stats[key] ?? 0}</p></div><MetricIcon className="h-6 w-6 text-[var(--portal-accent)]" /></div></article>; })}</div>
      {role === "hr" && <section className="portal-card space-y-3 p-5"><h2 className="text-lg font-semibold text-[var(--portal-text)]">Recent employee additions</h2>{recentEmployees.length ? recentEmployees.map((employee,index)=><div key={`${employee.employeeId}-${index}`} className="flex flex-wrap justify-between gap-2 border-b border-[var(--portal-border)] py-2 text-sm text-[var(--portal-muted)]"><span>{employee.name} · {employee.employeeId || "No employee ID"} · {employee.department || "Department not set"}</span><span>{employee.createdAt && typeof employee.createdAt === "object" && "_seconds" in employee.createdAt ? new Date(Number((employee.createdAt as { _seconds: number })._seconds) * 1000).toLocaleDateString() : ""}</span></div>) : <p className="text-sm text-[var(--portal-muted)]">No employee profiles found.</p>}</section>}
      {role === "hr" && <section className="portal-card space-y-3 p-5"><h2 className="text-lg font-semibold text-[var(--portal-text)]">Recent employee activity</h2>{recentActivity.length ? recentActivity.map(event => <div key={event.id} className="flex flex-wrap justify-between gap-2 border-b border-[var(--portal-border)] py-2 text-sm text-[var(--portal-muted)]"><span>{event.action.replace(/_/g, " ")} · {event.employeeId || event.targetId || "Employee record"}</span><span>{event.createdAt && typeof event.createdAt === "object" && "_seconds" in event.createdAt ? new Date(Number((event.createdAt as { _seconds: number })._seconds) * 1000).toLocaleString() : ""}</span></div>) : <p className="text-sm text-[var(--portal-muted)]">No permitted employee activity recorded yet.</p>}</section>}
    </>}
  </section>;
}
