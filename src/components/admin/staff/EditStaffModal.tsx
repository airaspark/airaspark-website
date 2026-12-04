import { useEffect, useState } from "react";
import type { Staff } from "@/services/staff.service";

interface Props {
  open: boolean;
  staff: Staff | null;
  onClose: () => void;
  onSaved: () => void;
  canAssignRoles?: boolean;
}
import { updateStaff } from "@/services/staff.service";
import { assignStaffRole } from "@/services/employee.service";
import { STAFF_ACCESS_ROLES, STAFF_DEPARTMENTS } from "../../../../shared/staffValidation.js";

export default function EditStaffModal({
  open,
  staff,
  onClose,
  onSaved,
  canAssignRoles = false,
}: Props) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [department, setDepartment] = useState("");
  const [status, setStatus] = useState("Active");
  const [role, setRole] = useState<"STAFF" | "HR" | "FINANCE" | "MARKETING" | "TECH" | "OPERATIONS">("STAFF");

  useEffect(() => {
    if (!staff) return;

    setName(staff.name ?? "");
    setEmail(staff.email ?? "");
    setPhone((staff as any).phone ?? "");
    setDepartment(staff.department ?? "");
    setStatus(staff.active ? "Active" : "Inactive");
    setRole(["HR", "FINANCE", "MARKETING", "TECH", "OPERATIONS"].includes(staff.role) ? staff.role as typeof role : "STAFF");
  }, [staff]);

  if (!open || !staff) return null;

  async function handleSave() {
  if (!staff) return;

  try {
    await updateStaff(staff.id, {
      name,
      email,
      phone,
      department,
      active: status === "Active",
      sourceType: staff.sourceType,
    });
    if (canAssignRoles && role !== staff.role) await assignStaffRole(staff.id, role, staff.sourceType);

    alert("Staff updated successfully.");

    onSaved();
    onClose();

  } catch (err) {
    console.error(err);
    alert("Failed to update staff.");
  }
}

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">

      <div className="w-full max-w-xl rounded-2xl border border-gray-700 bg-gray-900 p-8">

        <div className="mb-8 flex items-center justify-between">
          <h2 className="text-2xl font-bold">
            Edit Staff
          </h2>

          <button
            onClick={onClose}
            className="text-2xl text-gray-400 hover:text-white"
          >
            ×
          </button>
        </div>

        <div className="space-y-5">

          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Full Name"
            className="w-full rounded-xl border border-gray-700 bg-gray-800 p-3 outline-none"
          />

          <input
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Email"
            className="w-full rounded-xl border border-gray-700 bg-gray-800 p-3 outline-none"
          />

          <input
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="Phone Number"
            className="w-full rounded-xl border border-gray-700 bg-gray-800 p-3 outline-none"
          />

          <label className="block text-sm text-gray-400">Department
            <select value={department} onChange={(event) => setDepartment(event.target.value)} className="mt-2 w-full rounded-xl border border-gray-700 bg-gray-800 p-3 text-white">
              <option value="" disabled>Select a department</option>
              {STAFF_DEPARTMENTS.map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
          </label>

          <select
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            className="w-full rounded-xl border border-gray-700 bg-gray-800 p-3 outline-none"
          >
            <option>Active</option>
            <option>Inactive</option>
          </select>

          {canAssignRoles && (
            <label className="block text-sm text-gray-400">Employee Role
              <select value={role} onChange={(event) => setRole(event.target.value as typeof role)} className="mt-2 w-full rounded-xl border border-gray-700 bg-gray-800 p-3 text-white">
                {STAFF_ACCESS_ROLES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
              </select>
            </label>
          )}

        </div>

        <div className="mt-8 flex justify-end gap-3">

          <button
            onClick={onClose}
            className="rounded-xl border border-gray-700 px-6 py-3"
          >
            Cancel
          </button>

          <button
            onClick={handleSave}
            className="rounded-xl bg-blue-600 px-6 py-3 hover:bg-blue-700"
          >
            Save Changes
          </button>

        </div>

      </div>

    </div>
  );
}
