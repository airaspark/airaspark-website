import { useEffect, useState } from "react";
import type { Staff } from "@/services/staff.service";
import { resetStaffTemporaryPassword } from "@/services/employee.service";
import { EMPLOYEE_ROLE_LABELS } from "../../../../shared/aeisPermissions.js";

interface Props {
  open: boolean;
  staff: Staff | null;
  onClose: () => void;
  canResetPassword?: boolean;
}

export default function ViewStaffModal({
  open,
  staff,
  onClose,
  canResetPassword = false,
}: Props) {
  const [resetLoading, setResetLoading] = useState(false);
  const [temporaryPassword, setTemporaryPassword] = useState("");
  const [resetError, setResetError] = useState("");
  const [copyMessage, setCopyMessage] = useState("");
  useEffect(() => {
    if (!open) { setTemporaryPassword(""); setResetError(""); setCopyMessage(""); }
  }, [open, staff?.id]);
  if (!open || !staff) return null;

  async function resetPassword() {
    setResetLoading(true); setResetError(""); setTemporaryPassword(""); setCopyMessage("");
    try { const result = await resetStaffTemporaryPassword(staff!.id, staff!.sourceType === "employees" ? "employees" : "staff"); setTemporaryPassword(result.temporaryPassword); }
    catch (error) { setResetError(error instanceof Error ? error.message : "Could not reset the employee password."); }
    finally { setResetLoading(false); }
  }
  async function copyValue(value: string, label: string) {
    try { await navigator.clipboard.writeText(value); setCopyMessage(`${label} copied.`); }
    catch { setCopyMessage("Clipboard unavailable. Select and copy the text manually."); }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">

      <div className="w-full max-w-2xl rounded-3xl border border-gray-700 bg-gray-900 p-8">

        <div className="flex items-center justify-between mb-8">

          <h2 className="text-3xl font-bold">
            Staff Profile
          </h2>

          <button
            onClick={onClose}
            className="text-2xl text-gray-400 hover:text-white"
          >
            ×
          </button>

        </div>

        <div className="flex items-center gap-6 mb-8">

          <div className="flex h-24 w-24 items-center justify-center rounded-full bg-blue-600 text-4xl font-bold">
            {(staff.name || "S").charAt(0).toUpperCase()}
          </div>

          <div>

            <h3 className="text-2xl font-bold">
              {staff.name || "Profile Not Completed"}
            </h3>

            <p className="text-gray-400">
              {staff.employeeId || staff.staffId}
            </p>

          </div>

        </div>

        <div className="grid grid-cols-2 gap-5">

          <InfoCard
            title="Email"
            value={staff.email || "-"}
          />

          <InfoCard
            title="Phone"
            value={(staff as any).phone || "-"}
          />

          <InfoCard
            title="Status"
            value={staff.active ? "Active" : "Inactive"}
          />

          <InfoCard
            title="Employee Role"
            value={EMPLOYEE_ROLE_LABELS[staff.role] || "Normal Staff"}
          />

          <InfoCard title="Department" value={staff.department || "-"} />

        </div>

        {canResetPassword && <div className="mt-6 rounded-xl border border-amber-700/40 bg-amber-500/5 p-5"><h3 className="font-semibold text-amber-100">Temporary password</h3><p className="mt-1 text-sm text-gray-400">Resetting replaces the current password, requires a password change at next sign-in, and revokes existing employee sessions.</p>{resetError && <p role="alert" className="mt-3 text-sm text-red-300">{resetError}</p>}{temporaryPassword && <div className="mt-3 rounded-lg bg-gray-950 p-3"><p className="font-mono text-lg text-white">{temporaryPassword}</p><p className="mt-2 text-xs text-amber-200">Shown once. Share securely; it cannot be retrieved later.</p><div className="mt-3 flex flex-wrap gap-2"><button onClick={()=>void copyValue(staff.staffId,"Staff ID")} className="rounded-lg border border-gray-700 px-3 py-2 text-xs">Copy Staff ID</button><button onClick={()=>void copyValue(temporaryPassword,"Temporary password")} className="rounded-lg border border-gray-700 px-3 py-2 text-xs">Copy temporary password</button><button onClick={()=>void copyValue(`Staff ID: ${staff.staffId}\nOfficial email: ${staff.email}\nTemporary password: ${temporaryPassword}`,"Credentials")} className="rounded-lg border border-gray-700 px-3 py-2 text-xs">Copy credentials</button></div>{copyMessage && <p role="status" className="mt-2 text-xs text-emerald-300">{copyMessage}</p>}</div>}<button disabled={resetLoading} onClick={()=>void resetPassword()} className="mt-3 rounded-xl border border-amber-600/50 px-4 py-2 text-sm text-amber-100 disabled:opacity-50">{resetLoading ? "Resetting…" : temporaryPassword ? "Generate another temporary password" : "Reset Temporary Password"}</button></div>}

        <div className="mt-8 flex justify-end">

          <button
            onClick={onClose}
            className="rounded-xl bg-blue-600 px-8 py-3 hover:bg-blue-700"
          >
            Close
          </button>

        </div>

      </div>

    </div>
  );
}

function InfoCard({
  title,
  value,
}: {
  title: string;
  value: string;
}) {
  return (
    <div className="rounded-xl border border-gray-700 bg-gray-800 p-5">

      <p className="text-sm text-gray-400">
        {title}
      </p>

      <p className="mt-2 text-lg font-semibold">
        {value}
      </p>

    </div>
  );
}
