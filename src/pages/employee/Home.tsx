import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { signOut } from "@/services/auth.service";
import { checkEmployeeSession, getMyEmployeeProfile } from "@/services/employee.service";
import type { EmployeeProfile } from "@/types/employee";
import { EMPLOYEE_ROLE_LABELS } from "../../../shared/aeisPermissions.js";

export default function EmployeeHome() {
  const [employee, setEmployee] = useState<EmployeeProfile | null>(null);
  const [error, setError] = useState("");
  const navigate = useNavigate();

  useEffect(() => {
    let active = true;
    void getMyEmployeeProfile().then(value => {
      if (active) setEmployee(value);
    }).catch(cause => {
      if (active) setError(cause instanceof Error ? cause.message : "Could not load employee profile.");
    });
    const timer = window.setInterval(() => {
      void checkEmployeeSession().then(isActive => {
        if (!isActive) {
          void signOut();
          navigate("/login", { replace: true });
        }
      }).catch(() => { /* transient connectivity should not sign out an employee */ });
    }, 20_000);
    return () => { active = false; window.clearInterval(timer); };
  }, [navigate]);

  return <main className="min-h-screen bg-slate-950 px-4 py-8 text-white sm:px-8"><div className="mx-auto max-w-3xl"><div className="flex items-center justify-between"><button onClick={() => navigate("/portal")} className="text-sm text-cyan-300">← Portal home</button><button onClick={() => void signOut().then(() => navigate("/login"))} className="text-sm text-slate-400">Sign out</button></div>{error ? <p role="alert" className="mt-8 rounded-xl border border-amber-500/30 bg-amber-500/10 p-5 text-amber-100">{error}</p> : !employee ? <p className="mt-8 text-slate-400">Loading employee profile…</p> : <section className="mt-6 overflow-hidden rounded-3xl border border-slate-800 bg-slate-900"><div className="h-32 bg-gradient-to-r from-cyan-700 to-blue-900"/><div className="px-6 pb-7"><div className="-mt-12 flex items-end gap-4">{employee.photoUrl ? <img src={employee.photoUrl} alt="" className="h-24 w-24 rounded-2xl border-4 border-slate-900 object-cover"/> : <div className="grid h-24 w-24 place-items-center rounded-2xl border-4 border-slate-900 bg-cyan-900 text-3xl">{employee.fullName.charAt(0)}</div>}<div className="pb-2"><p className="text-xs font-semibold uppercase tracking-widest text-cyan-300">{employee.employeeId}</p><h1 className="text-2xl font-bold">{employee.fullName}</h1></div></div><p className="mt-3 text-slate-300">{EMPLOYEE_ROLE_LABELS[employee.role] || "Normal Staff"} · {employee.department}</p><div className="mt-5 flex flex-wrap gap-3"><Link to="/employee/sessions" className="inline-flex rounded-xl border border-cyan-400/30 px-4 py-2 text-sm text-cyan-200">Manage devices and sessions</Link><Link to="/employee/authenticator" className="inline-flex rounded-xl border border-cyan-400/30 px-4 py-2 text-sm text-cyan-200">Authenticator settings</Link><Link to="/employee/history" className="inline-flex rounded-xl border border-cyan-400/30 px-4 py-2 text-sm text-cyan-200">Login history</Link>{employee.permissions?.includes("employee.write") && <Link to="/employee/manage" className="inline-flex rounded-xl border border-cyan-400/30 px-4 py-2 text-sm text-cyan-200">Manage employees</Link>}</div><div className="mt-6 grid gap-4 rounded-2xl bg-slate-800/60 p-5 sm:grid-cols-2"><div><p className="text-xs text-slate-400">Official email</p><p className="mt-1 break-all">{employee.officialEmail}</p></div><div><p className="text-xs text-slate-400">Joining date</p><p className="mt-1">{employee.joiningDate}</p></div><div><p className="text-xs text-slate-400">Phone</p><p className="mt-1">{employee.phone || "Not provided"}</p></div><div><p className="text-xs text-slate-400">Status</p><p className="mt-1 capitalize">{employee.status}</p></div></div></div></section>}</div></main>;
}
