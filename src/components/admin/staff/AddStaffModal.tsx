import { useRef, useState, type FormEvent } from "react";
import StaffLoginQrModal, { type StaffLoginQrTarget } from "@/components/admin/staff/StaffLoginQrModal";
import { createStaff } from "@/services/staff.service";
import { createStaffWithValidation, STAFF_ACCESS_ROLES, STAFF_DEPARTMENTS, type StaffFormInput } from "../../../../shared/staffValidation.js";

interface Props {
  open: boolean;
  onClose: () => void;
  onCreated?: () => void;
  canManageQr?: boolean;
  canAssignRoles?: boolean;
}

const emptyForm: StaffFormInput = {
  name: "", email: "", phone: "", department: "", employeeRole: "STAFF",
  joiningDate: "", referenceName: "", status: "Active",
};

const inputClass = "mt-2 w-full rounded-xl border border-gray-700 bg-gray-800 p-3 text-white outline-none focus:border-blue-500";

export default function AddStaffModal({ open, onClose, onCreated, canManageQr = true, canAssignRoles = false }: Props) {
  const [form, setForm] = useState<StaffFormInput>(emptyForm);
  const [errors, setErrors] = useState<Partial<Record<keyof StaffFormInput, string>>>({});
  const [formError, setFormError] = useState("");
  const [loading, setLoading] = useState(false);
  const [successEmployeeId, setSuccessEmployeeId] = useState("");
  const [createdStaff, setCreatedStaff] = useState<StaffLoginQrTarget | null>(null);
  const submissionLocked = useRef(false);

  function update<K extends keyof StaffFormInput>(field: K, value: StaffFormInput[K]) {
    setForm(current => ({ ...current, [field]: value }));
    setErrors(current => ({ ...current, [field]: undefined }));
    setFormError("");
  }

  async function handleCreateStaff(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submissionLocked.current) return;
    submissionLocked.current = true;
    setLoading(true);
    setErrors({});
    setFormError("");
    setSuccessEmployeeId("");

    try {
      const created = await createStaffWithValidation(form, async values => await createStaff(values));
      const employeeId = created.employeeId || created.staffId;
      const staffTarget: StaffLoginQrTarget = {
        id: created.id,
        staffId: employeeId,
        name: String(form.name || "").replace(/[\u200B-\u200D\uFEFF]/g, "").trim(),
        email: String(form.email || "").trim(),
        referenceName: String(form.referenceName || "").trim(),
        role: created.role || (canAssignRoles ? form.employeeRole as StaffLoginQrTarget["role"] : "STAFF"),
        temporaryPassword: created.temporaryPassword,
        active: form.status === "Active",
        sourceType: "staff",
      };

      setForm({ ...emptyForm });
      onCreated?.();
      setCreatedStaff(staffTarget);
    } catch (error) {
      const cause = error as Error & { fieldErrors?: Partial<Record<keyof StaffFormInput, string>> };
      if (cause.fieldErrors) setErrors(cause.fieldErrors);
      else setFormError(cause.message || "Staff could not be created. Check your connection and try again.");
    } finally {
      submissionLocked.current = false;
      setLoading(false);
    }
  }

  if (!open) return null;
  if (createdStaff) {
    return <StaffLoginQrModal open staff={createdStaff} autoGenerate={createdStaff.active && canManageQr} canManageQr={canManageQr} onClose={() => { setCreatedStaff(null); onClose(); }} />;
  }

  const fieldError = (field: keyof StaffFormInput) => errors[field]
    ? <span role="alert" className="mt-1 block text-xs text-red-300">{errors[field]}</span>
    : null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/60 p-4 backdrop-blur-sm">
      <div className="my-6 w-full max-w-xl rounded-2xl border border-gray-700 bg-gray-900 p-6 sm:p-8">
        <div className="mb-6 flex items-center justify-between">
          <h2 className="text-2xl font-bold text-white">Create Staff</h2>
          <button type="button" onClick={onClose} disabled={loading} aria-label="Close" className="text-2xl text-gray-400 hover:text-white disabled:opacity-50">×</button>
        </div>

        {successEmployeeId && <p role="status" className="mb-5 rounded-xl border border-emerald-700/50 bg-emerald-500/10 p-4 text-sm text-emerald-200">Staff created successfully. Permanent Employee ID: <strong className="font-mono">{successEmployeeId}</strong></p>}
        {formError && <p role="alert" className="mb-5 rounded-xl border border-red-700/50 bg-red-500/10 p-4 text-sm text-red-200">{formError}</p>}

        <form onSubmit={handleCreateStaff} noValidate className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block text-sm text-gray-300">Full name
              <input required maxLength={120} autoComplete="name" value={form.name} onChange={event => update("name", event.target.value)} aria-invalid={Boolean(errors.name)} className={inputClass}/>
              {fieldError("name")}
            </label>
            <label className="block text-sm text-gray-300">Official email
              <input required type="email" maxLength={254} autoComplete="email" value={form.email} onChange={event => update("email", event.target.value)} aria-invalid={Boolean(errors.email)} className={inputClass}/>
              {fieldError("email")}
            </label>
            <label className="block text-sm text-gray-300">Phone (optional)
              <input type="tel" maxLength={40} autoComplete="tel" value={form.phone} onChange={event => update("phone", event.target.value)} aria-invalid={Boolean(errors.phone)} className={inputClass}/>
              {fieldError("phone")}
            </label>
            <label className="block text-sm text-gray-300">Department
              <select required value={form.department} onChange={event => update("department", event.target.value)} aria-invalid={Boolean(errors.department)} className={inputClass}>
                <option value="" disabled>Select a department</option>
                {STAFF_DEPARTMENTS.map(department => <option key={department} value={department}>{department}</option>)}
              </select>
              {fieldError("department")}
            </label>
            <label className="block text-sm text-gray-300">Employee Role
              <select required disabled={!canAssignRoles} value={canAssignRoles ? form.employeeRole : "STAFF"} onChange={event => update("employeeRole", event.target.value)} aria-invalid={Boolean(errors.employeeRole)} className={inputClass}>
                {STAFF_ACCESS_ROLES.filter(employeeRole => canAssignRoles || employeeRole.value === "STAFF").map(employeeRole => <option key={employeeRole.value} value={employeeRole.value}>{employeeRole.label}</option>)}
              </select>
              {fieldError("employeeRole")}
            </label>
            <label className="block text-sm text-gray-300">Joining date
              <input required type="date" value={form.joiningDate} onChange={event => update("joiningDate", event.target.value)} aria-invalid={Boolean(errors.joiningDate)} className={inputClass}/>
              {fieldError("joiningDate")}
            </label>
          </div>

          <label className="block text-sm text-gray-300">Reference Name (optional)
            <input maxLength={120} value={form.referenceName} onChange={event => update("referenceName", event.target.value)} placeholder="Ex: Ravi" className={inputClass}/>
            {fieldError("referenceName")}
          </label>

          <label className="block text-sm text-gray-300">Status
            <select value={form.status} onChange={event => update("status", event.target.value)} aria-invalid={Boolean(errors.status)} className={inputClass}>
              <option>Active</option><option>Inactive</option>
            </select>
            {fieldError("status")}
          </label>

          <div className="rounded-xl border border-blue-700/40 bg-blue-500/10 p-4">
            <p className="text-sm text-blue-300">A permanent STF-YYYY-NNN employee ID is generated when you create the profile. New employees default to Normal Staff; only Admin can assign another employee role.</p>
          </div>

          <div className="flex justify-end gap-3">
            <button type="button" onClick={onClose} disabled={loading} className="rounded-xl border border-gray-700 px-6 py-3 text-white disabled:opacity-50">Cancel</button>
            <button type="submit" disabled={loading} className="rounded-xl bg-blue-600 px-6 py-3 text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50">{loading ? "Creating..." : "Create Staff"}</button>
          </div>
        </form>
      </div>
    </div>
  );
}
