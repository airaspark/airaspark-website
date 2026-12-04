import { useEffect, useState } from "react";
import { Plus, Search, Users } from "lucide-react";

import AddStaffModal from "@/components/admin/staff/AddStaffModal";
import EditStaffModal from "@/components/admin/staff/EditStaffModal";
import ViewStaffModal from "@/components/admin/staff/ViewStaffModal";
import DeleteStaffModal from "@/components/admin/staff/DeleteStaffModal";
import StaffTable from "@/components/admin/staff/StaffTable";
import StaffLoginQrModal from "@/components/admin/staff/StaffLoginQrModal";
import { useAuth } from "@/hooks/useAuth";
import { filterStaffRecords } from "../../../shared/staffRecords.js";

import {
  getStaff,
  type Staff as StaffType,
} from "@/services/staff.service";

export default function Staff() {
  const { user } = useAuth();
  const isAdmin = String(user?.role || "").toUpperCase() === "ADMIN";
  const [staff, setStaff] = useState<StaffType[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [departmentFilter, setDepartmentFilter] = useState("all");

  // Add Modal
  const [openAddModal, setOpenAddModal] = useState(false);

  // Edit Modal
  const [editingStaff, setEditingStaff] = useState<StaffType | null>(null);
  const [openEditModal, setOpenEditModal] = useState(false);

  // View Modal
  const [viewStaff, setViewStaff] = useState<StaffType | null>(null);
  const [openViewModal, setOpenViewModal] = useState(false);

  // Delete Modal
  const [deleteStaffData, setDeleteStaffData] =
    useState<StaffType | null>(null);
  const [openDeleteModal, setOpenDeleteModal] = useState(false);
  const [qrStaff, setQrStaff] = useState<StaffType | null>(null);

  async function loadStaff() {
    try {
      setLoading(true);
      setLoadError("");

      const data = await getStaff();

      setStaff(data);
    } catch (err) {
      console.error(err);
      setLoadError(err instanceof Error ? err.message : "Could not load employee records. Check your connection and permissions, then retry.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadStaff();
  }, []);

  const visibleStaff = filterStaffRecords(staff, { search, role: roleFilter, department: departmentFilter, status: statusFilter });
  const departments = [...new Set(staff.map((member) => member.department).filter(Boolean))].sort();

  return (
    <>
      <div className="space-y-8">

        {/* Header */}

        <div className="flex items-center justify-between">

          <div>

            <h1 className="text-4xl font-bold text-white">
              Staff Management
            </h1>

            <p className="mt-2 text-gray-400">
              Manage employees, assign work and monitor reports.
            </p>

          </div>

          <button
            onClick={() => setOpenAddModal(true)}
            className="flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-3 font-medium transition hover:bg-blue-700"
          >
            <Plus size={18} />
            Add Staff
          </button>

        </div>

        {/* Search */}

        <div className="relative">

          <Search
            size={20}
            className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-500"
          />

          <div className="grid gap-3 md:grid-cols-[1fr_160px_180px_180px]">
            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search Staff..." className="w-full rounded-2xl border border-gray-700 bg-gray-900 py-4 pl-12 pr-4 outline-none focus:border-blue-500" />
            <select value={roleFilter} onChange={(event) => setRoleFilter(event.target.value)} aria-label="Filter by role" className="rounded-2xl border border-gray-700 bg-gray-900 px-4 py-3 text-white"><option value="all">All roles</option><option value="ADMIN">Admin</option><option value="HR">HR</option><option value="FINANCE">Finance</option><option value="MARKETING">Marketing</option><option value="TECH">Tech</option><option value="OPERATIONS">Operations</option><option value="STAFF">Normal Staff</option></select>
            <select value={departmentFilter} onChange={(event) => setDepartmentFilter(event.target.value)} aria-label="Filter by department" className="rounded-2xl border border-gray-700 bg-gray-900 px-4 py-3 text-white"><option value="all">All departments</option>{departments.map(department=><option key={department} value={department}>{department}</option>)}</select>
            <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} aria-label="Filter by status" className="rounded-2xl border border-gray-700 bg-gray-900 px-4 py-3 text-white"><option value="all">All statuses</option><option value="active">Active</option><option value="inactive">Inactive</option></select>
          </div>

        </div>

        {/* Staff Table */}

        {loadError && staff.length === 0 ? (
          <div role="alert" className="rounded-2xl border border-red-700/50 bg-gray-900 p-8 text-center">
            <p className="text-red-200">Employee records could not be loaded: {loadError}</p>
            <button onClick={loadStaff} className="mt-4 rounded-xl bg-blue-600 px-5 py-2 text-white hover:bg-blue-700">Retry</button>
          </div>
        ) : loading && staff.length === 0 ? (

          <div className="rounded-2xl border border-gray-700 bg-gray-900 py-20 text-center">

            <p className="text-gray-400">
              Loading Staff...
            </p>

          </div>

        ) : staff.length === 0 ? (

          <div className="rounded-3xl border border-dashed border-gray-700 bg-gray-900 py-24">

            <div className="flex flex-col items-center">

              <Users
                size={70}
                className="text-blue-500"
              />

              <h2 className="mt-6 text-3xl font-bold">
                No Staff Added
              </h2>

              <p className="mt-3 max-w-lg text-center text-gray-400">
                Create your first employee account.
                Staff can later complete their own profile,
                connect Google Login,
                receive tasks,
                upload reports and manage assigned projects.
              </p>

              <button
                onClick={() => setOpenAddModal(true)}
                className="mt-8 rounded-xl bg-blue-600 px-8 py-3 font-medium transition hover:bg-blue-700"
              >
                + Add First Staff
              </button>

            </div>

          </div>

        ) : visibleStaff.length === 0 ? (
          <div className="rounded-2xl border border-gray-700 bg-gray-900 py-12 text-center text-gray-400">
            No employees match these filters.
            <button onClick={() => { setSearch(""); setRoleFilter("all"); setStatusFilter("all"); setDepartmentFilter("all"); }} className="ml-2 text-blue-300 hover:text-blue-200">Clear filters</button>
          </div>
        ) : (

          <StaffTable
            staff={visibleStaff}
            onView={(member: StaffType) => {
              setViewStaff(member);
              setOpenViewModal(true);
            }}
            onEdit={(member: StaffType) => {
              setEditingStaff(member);
              setOpenEditModal(true);
            }}
            onDelete={(member: StaffType) => {
              setDeleteStaffData(member);
              setOpenDeleteModal(true);
            }}
            onLoginQr={(member: StaffType) => setQrStaff(member)}
            canManageQr={isAdmin}
          />

        )}

      </div>

      {/* Add Staff */}

      <AddStaffModal
        open={openAddModal}
        onClose={() => setOpenAddModal(false)}
        onCreated={loadStaff}
        canManageQr={isAdmin}
        canAssignRoles={isAdmin}
      />

      {/* Edit Staff */}

      <EditStaffModal
        open={openEditModal}
        staff={editingStaff}
        onClose={() => {
          setOpenEditModal(false);
          setEditingStaff(null);
        }}
        onSaved={loadStaff}
        canAssignRoles={isAdmin}
      />

      {/* View Staff */}

      <ViewStaffModal
        open={openViewModal}
        staff={viewStaff}
        canResetPassword={isAdmin}
        onClose={() => {
          setOpenViewModal(false);
          setViewStaff(null);
        }}
      />

      {/* Delete Staff */}

      <DeleteStaffModal
        open={openDeleteModal}
        staff={deleteStaffData}
        onClose={() => {
          setOpenDeleteModal(false);
          setDeleteStaffData(null);
        }}
        onDeleted={loadStaff}
        canPermanentlyDelete={isAdmin}
      />

      <StaffLoginQrModal
        open={isAdmin && !!qrStaff}
        staff={qrStaff}
        onClose={() => setQrStaff(null)}
      />
    </>
  );
}
