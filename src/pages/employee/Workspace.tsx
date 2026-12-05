import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { getBlob, ref, uploadBytes } from "firebase/storage";
import { CalendarCheck, ClipboardList, FileText, Megaphone, MessageCircle, UploadCloud } from "lucide-react";
import { auth, storage } from "@/firebase";
import { useAuth } from "@/hooks/useAuth";
import { validateLeaveApplication, type LeaveFieldErrors } from "../../../shared/leaveValidation.js";
import { filterAttendanceRegister, type AttendanceRegisterRow } from "../../../shared/attendanceRegister.js";

type RecordItem = { id: string; [key: string]: unknown };
type ModuleName = "attendance" | "attendanceCorrectionRequests" | "leaveRequests" | "employeeTasks" | "dailyReports" | "customerDailyReports" | "employeeQueries" | "customerQueries" | "employeeDocuments" | "announcements" | "performanceReviews" | "payroll" | "auditLogs";

const inputClass = "w-full rounded-xl border border-[var(--portal-border)] bg-slate-900 px-3 py-2.5 text-[var(--portal-text)] outline-none focus:border-[var(--portal-accent)]";
const roleLabel = (role: string) => role === "hr" ? "HR" : role === "finance" ? "Finance" : role === "marketing" ? "Marketing" : role === "tech" ? "Tech" : role === "operations" ? "Operations" : role === "admin" ? "Admin" : "Normal Staff";

function Card({ title, icon: Icon, children }: { title: string; icon: typeof CalendarCheck; children: React.ReactNode }) {
  return <section className="portal-card space-y-4 p-5"><header className="flex items-center gap-3"><Icon className="h-5 w-5 text-[var(--portal-accent)]"/><h2 className="text-lg font-semibold text-[var(--portal-text)]">{title}</h2></header>{children}</section>;
}

const localCalendarDate = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

