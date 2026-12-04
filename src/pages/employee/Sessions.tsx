import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { listEmployeeSessions, revokeEmployeeSession, revokeOtherEmployeeSessions } from "@/services/employee.service";

type Session = { id: string; deviceLabel: string; userAgent: string; createdAt: string | null; lastSeenAt: string | null; status: string; source: string };

export default function EmployeeSessions() {
  const [items, setItems] = useState<Session[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const navigate = useNavigate();

  async function reload() {
    try { setItems(await listEmployeeSessions()); setError(""); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to load device sessions."); }
    finally { setLoading(false); }
  }

  useEffect(() => { void reload(); }, []);

  async function revoke(id: string) {
    setBusy(id);
    try { await revokeEmployeeSession(id); await reload(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Could not revoke device."); }
    finally { setBusy(""); }
  }

  async function revokeOthers() {
    if (!window.confirm("Sign out every other AiraSpark™ browser and device? This current session will stay signed in.")) return;
    setBusy("others");
    try {
      const count = await revokeOtherEmployeeSessions();
      setError("");
      await reload();
      if (count === 0) setError("There were no other active sessions to revoke.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not revoke other devices."); }
    finally { setBusy(""); }
  }

  return <main className="min-h-screen bg-slate-950 px-4 py-8 text-white sm:px-8"><div className="mx-auto max-w-3xl"><Link to="/employee" className="text-sm text-cyan-300">← Employee profile</Link><div className="mt-5 flex flex-wrap items-end justify-between gap-4"><div><h1 className="text-3xl font-bold">Devices and sessions</h1><p className="mt-2 text-sm text-slate-400">Review browsers and devices signed in to your AiraSpark™ account.</p></div><button disabled={busy !== ""} onClick={() => void revokeOthers()} className="rounded-xl border border-amber-400/30 px-4 py-2.5 text-sm text-amber-100 disabled:opacity-50">{busy === "others" ? "Revoking…" : "Sign out other devices"}</button></div>{error && <p role="alert" className="mt-5 rounded-xl bg-red-950 p-4 text-red-200">{error}</p>}{loading ? <p className="mt-8 text-slate-400">Loading sessions…</p> : <div className="mt-6 space-y-3">{items.map(item => <article key={item.id} className="rounded-2xl border border-slate-800 bg-slate-900 p-5"><div className="flex flex-wrap items-start justify-between gap-4"><div><p className="font-semibold">{item.deviceLabel || "Employee device"}</p><p className="mt-1 break-all text-xs text-slate-500">{item.userAgent || item.source}</p><p className="mt-3 text-xs text-slate-400">Last active: {item.lastSeenAt ? new Date(item.lastSeenAt).toLocaleString() : "Unknown"}</p><span className={`mt-2 inline-flex rounded-full px-2.5 py-1 text-xs ${item.status === "active" ? "bg-emerald-900 text-emerald-200" : "bg-slate-800 text-slate-400"}`}>{item.status}</span></div>{item.status === "active" && <button disabled={busy !== ""} onClick={() => void revoke(item.id)} className="rounded-xl border border-red-400/30 px-4 py-2 text-sm text-red-200 disabled:opacity-50">{busy === item.id ? "Revoking…" : "Revoke session"}</button>}</div></article>)}{items.length === 0 && <p className="rounded-2xl border border-slate-800 p-8 text-center text-slate-400">No registered device sessions.</p>}</div>}<button onClick={() => navigate("/login")} className="mt-6 text-sm text-cyan-300 underline">Return to sign-in</button></div></main>;
}
