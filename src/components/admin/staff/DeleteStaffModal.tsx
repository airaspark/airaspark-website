import { deleteStaff, permanentlyDeleteStaff, type Staff } from "@/services/staff.service";
import { useState } from "react";

interface Props {
  open: boolean;
  staff: Staff | null;
  onClose: () => void;
  onDeleted: () => void;
  canPermanentlyDelete?: boolean;
}

export default function DeleteStaffModal({
  open,
  staff,
  onClose,
  onDeleted,
  canPermanentlyDelete = false,
}: Props) {
  const [confirmation, setConfirmation] = useState("");
  if (!open || !staff) return null;

 async function handleDelete() {
  if (!staff) return;

  try {
      await deleteStaff(staff.id, staff.sourceType);

    alert("Staff access deactivated. Historical records were preserved.");

    onDeleted();
    onClose();
  } catch (err) {
    console.error(err);
    alert("Failed to deactivate staff.");
  }
}

 async function handlePermanentDelete() {
  if (!staff || confirmation.trim() !== (staff.employeeId || staff.staffId)) return;
  try {
    await permanentlyDeleteStaff(staff.id, staff.sourceType);
    alert("Employee profile deleted. Attendance, leave, reports and audit history were retained.");
    onDeleted();
    onClose();
  } catch (err) {
    console.error(err);
    alert(err instanceof Error ? err.message : "Failed to delete employee profile.");
  }
 }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">

      <div className="w-full max-w-md rounded-2xl border border-red-800 bg-gray-900 p-8">

        <h2 className="text-2xl font-bold text-red-500">
          Deactivate Staff
        </h2>

        <p className="mt-4 text-gray-300">
          Are you sure you want to deactivate access for
        </p>

        <p className="mt-2 text-lg font-semibold">
          {staff.employeeId || staff.staffId}
        </p>

        <p className="text-gray-400">
          {staff.name || "Unnamed Staff"}
        </p>

        <p className="mt-6 text-sm text-red-400">
          This preserves the employee record and history. Their account access will be revoked.
        </p>

        <div className="mt-8 flex justify-end gap-3">

          <button
            onClick={onClose}
            className="rounded-xl border border-gray-700 px-6 py-3"
          >
            Cancel
          </button>

          <button
            onClick={handleDelete}
            className="rounded-xl bg-red-600 px-6 py-3 hover:bg-red-700"
          >
            Deactivate
          </button>

        </div>

        {canPermanentlyDelete && <div className="mt-7 border-t border-red-900/70 pt-5">
          <label className="block text-sm text-gray-300">To permanently delete this employee profile, type <span className="font-mono text-white">{staff.employeeId || staff.staffId}</span>.
            <input value={confirmation} onChange={event => setConfirmation(event.target.value)} className="mt-2 w-full rounded-xl border border-red-900 bg-gray-950 p-3 text-white" />
          </label>
          <button disabled={confirmation.trim() !== (staff.employeeId || staff.staffId)} onClick={() => void handlePermanentDelete()} className="mt-3 w-full rounded-xl border border-red-600 px-5 py-3 font-semibold text-red-200 disabled:opacity-40">Permanently delete profile</button>
        </div>}

      </div>

    </div>
  );
}
