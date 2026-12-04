import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import QRCode from "qrcode";
import { getEmployeeLoginCredentialStatus, getStaffLoginCredentialStatus, issueEmployeeLoginCredential, issueStaffLoginCredential, revokeEmployeeLoginCredential, revokeStaffLoginCredential } from "@/services/employee.service";
import { formatEmployeeLoginQr } from "@/utils/employeeLoginQr";
import { EMPLOYEE_ROLE_LABELS } from "../../../../shared/aeisPermissions.js";

export interface StaffLoginQrTarget {
  id: string;
  staffId: string;
  name?: string;
  referenceName?: string;
  email?: string;
  temporaryPassword?: string;
  role?: "ADMIN" | "STAFF" | "HR" | "FINANCE" | "MARKETING" | "TECH" | "OPERATIONS";
  active?: boolean;
  sourceType?: "staff" | "employees";
}

interface Props {
  open: boolean;
  staff: StaffLoginQrTarget | null;
  onClose: () => void;
  autoGenerate?: boolean;
  canManageQr?: boolean;
}

function defaultExpiry() {
  const date = new Date();
  date.setDate(date.getDate() + 90);
  return date.toISOString().slice(0, 10);
}

export default function StaffLoginQrModal({ open, staff, onClose, autoGenerate = false, canManageQr = true }: Props) {
  const [expiresAt, setExpiresAt] = useState(defaultExpiry);
  const [active, setActive] = useState(false);
  const [hasCredential, setHasCredential] = useState(false);
  const [existingExpiry, setExistingExpiry] = useState<string | null>(null);
  const [credential, setCredential] = useState("");
  const [png, setPng] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState("");
  const autoGenerationStarted = useRef<string | null>(null);

  useEffect(() => {
    if (!open || !staff) return;
    let cancelled = false;
    setActive(false);
    setHasCredential(false);
    setExistingExpiry(null);
    setCredential("");
    setPng("");
    setError("");
    setCopied("");
    setExpiresAt(defaultExpiry());
    if (!canManageQr) return () => { cancelled = true; };
    if (autoGenerate && autoGenerationStarted.current !== staff.id) {
      autoGenerationStarted.current = staff.id;
      void generate();
      return () => { cancelled = true; };
    }
    if (autoGenerate) return () => { cancelled = true; };
    const statusPromise = staff.sourceType === "employees" ? getEmployeeLoginCredentialStatus(staff.id) : getStaffLoginCredentialStatus(staff.id);
    void statusPromise.then(status => {
      if (cancelled) return;
      setActive(status.active);
      setHasCredential(status.issued);
      setExistingExpiry(status.expiresAt);
    }).catch(cause => {
      if (!cancelled) setError(cause instanceof Error ? cause.message : "Could not load QR status.");
    });
    return () => { cancelled = true; };
  }, [open, staff, autoGenerate, canManageQr]);

  async function copyText(value: string, label: string) {
    try { await navigator.clipboard.writeText(value); setCopied(`${label} copied.`); }
    catch { setError("Clipboard access is unavailable. Select and copy the credential manually."); }
  }

  async function generate() {
    if (!staff) return;
    if (staff.active === false) {
      setError("This Staff account is inactive. Activate it in Staff Management before issuing a login QR.");
      return;
    }
    setLoading(true);
    setError("");
    try {
      let credentialToRender = credential;
      if (!credentialToRender) {
        const issued = staff.sourceType === "employees" ? await issueEmployeeLoginCredential(staff.id, expiresAt) : await issueStaffLoginCredential(staff.id, expiresAt);
        credentialToRender = issued.credential;
        setCredential(credentialToRender);
        setExpiresAt(issued.expiresAt.slice(0, 10));
        setExistingExpiry(issued.expiresAt);
        setActive(true);
        setHasCredential(true);
      }
      const qrPng = await QRCode.toDataURL(formatEmployeeLoginQr(credentialToRender), { width: 640, margin: 3, errorCorrectionLevel: "H" });
      setPng(qrPng);
    } catch (cause) {
      const detail = cause instanceof Error ? cause.message : "QR generation failed.";
      setError(`${autoGenerate ? "Staff was saved; no duplicate Staff record was created. " : ""}${credential ? "The issued credential is retained so PNG generation can be retried. " : "Retry here without creating another Staff account. "}${detail}`);
    } finally {
      setLoading(false);
    }
  }

  async function revoke() {
    if (!staff) return;
    setLoading(true);
    setError("");
    try {
      if (staff.sourceType === "employees") await revokeEmployeeLoginCredential(staff.id);
      else await revokeStaffLoginCredential(staff.id);
      setActive(false);
      setHasCredential(false);
      setExistingExpiry(null);
      setCredential("");
      setPng("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not revoke this Staff QR.");
    } finally {
      setLoading(false);
    }
  }

  if (!open || !staff) return null;
  const name = staff.name || staff.referenceName || "Profile pending";
  const displayExpiry = existingExpiry ? new Date(existingExpiry).toLocaleDateString(undefined, { timeZone: "UTC" }) : null;

  return <div className="fixed inset-0 z-[70] flex items-center justify-center overflow-y-auto bg-black/70 p-4 backdrop-blur-sm"><section role="dialog" aria-modal="true" aria-labelledby="staff-login-qr-title" className="w-full max-w-lg rounded-2xl border border-gray-700 bg-gray-900 p-6 text-white shadow-2xl"><header className="flex items-start justify-between gap-4"><div><h2 id="staff-login-qr-title" className="text-2xl font-bold">{autoGenerate ? "Staff Created Successfully" : "Employee Login QR"}</h2><p className="mt-2 text-sm text-gray-400">{name} · Employee ID {staff.staffId}</p></div><button onClick={onClose} aria-label="Close" className="rounded-lg p-2 text-gray-400 hover:bg-gray-800"><X/></button></header>
    {staff.temporaryPassword && <p className="mt-4 rounded-xl border border-gray-700 bg-gray-800 p-3 text-sm text-gray-300">Temporary password: <span className="font-mono text-white">{staff.temporaryPassword}</span></p>}
    {staff.active === false && <p className="mt-4 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-100">This Staff account is inactive. Its login QR cannot be used until the account is reactivated.</p>}
    {active && !png && <p className="mt-4 rounded-xl border border-cyan-700/40 bg-cyan-500/10 p-3 text-sm text-cyan-100">A QR credential is active{displayExpiry ? ` through ${displayExpiry}` : ""}. The secret QR image is not stored; regenerate it to download a fresh PNG. Regeneration immediately invalidates the prior QR.</p>}
    <div className="mt-4 rounded-xl border border-gray-700 bg-gray-800 p-4"><p className="text-xs uppercase tracking-wide text-gray-400">Official email</p><p className="mt-1 break-all text-sm">{staff.email || "—"}</p><p className="mt-3 text-xs uppercase tracking-wide text-gray-400">Assigned access role</p><p className="mt-1 text-sm">{EMPLOYEE_ROLE_LABELS[staff.role || "STAFF"] || "Normal Staff"}</p>{staff.temporaryPassword && <><p className="mt-3 text-xs uppercase tracking-wide text-gray-400">Temporary password</p><p className="mt-1 break-all font-mono text-lg font-semibold text-white">{staff.temporaryPassword}</p><p className="mt-2 text-xs text-amber-200">Shown once. Share these credentials securely. This password must be changed at first sign-in.</p><div className="mt-3 flex flex-wrap gap-2"><button type="button" onClick={()=>void copyText(staff.staffId,"Staff ID")} className="rounded-lg border border-gray-600 px-3 py-2 text-xs">Copy Staff ID</button><button type="button" onClick={()=>void copyText(staff.temporaryPassword!,"Temporary password")} className="rounded-lg border border-gray-600 px-3 py-2 text-xs">Copy temporary password</button><button type="button" onClick={()=>void copyText(`Staff ID: ${staff.staffId}\nOfficial email: ${staff.email || ""}\nAccess role: ${EMPLOYEE_ROLE_LABELS[staff.role || "STAFF"] || "Normal Staff"}\nTemporary password: ${staff.temporaryPassword}`,"Credentials")} className="rounded-lg border border-gray-600 px-3 py-2 text-xs">Copy all credentials</button></div></>}</div>
    {copied && <p role="status" className="mt-2 text-xs text-emerald-300">{copied}</p>}
    {!active && hasCredential && !png && <p className="mt-4 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-100">A credential exists{displayExpiry ? ` through ${displayExpiry}` : ""}, but is expired or the Staff account is inactive. Revoke it or issue a replacement after reactivation.</p>}
    {error && <p role="alert" className="mt-4 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-200">{error}</p>}
    {canManageQr && <label className="mt-4 block text-sm text-gray-300">QR expiry<input type="date" min={new Date().toISOString().slice(0, 10)} value={expiresAt} onChange={event => setExpiresAt(event.target.value)} className="mt-2 w-full rounded-xl border border-gray-700 bg-gray-800 p-3 text-white"/></label>}
    {png && <div className="mt-4 grid justify-items-center gap-3 rounded-xl bg-white p-4"><img src={png} alt="Employee passwordless login QR code" className="h-64 w-64"/><p className="text-xs text-slate-700">{name} · {staff.staffId} · Expires {displayExpiry}</p><a href={png} download={`airaspark-${staff.staffId}-login-qr.png`} className="rounded-xl bg-blue-600 px-5 py-3 font-semibold text-white hover:bg-blue-700">Download QR as PNG</a></div>}
    {canManageQr && <><p className="mt-4 text-xs leading-5 text-amber-200">Print this QR on the back of the existing physical Staff ID card. Treat it like a password; revoke it if the card is lost.</p><footer className="mt-6 flex flex-wrap justify-end gap-3"><button disabled={loading || staff.active === false} onClick={() => void generate()} className="rounded-xl bg-blue-600 px-5 py-3 font-medium hover:bg-blue-700 disabled:opacity-50">{loading ? "Working…" : credential && !png ? "Retry QR PNG" : active ? "Regenerate QR" : hasCredential ? "Replace QR" : "Generate QR"}</button>{hasCredential && <button disabled={loading} onClick={() => void revoke()} className="rounded-xl border border-red-500/40 px-5 py-3 text-red-200 disabled:opacity-50">Revoke QR</button>}</footer></>}
  </section></div>;
}