async function api(path: string, method = "GET", body?: unknown) {
  const token = await auth.currentUser?.getIdToken();
  if (!token) throw new Error("Sign in again to continue.");
  const response = await fetch(`/api/employee-modules${path}`, { method, headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const result = await response.json();
  if (!response.ok || !result.success) throw new Error(result.message || "The request could not be completed.");
  return result;
}

function displayDate(value: unknown) {
  if (!value) return "—";
  if (typeof value === "string") return value;
  if (typeof value === "object" && value && "_seconds" in value) return new Date(Number((value as { _seconds: number })._seconds) * 1000).toLocaleString();
  return String(value);
}

type LeaveValues = { leaveType: string; startDate: string; endDate: string; reason: string };

function LeaveApplicationForm({ onSubmit, submitting }: { onSubmit: (values: LeaveValues) => Promise<boolean>; submitting: boolean }) {
  const [leave, setLeave] = useState<LeaveValues>({ leaveType: "Annual", startDate: "", endDate: "", reason: "" });
  const [errors, setErrors] = useState<LeaveFieldErrors>({});
  const submissionLock = useRef(false);

  function update<K extends keyof LeaveValues>(field: K, value: LeaveValues[K]) {
    setLeave(current => ({ ...current, [field]: value }));
    setErrors(current => ({ ...current, [field]: undefined }));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submissionLock.current) return;
    const validation = validateLeaveApplication(leave);
    setErrors(validation.fieldErrors);
    if (!validation.valid) return;
    submissionLock.current = true;
    try {
      if (await onSubmit(validation.values)) {
        setLeave({ leaveType: "Annual", startDate: "", endDate: "", reason: "" });
        setErrors({});
      }
    } finally {
      submissionLock.current = false;
    }
  }

  return <form noValidate onSubmit={handleSubmit} className="grid gap-2 sm:grid-cols-2">
    <label className="text-sm text-[var(--portal-muted)]">Leave type
      <select required value={leave.leaveType} onChange={event=>update("leaveType", event.target.value)} aria-invalid={Boolean(errors.leaveType)} className={inputClass}><option value="Annual">Annual</option><option value="Sick">Sick</option><option value="Personal">Personal</option><option value="Unpaid">Unpaid</option></select>
      {errors.leaveType && <span role="alert" className="mt-1 block text-xs text-red-300">{errors.leaveType}</span>}
    </label>
    <label className="text-sm text-[var(--portal-muted)]">Start date
      <input required type="date" value={leave.startDate} onChange={event=>update("startDate", event.target.value)} aria-invalid={Boolean(errors.startDate)} className={inputClass}/>
      {errors.startDate && <span role="alert" className="mt-1 block text-xs text-red-300">{errors.startDate}</span>}
    </label>
    <label className="text-sm text-[var(--portal-muted)]">End date
      <input required type="date" value={leave.endDate} onChange={event=>update("endDate", event.target.value)} aria-invalid={Boolean(errors.endDate)} className={inputClass}/>
      {errors.endDate && <span role="alert" className="mt-1 block text-xs text-red-300">{errors.endDate}</span>}
    </label>
    <label className="text-sm text-[var(--portal-muted)] sm:col-span-2">Reason
      <textarea data-testid="leave-reason" required rows={4} maxLength={2000} value={leave.reason} onChange={event=>update("reason", event.target.value)} placeholder="Explain why you are requesting leave" aria-invalid={Boolean(errors.reason)} className={inputClass}/>
      {errors.reason && <span role="alert" className="mt-1 block text-xs text-red-300">{errors.reason}</span>}
    </label>
    <button type="submit" disabled={submitting} className="rounded-lg bg-[var(--portal-accent)] px-4 py-2 text-white disabled:opacity-50 sm:col-span-2">{submitting ? "Submitting…" : "Apply for leave"}</button>
  </form>;
}

type RowsProps = {
  module: ModuleName; empty: string; render: (item: RecordItem) => React.ReactNode;
  records: Record<ModuleName, RecordItem[]>; recordSearch: string; recordDepartment: string; recordStatus: string;
  recordDate: string; recordMonth: string; manager: boolean; section?: string;
  setRecordSearch: (value: string) => void; setRecordDepartment: (value: string) => void;
  setRecordStatus: (value: string) => void; setRecordDate: (value: string) => void;
};

function Rows({ module, empty, render, records, recordSearch, recordDepartment, recordStatus, recordDate, recordMonth, manager, section, setRecordSearch, setRecordDepartment, setRecordStatus, setRecordDate }: RowsProps) {
  const filtered = records[module].filter(item => {
    const query = recordSearch.trim().toLowerCase();
    const searchable = [item.employeeId, item.employeeName, item.department, item.customerId, item.subject, item.title, item.status].map(value => String(value || "").toLowerCase()).join(" ");
    const date = String(item.date || item.startDate || item.createdAt || "").slice(0, 10);
    return (!query || searchable.includes(query)) && (!recordDepartment || String(item.department || "").toLowerCase().includes(recordDepartment.toLowerCase())) && (!recordStatus || String(item.status || "").toLowerCase() === recordStatus) && (!recordDate || date === recordDate) && (module !== "attendance" || !recordMonth || date.startsWith(recordMonth));
  });
  return <div className="space-y-2">
    {manager && section && <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4"><input value={recordSearch} onChange={event => setRecordSearch(event.target.value)} placeholder="Employee name or ID" className={inputClass}/><input value={recordDepartment} onChange={event=>setRecordDepartment(event.target.value)} placeholder="Department" className={inputClass}/><select value={recordStatus} onChange={event=>setRecordStatus(event.target.value)} className={inputClass}><option value="">All statuses</option><option value="pending">Pending</option><option value="approved">Approved</option><option value="rejected">Rejected</option><option value="open">Open</option><option value="in_progress">In progress</option><option value="resolved">Resolved</option><option value="present">Present</option><option value="absent">Absent</option><option value="late">Late</option></select><input type="date" aria-label="Filter by date" value={recordDate} onChange={event => setRecordDate(event.target.value)} className={inputClass}/></div>}
    {filtered.length ? filtered.map(item => <article key={item.id} className="rounded-xl border border-[var(--portal-border)] bg-slate-900/70 p-3 text-sm text-[var(--portal-text)]">{render(item)}</article>) : <p className="text-sm text-[var(--portal-muted)]">{empty}</p>}
  </div>;
}

export default function EmployeeWorkspace({ section }: { section?: string }) {
  const { user } = useAuth();
  const role = user?.role || "staff";
  const manager = role === "admin" || role === "hr";
  const finance = role === "admin" || role === "finance";
  const [records, setRecords] = useState<Record<ModuleName, RecordItem[]>>({ attendance: [], attendanceCorrectionRequests: [], leaveRequests: [], employeeTasks: [], dailyReports: [], customerDailyReports: [], employeeQueries: [], customerQueries: [], employeeDocuments: [], announcements: [], performanceReviews: [], payroll: [], auditLogs: [] });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [report, setReport] = useState({ description: "", completedTasks: "", pendingTasks: "", challenges: "" });
  const [query, setQuery] = useState({ subject: "", description: "", category: "general" });
  const [managerUid, setManagerUid] = useState("");
  const [task, setTask] = useState({ title: "", description: "", deadline: "", priority: "normal", assigneeUids: "" });
  const [announcement, setAnnouncement] = useState({ title: "", body: "" });
  const [payroll, setPayroll] = useState({ employeeId: "", period: "", amount: "" });
  const [review, setReview] = useState({ employeeId: "", notes: "", rating: "3", employeeVisible: false });
  const [recordSearch, setRecordSearch] = useState("");
  const [recordDepartment, setRecordDepartment] = useState("");
  const [recordStatus, setRecordStatus] = useState("");
  const [recordDate, setRecordDate] = useState(localCalendarDate);
  const [recordMonth, setRecordMonth] = useState(new Date().toISOString().slice(0, 7));
  const [documentEmployeeId, setDocumentEmployeeId] = useState("");
  const [documentCategory, setDocumentCategory] = useState("other");
  const [approvalRemarks, setApprovalRemarks] = useState<Record<string, string>>({});
  const [reportRemark, setReportRemark] = useState("");
  const [attendanceRegister, setAttendanceRegister] = useState<{ records: AttendanceRegisterRow[]; summary: { totalActiveEmployees: number; present: number; absent: number; pending: number; onLeave: number; currentlyWorking: number; checkedOut: number }; deadlineConfigured: boolean; checkInDeadline: string | null; timeZone: string } | null>(null);
  const [registerLoading, setRegisterLoading] = useState(false);
  const [registerError, setRegisterError] = useState("");
  const [registerSearch, setRegisterSearch] = useState("");
  const [registerDepartment, setRegisterDepartment] = useState("");
  const [registerStatus, setRegisterStatus] = useState("");
  const [registerWorkingStatus, setRegisterWorkingStatus] = useState("");
  const [leaveSubmitting, setLeaveSubmitting] = useState(false);
  const show = (key: string) => !section || section === key || (section === "staffQueries" && key === "employeeQueries");

  const load = useCallback(async () => {
    setError("");
    const modules: ModuleName[] = ["attendance", "attendanceCorrectionRequests", "leaveRequests", "employeeTasks", "dailyReports", "employeeQueries", "employeeDocuments", "announcements", "performanceReviews"];
    if (manager) modules.push("customerQueries", "customerDailyReports", "auditLogs");
    if (finance) modules.push("payroll", "auditLogs");
    const values = await Promise.all(modules.map(async module => [module, (await api(`/${module}`)).records as RecordItem[]] as const));
    setRecords(current => ({ ...current, ...Object.fromEntries(values) }));
  }, [finance, manager]);

  const loadAttendanceRegister = useCallback(async () => {
    if (!manager || !recordDate) return;
    setRegisterLoading(true);
    setRegisterError("");
    try {
      const result = await api(`/attendance/register/${encodeURIComponent(recordDate)}`);
      setAttendanceRegister(result as typeof attendanceRegister);
    } catch (cause) {
      setRegisterError(cause instanceof Error ? cause.message : "Attendance register could not be loaded.");
    } finally {
      setRegisterLoading(false);
    }
  }, [manager, recordDate]);

  useEffect(() => {
    let active = true;
    void load().catch(cause => { if (active) setError(cause instanceof Error ? cause.message : "Workspace could not be loaded."); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [load]);

  useEffect(() => {
    if (manager && (!section || section === "attendance")) void loadAttendanceRegister();
  }, [loadAttendanceRegister, manager, section]);

  async function run(action: () => Promise<unknown>, success: string) {
    setBusy(true); setError(""); setMessage("");
    try { await action(); await load(); if (manager) await loadAttendanceRegister(); setMessage(success); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "The request could not be completed."); }
    finally { setBusy(false); }
  }

  async function submit(event: FormEvent, action: () => Promise<unknown>, success: string) {
    event.preventDefault(); await run(action, success);
  }

  async function submitLeave(values: LeaveValues): Promise<boolean> {
    setError("");
    setMessage("");
    setLeaveSubmitting(true);
    try {
      await api("/leaveRequests", "POST", values);
      setMessage("Leave application submitted successfully. It is pending HR approval.");
      void load().catch(cause => setError(cause instanceof Error ? cause.message : "The application was submitted, but leave history could not be refreshed."));
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Leave application could not be submitted.");
      return false;
    } finally {
      setLeaveSubmitting(false);
    }
  }

  async function uploadDocument(file?: File) {
    if (!file || !auth.currentUser) return;
    const targetEmployeeId = manager ? documentEmployeeId.trim() : "";
    const targetIdentifier = targetEmployeeId || auth.currentUser.uid;
    await run(async () => {
      const storagePath = `employee-documents/${targetIdentifier}/${Date.now()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
      await uploadBytes(ref(storage, storagePath), file);
      await api("/employeeDocuments", "POST", { storagePath, name: file.name, category: documentCategory, employeeId: targetEmployeeId });
    }, "Private document uploaded.");
  }

  async function downloadDocument(path: string, name: string) {
    try {
      const blob = await getBlob(ref(storage, path));
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a"); link.href = url; link.download = name; link.click(); URL.revokeObjectURL(url);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Document download failed."); }
  }

  const rowsProps = { records, recordSearch, recordDepartment, recordStatus, recordDate, recordMonth, manager, section, setRecordSearch, setRecordDepartment, setRecordStatus, setRecordDate };
  const registerRows = attendanceRegister ? filterAttendanceRegister(attendanceRegister.records, { search: registerSearch, department: registerDepartment, attendanceStatus: registerStatus, workingStatus: registerWorkingStatus }) : [];
  const registerDepartments = [...new Set((attendanceRegister?.records || []).map(row => row.department).filter(value => value && value !== "—"))].sort();

  return <main className="space-y-7">
    <header><p className="text-sm font-semibold uppercase tracking-[.2em] text-[var(--portal-accent)]">{roleLabel(role)} Portal</p><h1 className="mt-2 text-3xl font-bold text-[var(--portal-text)]">{section ? ({ attendance: "Attendance Management", leaveRequests: "Leave Management", employeeDocuments: "Employee Documents", employeeTasks: "Staff Tasks", dailyReports: "Daily Work Reports", staffQueries: "Staff Queries", customerQueries: "Customer Queries", performanceReviews: "Performance Management", announcements: "Announcements", auditLogs: "Employee Activity" } as Record<string, string>)[section] : "My Work"}</h1><p className="mt-2 text-[var(--portal-muted)]">{section ? "Live records and actions available to the HR team." : "Attendance, tasks, leave, reports, queries, documents and announcements."}</p></header>
    {message && <p role="status" className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-200">{message}</p>}
    {error && <p role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-200">{error}</p>}
    {loading ? <div className="portal-card p-10 text-center text-[var(--portal-muted)]">Loading workspace…</div> : <div className="grid gap-5 xl:grid-cols-2">
      {show("attendance") && <Card title="Attendance" icon={CalendarCheck}>
        {manager && (section === "attendance" || !section) && <div className="space-y-4 rounded-xl border border-[var(--portal-border)] bg-slate-950/50 p-4">
          <div className="flex flex-wrap items-end justify-between gap-3"><div><h3 className="text-base font-semibold text-[var(--portal-text)]">Daily Attendance Register</h3><p className="text-xs text-[var(--portal-muted)]">Staff IDs identify employees; Firebase account IDs stay internal.</p></div><label className="text-xs text-[var(--portal-muted)]">Register date<input aria-label="Attendance register date" type="date" value={recordDate} onChange={event=>setRecordDate(event.target.value)} className={`${inputClass} mt-1`}/></label></div>
          {registerError && <p role="alert" className="text-sm text-red-300">{registerError}</p>}
          {!attendanceRegister?.deadlineConfigured && <p className="text-xs text-amber-200">Attendance deadline is not configured; unmarked employees remain PENDING. Configure settings/attendancePolicy.checkInDeadline (HH:mm) or AEIS_ATTENDANCE_DEADLINE.</p>}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">{[["Active",attendanceRegister?.summary.totalActiveEmployees], ["Present",attendanceRegister?.summary.present], ["Absent",attendanceRegister?.summary.absent], ["Pending",attendanceRegister?.summary.pending], ["Working",attendanceRegister?.summary.currentlyWorking], ["Checked out",attendanceRegister?.summary.checkedOut]].map(([label,value])=><div key={String(label)} className="rounded-lg border border-[var(--portal-border)] p-3"><p className="text-xs text-[var(--portal-muted)]">{label}</p><b className="text-xl text-[var(--portal-text)]">{registerLoading ? "…" : value ?? 0}</b></div>)}</div>
          <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4"><input aria-label="Search staff by name or Staff ID" value={registerSearch} onChange={event=>setRegisterSearch(event.target.value)} placeholder="Search name or Staff ID" className={inputClass}/><select aria-label="Filter attendance by department" value={registerDepartment} onChange={event=>setRegisterDepartment(event.target.value)} className={inputClass}><option value="">All departments</option>{registerDepartments.map(department=><option key={department} value={department}>{department}</option>)}</select><select aria-label="Filter attendance status" value={registerStatus} onChange={event=>setRegisterStatus(event.target.value)} className={inputClass}><option value="">All attendance statuses</option><option value="YES">Yes</option><option value="NO">No</option><option value="PENDING">Pending</option><option value="ON LEAVE">On leave</option></select><select aria-label="Filter working status" value={registerWorkingStatus} onChange={event=>setRegisterWorkingStatus(event.target.value)} className={inputClass}><option value="">All working statuses</option><option value="Currently Working">Currently Working</option><option value="Checked Out">Checked Out</option><option value="Not Started">Not Started</option></select></div>
          <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-left text-sm"><thead className="text-xs uppercase text-[var(--portal-muted)]"><tr>{["Staff ID","Employee Name","Department","Attendance Status","Check-in Time","Check-out Time","Working Status"].map(label=><th key={label} className="px-3 py-2">{label}</th>)}</tr></thead><tbody>{registerRows.map((row,index)=><tr key={`${row.employeeId}-${index}`} className="border-t border-[var(--portal-border)]"><td className="px-3 py-3 font-medium text-[var(--portal-text)]">{row.employeeId || "—"}</td><td className="px-3 py-3">{row.employeeName}</td><td className="px-3 py-3">{row.department}</td><td className="px-3 py-3"><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${row.attendanceStatus === "YES" ? "bg-emerald-500/15 text-emerald-300" : row.attendanceStatus === "NO" ? "bg-red-500/15 text-red-300" : "bg-amber-500/15 text-amber-200"}`}>{row.attendanceStatus}</span></td><td className="px-3 py-3">{displayDate(row.checkInTime)}</td><td className="px-3 py-3">{displayDate(row.checkOutTime)}</td><td className="px-3 py-3">{row.workingStatus}</td></tr>)}</tbody></table>{!registerLoading && registerRows.length === 0 && <p className="p-4 text-sm text-[var(--portal-muted)]">No attendance matches these filters for this date.</p>}</div>
        </div>}
        <div className="flex flex-wrap gap-2"><button disabled={busy} onClick={() => void run(() => api("/attendance/check-in", "POST", {}), "Checked in.")} className="rounded-lg bg-[var(--portal-accent)] px-4 py-2 font-medium text-white disabled:opacity-50">Check in</button><button disabled={busy} onClick={() => void run(() => api("/attendance/check-out", "POST", {}), "Checked out.")} className="rounded-lg border border-[var(--portal-border)] px-4 py-2 disabled:opacity-50">Check out</button></div>
        {manager && <><label className="block text-sm text-[var(--portal-muted)]">Monthly summary<input type="month" value={recordMonth} onChange={event=>setRecordMonth(event.target.value)} className={`${inputClass} mt-1`}/></label><div className="grid grid-cols-2 gap-3 sm:grid-cols-4">{["present","absent","late","on_leave"].map(status=><div key={status} className="rounded-xl border border-[var(--portal-border)] p-3"><p className="text-xs capitalize text-[var(--portal-muted)]">{status.replace("_"," ")}</p><b className="text-xl text-[var(--portal-text)]">{records.attendance.filter(item=>String(item.date||"").startsWith(recordMonth) && String(item.status||"").toLowerCase()===status).length}</b></div>)}</div></>}
        <Rows {...rowsProps} module="attendance" empty="No attendance records yet." render={item => <p>{String(item.employeeId || user?.entityId || "Staff ID unavailable")} · {String(item.date || "")} · <span className="capitalize">{String(item.status || "")}</span> · In {displayDate(item.checkInAt)} · Out {displayDate(item.checkOutAt)}</p>} />
        <form onSubmit={event => void submit(event, () => api("/attendanceCorrectionRequests", "POST", { date: (event.currentTarget.elements.namedItem("date") as HTMLInputElement).value, reason: (event.currentTarget.elements.namedItem("reason") as HTMLInputElement).value }), "Correction request submitted.")} className="grid gap-2 sm:grid-cols-[150px_1fr_auto]"><input required name="date" type="date" className={inputClass}/><input required name="reason" placeholder="Correction reason" className={inputClass}/><button disabled={busy} className="rounded-lg border border-[var(--portal-border)] px-3 py-2">Request correction</button></form>
        {manager && <Rows {...rowsProps} module="attendanceCorrectionRequests" empty="No correction requests." render={item => <div className="flex flex-wrap items-center justify-between gap-3"><span>{String(item.employeeId)} · {String(item.date)} — {String(item.reason)}</span><span>{String(item.status)}</span>{item.status === "pending" && <span className="flex gap-3"><button onClick={()=>void run(()=>api(`/attendanceCorrectionRequests/${item.id}`,"PATCH",{status:"approved",attendanceStatus:"present"}),"Correction approved.")} className="text-emerald-300">Approve as present</button><button onClick={()=>void run(()=>api(`/attendanceCorrectionRequests/${item.id}`,"PATCH",{status:"rejected"}),"Correction rejected.")} className="text-red-300">Reject</button></span>}</div>} />}
      </Card>}

      {show("leaveRequests") && <Card title="Leave" icon={CalendarCheck}>
        <LeaveApplicationForm onSubmit={submitLeave} submitting={leaveSubmitting}/>
        <Rows {...rowsProps} module="leaveRequests" empty="No leave applications." render={item => <div className="flex flex-wrap justify-between gap-2"><span>{String(item.employeeId || user?.entityId || "Staff ID unavailable")} · {String(item.employeeName || "Employee")} · {String(item.leaveType)} · {String(item.startDate)} – {String(item.endDate)} · {String(item.reason)}</span><span className="capitalize">{String(item.status)}{item.reviewedBy ? ` · reviewed ${displayDate(item.reviewedAt)}` : ""}</span>{Boolean(item.response) && <p className="w-full text-xs text-[var(--portal-muted)]">HR remark: {String(item.response)}</p>}{manager && item.status === "pending" && <div className="flex w-full gap-2"><textarea data-testid="leave-review-remark" value={approvalRemarks[item.id] || ""} onChange={event=>setApprovalRemarks(current=>({...current,[item.id]:event.target.value}))} placeholder="Approval or rejection remark (optional)" className={inputClass}/><button onClick={()=>void run(()=>api(`/leaveRequests/${item.id}`,"PATCH",{status:"approved",response:approvalRemarks[item.id] || ""}),"Leave approved.")} className="text-emerald-300">Approve</button><button onClick={()=>void run(()=>api(`/leaveRequests/${item.id}`,"PATCH",{status:"rejected",response:approvalRemarks[item.id] || ""}),"Leave rejected.")} className="text-red-300">Reject</button></div>}</div>} />
      </Card>}

      {show("employeeTasks") && <Card title="Assigned tasks" icon={ClipboardList}>
        {manager && <form onSubmit={event=>void submit(event,()=>api("/employeeTasks","POST",{...task,assigneeEmployeeIds:task.assigneeUids.split(/[\s,]+/).filter(Boolean)}),"Task assigned.")} className="grid gap-2"><input required value={task.title} onChange={event=>setTask({...task,title:event.target.value})} placeholder="Task title" className={inputClass}/><textarea value={task.description} onChange={event=>setTask({...task,description:event.target.value})} placeholder="Description" className={inputClass}/><div className="grid gap-2 sm:grid-cols-3"><input value={task.assigneeUids} onChange={event=>setTask({...task,assigneeUids:event.target.value})} placeholder="Assignee Staff IDs" className={inputClass}/><input type="date" value={task.deadline} onChange={event=>setTask({...task,deadline:event.target.value})} className={inputClass}/><select value={task.priority} onChange={event=>setTask({...task,priority:event.target.value})} className={inputClass}><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option></select></div><button disabled={busy} className="rounded-lg bg-[var(--portal-accent)] px-4 py-2 text-white">Assign task</button></form>}
        <Rows {...rowsProps} module="employeeTasks" empty="No assigned tasks." render={item => <div className="flex flex-wrap items-center justify-between gap-2"><div><b>{String(item.title)}</b><p className="text-[var(--portal-muted)]">{manager ? `${String(item.employeeId || "Staff ID unavailable")} · ` : ""}{String(item.description || "")} · Due {String(item.deadline || "—")}</p></div>{!manager && <select value={String(item.status)} onChange={event=>void run(()=>api(`/employeeTasks/${item.id}`,"PATCH",{status:event.target.value}),"Task updated.")} className="rounded-lg border border-[var(--portal-border)] bg-slate-800 p-2"><option value="open">Open</option><option value="in_progress">In progress</option><option value="completed">Completed</option></select>}<span className="capitalize">{String(item.status)}</span></div>} />
      </Card>}

      {show("dailyReports") && <Card title="Daily work report" icon={FileText}>
        <form onSubmit={event=>void submit(event,()=>api("/dailyReports","POST",report),"Daily report submitted.")} className="space-y-2"><textarea required minLength={10} value={report.description} onChange={event=>setReport({...report,description:event.target.value})} placeholder="Work description" className={inputClass}/><div className="grid gap-2 sm:grid-cols-2"><textarea value={report.completedTasks} onChange={event=>setReport({...report,completedTasks:event.target.value})} placeholder="Completed tasks" className={inputClass}/><textarea value={report.pendingTasks} onChange={event=>setReport({...report,pendingTasks:event.target.value})} placeholder="Pending tasks" className={inputClass}/></div><textarea value={report.challenges} onChange={event=>setReport({...report,challenges:event.target.value})} placeholder="Challenges" className={inputClass}/><button disabled={busy} className="rounded-lg bg-[var(--portal-accent)] px-4 py-2 text-white">Submit report</button></form>
        <Rows {...rowsProps} module="dailyReports" empty="No submitted reports." render={item=><div className="space-y-2"><p>{String(item.employeeId || user?.entityId || "Staff ID unavailable")} · {String(item.employeeName || "Employee")} · {displayDate(item.createdAt)} · {String(item.description)}</p><p>Completed: {String(item.completedTasks || "—")} · Pending: {String(item.pendingTasks || "—")} · Challenges: {String(item.challenges || "—")}</p>{manager && <div className="flex gap-2"><input value={reportRemark} onChange={event=>setReportRemark(event.target.value)} placeholder="Review remarks" className={inputClass}/><button onClick={()=>void run(()=>api(`/dailyReports/${item.id}`,"PATCH",{reviewRemarks:reportRemark}),"Report review saved.")} className="text-cyan-300">Save review</button></div>}{Boolean(item.reviewRemarks) && <p className="text-[var(--portal-muted)]">Review: {String(item.reviewRemarks)}</p>}</div>} />
        {manager && <div className="mt-6 border-t border-[var(--portal-border)] pt-5"><h3 className="mb-3 font-semibold">Customer Project Reports</h3><Rows {...rowsProps} module="customerDailyReports" empty="No customer project reports." render={item=><div className="space-y-1"><p>{String(item.customerId || "Customer")} · {String(item.projectTitle || "Project")} · {displayDate(item.createdAt)}</p><p className="whitespace-pre-wrap text-[var(--portal-muted)]">{String(item.description || "")}</p></div>} /></div>}
      </Card>}

      {(show("staffQueries") || show("customerQueries")) && <Card title={section === "customerQueries" ? "Customer Queries" : section === "staffQueries" ? "Staff Queries" : "Queries"} icon={MessageCircle}>
        {!section && <form onSubmit={event=>void submit(event,()=>api("/employeeQueries","POST",query),"Query submitted to HR.")} className="grid gap-2"><input required value={query.subject} onChange={event=>setQuery({...query,subject:event.target.value})} placeholder="Subject" className={inputClass}/><select value={query.category} onChange={event=>setQuery({...query,category:event.target.value})} className={inputClass}><option value="general">General</option><option value="payroll">Payroll</option><option value="leave">Leave</option><option value="workplace">Workplace</option></select><textarea required minLength={10} value={query.description} onChange={event=>setQuery({...query,description:event.target.value})} placeholder="Describe your query" className={inputClass}/><button disabled={busy} className="rounded-lg bg-[var(--portal-accent)] px-4 py-2 text-white">Submit query</button></form>}
        {show("staffQueries") && <Rows {...rowsProps} module="employeeQueries" empty="No staff queries." render={item=><div className="space-y-2"><p><b>{String(item.employeeName || item.employeeId || "Employee")}: {String(item.subject)}</b> · <span className="capitalize">{String(item.status)}</span></p><p>{String(item.description)}</p>{Array.isArray(item.responses) && item.responses.map((response,index)=><p key={index} className="text-[var(--portal-muted)]">Reply: {String((response as Record<string, unknown>).body || "")}</p>)}{manager && <div className="flex flex-wrap gap-2"><input value={managerUid} onChange={event=>setManagerUid(event.target.value)} placeholder="Response" className={inputClass}/><button onClick={()=>void run(()=>api(`/employeeQueries/${item.id}`,"PATCH",{status:"in_progress",response:managerUid}),"Staff query updated.")} className="text-cyan-300">Reply</button><button onClick={()=>void run(()=>api(`/employeeQueries/${item.id}`,"PATCH",{status:"resolved"}),"Staff query resolved.")} className="text-emerald-300">Resolve</button></div>}</div>} />}
        {show("customerQueries") && <Rows {...rowsProps} module="customerQueries" empty="No customer queries." render={item=><div className="space-y-2"><p><b>{String(item.subject)}</b> · {String(item.customerId)} · <span className="capitalize">{String(item.status)}</span></p><p>{String(item.description)}</p>{Array.isArray(item.responses) && item.responses.map((response,index)=><p key={index} className="text-[var(--portal-muted)]">Reply: {String((response as Record<string, unknown>).body || "")}</p>)}<div className="flex gap-2"><input value={managerUid} onChange={event=>setManagerUid(event.target.value)} placeholder="Response" className={inputClass}/><button onClick={()=>void run(()=>api(`/customerQueries/${item.id}`,"PATCH",{status:"in_progress",response:managerUid}),"Customer query updated.")} className="text-cyan-300">Reply</button><button onClick={()=>void run(()=>api(`/customerQueries/${item.id}`,"PATCH",{status:"resolved",response:managerUid}),"Customer query resolved.")} className="text-emerald-300">Resolve</button></div></div>} />}
      </Card>}

      {show("employeeDocuments") && <Card title="Documents" icon={UploadCloud}>
        {manager && <input value={documentEmployeeId} onChange={event=>setDocumentEmployeeId(event.target.value)} placeholder="Staff ID (leave blank for your own documents)" className={inputClass}/>}
        <select value={documentCategory} onChange={event=>setDocumentCategory(event.target.value)} className={inputClass}><option value="other">Other</option><option value="identity">Identity</option><option value="employment">Employment</option><option value="leave">Leave</option><option value="performance">Performance</option><option value="training">Training</option></select>
        <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-[var(--portal-border)] px-4 py-2"><UploadCloud className="h-4 w-4"/>Upload private document<input type="file" className="sr-only" onChange={event=>void uploadDocument(event.target.files?.[0])}/></label>
        <Rows {...rowsProps} module="employeeDocuments" empty="No employee documents." render={item=><button onClick={()=>void downloadDocument(String(item.storagePath),String(item.name))} className="text-left text-cyan-300 underline">{String(item.employeeId || user?.entityId || "Staff ID unavailable")} · {String(item.name)} · {displayDate(item.createdAt)}</button>} />
      </Card>}

      {show("announcements") && <Card title="Announcements" icon={Megaphone}>
        {manager && <form onSubmit={event=>void submit(event,()=>api("/announcements","POST",announcement),"Announcement published.")} className="grid gap-2"><input required value={announcement.title} onChange={event=>setAnnouncement({...announcement,title:event.target.value})} placeholder="Announcement title" className={inputClass}/><textarea required value={announcement.body} onChange={event=>setAnnouncement({...announcement,body:event.target.value})} placeholder="Announcement" className={inputClass}/><button disabled={busy} className="rounded-lg bg-[var(--portal-accent)] px-4 py-2 text-white">Publish</button></form>}
        <Rows {...rowsProps} module="announcements" empty="No announcements." render={item=><div><b>{String(item.title)}</b><p>{String(item.body)}</p><small className="text-[var(--portal-muted)]">{displayDate(item.createdAt)} · {item.active === false ? "Unpublished" : "Published"}</small>{manager && <><button onClick={()=>{const title=window.prompt("Edit announcement title",String(item.title||""));if(title===null)return;const body=window.prompt("Edit announcement text",String(item.body||""));if(body===null)return;void run(()=>api(`/announcements/${item.id}`,"PATCH",{title,body}),"Announcement updated.");}} className="ml-3 text-cyan-300">Edit</button><button onClick={()=>void run(()=>api(`/announcements/${item.id}`,"PATCH",{active:item.active===false}),item.active===false?"Announcement published.":"Announcement unpublished.")} className="ml-3 text-cyan-300">{item.active===false?"Publish":"Unpublish"}</button></>}</div>} />
      </Card>}

      {manager && show("performanceReviews") && <Card title="Performance reviews" icon={ClipboardList}>
        <form onSubmit={event=>void submit(event,()=>api("/performanceReviews","POST",{...review,rating:Number(review.rating)}),"Review saved.")} className="grid gap-2 sm:grid-cols-2"><input required value={review.employeeId} onChange={event=>setReview({...review,employeeId:event.target.value})} placeholder="Staff ID" className={inputClass}/><select value={review.rating} onChange={event=>setReview({...review,rating:event.target.value})} className={inputClass}><option value="1">1</option><option value="2">2</option><option value="3">3</option><option value="4">4</option><option value="5">5</option></select><textarea required value={review.notes} onChange={event=>setReview({...review,notes:event.target.value})} placeholder="Review notes" className={inputClass}/><label className="flex items-center gap-2 text-sm text-[var(--portal-muted)] sm:col-span-2"><input type="checkbox" checked={review.employeeVisible} onChange={event=>setReview({...review,employeeVisible:event.target.checked})}/> Make this review visible to the employee</label><button className="rounded-lg bg-[var(--portal-accent)] px-4 py-2 text-white sm:col-span-2">Save review</button></form>
        <Rows {...rowsProps} module="performanceReviews" empty="No review records." render={item=><p>{String(item.employeeId)} · {String(item.rating)}/5 · {String(item.notes)}</p>} />
      </Card>}

      {manager && show("auditLogs") && <Card title="Employee activity" icon={ClipboardList}><Rows {...rowsProps} module="auditLogs" empty="No permitted employee activity has been recorded." render={item=><p>{String(item.action)} · {String(item.employeeId || item.targetId)} · {displayDate(item.createdAt)}</p>} /></Card>}

      {finance && <Card title="Payroll records" icon={FileText}>
        <form onSubmit={event=>void submit(event,()=>api("/payroll","POST",{...payroll,amount:Number(payroll.amount)}),"Payroll record created.")} className="grid gap-2 sm:grid-cols-2"><input required value={payroll.employeeId} onChange={event=>setPayroll({...payroll,employeeId:event.target.value})} placeholder="Staff ID" className={inputClass}/><input required value={payroll.period} onChange={event=>setPayroll({...payroll,period:event.target.value})} placeholder="Pay period" className={inputClass}/><input required type="number" min="0.01" step="0.01" value={payroll.amount} onChange={event=>setPayroll({...payroll,amount:event.target.value})} placeholder="Amount" className={inputClass}/><button className="rounded-lg bg-[var(--portal-accent)] px-4 py-2 text-white sm:col-span-2">Create payroll record</button></form>
        <Rows {...rowsProps} module="payroll" empty="No payroll records." render={item=><div className="flex justify-between gap-2"><span>{String(item.employeeId)} · {String(item.period)} · {String(item.currency)} {String(item.amount)}</span><span className="capitalize">{String(item.status)}</span></div>} />
      </Card>}
      {finance && <Card title="Financial activity" icon={FileText}><Rows {...rowsProps} module="auditLogs" empty="No financial activity recorded." render={item=><p>{String(item.action)} · {String(item.targetId)} · {displayDate(item.createdAt)}</p>} /></Card>}
    </div>}
  </main>;
}
