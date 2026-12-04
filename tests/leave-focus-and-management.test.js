import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("leave form and record rows have stable module-level React identities", async () => {
  const workspace = await read("src/pages/employee/Workspace.tsx");
  const employeeWorkspace = workspace.indexOf("export default function EmployeeWorkspace");
  assert.ok(workspace.indexOf("function LeaveApplicationForm") < employeeWorkspace);
  assert.ok(workspace.indexOf("function Rows(") < employeeWorkspace);
  assert.doesNotMatch(workspace, /const Rows\s*=\s*\(/);
  assert.match(workspace, /<Rows \{\.\.\.rowsProps\} module="leaveRequests"/);
  assert.match(workspace, /<LeaveApplicationForm onSubmit=\{submitLeave\}/);
  assert.match(workspace, /data-testid="leave-reason"[^>]*value=\{leave\.reason\}[^>]*onChange=/);
  assert.match(workspace, /data-testid="leave-review-remark"[^>]*value=\{approvalRemarks\[item\.id\] \|\| ""\}[^>]*onChange=/);
  assert.match(workspace, /if \(await onSubmit\(validation\.values\)\) \{[\s\S]*?setLeave\(/);
  assert.match(workspace, /response:approvalRemarks\[item\.id\] \|\| ""/);
});

test("project and customer mutations are Admin-only in UI, services, and Firestore rules", async () => {
  const [rules, projectService, customerService, projectsPage, customersPage, projectCard, routes] = await Promise.all([
    read("firestore.rules"), read("src/services/project.service.ts"), read("src/services/customer.service.ts"),
    read("src/pages/admin/Projects.tsx"), read("src/pages/admin/Customers.tsx"),
    read("src/components/admin/project/ProjectCard.tsx"), read("src/routes/index.tsx"),
  ]);
  const projectRule = rules.slice(rules.indexOf("match /projects/"), rules.indexOf("// ===========================\n    // PAYMENTS"));
  const customerRule = rules.slice(rules.indexOf("match /customers/"), rules.indexOf("// ===========================\n    // STAFF"));
  assert.match(projectRule, /allow create, update: if isAdmin\(\);/);
  assert.match(projectRule, /allow delete: if isAdmin\(\);/);
  assert.match(projectRule, /isEmployee\(\) && request\.auth\.uid in resource\.data\.assignedStaffIds/);
  assert.match(customerRule, /allow write: if isAdmin\(\);/);
  for (const role of ["STAFF", "HR", "FINANCE", "MARKETING", "TECH", "OPERATIONS"]) {
    assert.notEqual(role, "ADMIN");
    assert.match(projectRule, /allow create, update: if isAdmin\(\);/);
    assert.match(customerRule, /allow write: if isAdmin\(\);/);
  }
  for (const method of ["createProject", "updateProject", "deleteProject"]) {
    const start = projectService.indexOf(`export async function ${method}`);
    assert.notEqual(start, -1);
    assert.match(projectService.slice(start, start + 500), /requireAdminProjectMutation\(\)/);
  }
  for (const method of ["addCustomer", "updateCustomer", "deleteCustomer"]) {
    const start = customerService.indexOf(`export async function ${method}`);
    assert.notEqual(start, -1);
    assert.match(customerService.slice(start, start + 500), /requireAdminCustomerMutation\(\)/);
  }
  assert.match(projectsPage, /user\?\.role === "admin"/);
  assert.match(projectsPage, /canManageProjects && <button/);
  assert.match(projectsPage, /onDelete=\{canManageProjects \? handleDelete : undefined\}/);
  assert.match(projectCard, /onDelete &&/);
  assert.match(customersPage, /user\?\.role === "admin"/);
  assert.match(customersPage, /isAddModalOpen && canManageCustomers/);
  assert.match(customersPage, /canManageCustomers && <th/);
  assert.match(routes, /path="projects" element=\{<Projects \/>\}/);
  assert.match(routes, /path="customers" element=\{<StaffCustomers \/>\}/);
});

test("assigned customer endpoint checks trusted employee roles and filters to assigned work", async () => {
  const api = await read("server/api/staffCustomers.js");
  assert.match(api, /auth\.verifyIdToken\(header\.slice\("Bearer "\.length\), true\)/);
  assert.match(api, /resolvePrincipal\(req\.firebaseUser\.uid\)/);
  assert.match(api, /new Set\(\["ADMIN", "HR", "FINANCE", "MARKETING", "TECH", "OPERATIONS", "STAFF"\]\)/);
  assert.match(api, /mustChangePassword === true/);
  assert.match(api, /isAdmin \|\| assignedCustomers\.has/);
  assert.match(api, /assignedStaffIds\.includes\(uid\)/);
});
