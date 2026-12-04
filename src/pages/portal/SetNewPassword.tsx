import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { useAuthContext } from "@/contexts/AuthContext";
import { completeRequiredPasswordChange } from "@/services/auth.service";
import { ROLE_DASHBOARD_PATHS } from "@/utils/constants";
import { validateStrongPassword } from "../../../shared/passwordPolicy.js";

export default function SetNewPassword() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { refreshProfile } = useAuthContext();
  const [newPassword, setNewPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError("");
    const strengthError = validateStrongPassword(newPassword);
    if (strengthError) { setError(strengthError); return; }
    if (newPassword !== confirmation) { setError("The new passwords do not match."); return; }
    setSubmitting(true);
    try {
      await completeRequiredPasswordChange(newPassword);
      await refreshProfile();
      navigate(ROLE_DASHBOARD_PATHS[user?.role || "staff"] || "/portal", { replace: true });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update your password. Try again.");
    } finally { setSubmitting(false); }
  }

  return <main className="grid min-h-screen place-items-center bg-slate-950 px-4 py-10 text-white"><section className="w-full max-w-lg rounded-2xl border border-slate-700 bg-slate-900 p-6 shadow-2xl sm:p-8"><p className="text-xs font-semibold uppercase tracking-[.2em] text-cyan-300">AiraSpark™ account security</p><h1 className="mt-3 text-2xl font-bold">Set a new password</h1><p className="mt-2 text-sm leading-6 text-slate-300">Your temporary password must be replaced before you can open your employee portal.{user?.entityId && <span className="mt-2 block">Staff ID: <strong className="font-mono text-white">{user.entityId}</strong></span>}</p>{error && <p role="alert" className="mt-4 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-200">{error}</p>}<form onSubmit={submit} className="mt-6 space-y-4"><label className="block text-sm text-slate-300">New password<input type="password" autoComplete="new-password" required value={newPassword} onChange={event=>setNewPassword(event.target.value)} className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-950 p-3 text-white"/></label><label className="block text-sm text-slate-300">Confirm new password<input type="password" autoComplete="new-password" required value={confirmation} onChange={event=>setConfirmation(event.target.value)} className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-950 p-3 text-white"/></label><p className="text-xs text-slate-400">Use at least 12 characters with uppercase and lowercase letters, a number, and a symbol.</p><button disabled={submitting} className="w-full rounded-xl bg-cyan-600 px-5 py-3 font-semibold disabled:opacity-50">{submitting ? "Updating password…" : "Set password and continue"}</button></form></section></main>;
}
