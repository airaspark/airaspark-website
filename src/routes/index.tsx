import { Routes, Route, Navigate } from "react-router-dom";
import {
  LayoutDashboard,
  FolderKanban,
  FileText,
  CreditCard,
  Milestone,
  Files,
  FileCheck,
  Receipt,
  Star,
  Contact,
  CalendarDays,
  FileStack,
  ClipboardCheck,
  MessageSquare,
  Activity,
  Megaphone,
  UserRoundCog,
  CalendarCheck,
  ShieldCheck,
  KeyRound,
} from "lucide-react";

import ProtectedRoute from "@/routes/ProtectedRoute";
import PortalLayout from "@/layouts/PortalLayout";
import AuthLayout from "@/layouts/AuthLayout";
import Customers from "@/pages/admin/Customers";
import CustomerProfile from "@/pages/admin/CustomerProfile";
import Projects from "@/pages/admin/Projects";
import AdminInvoices from "@/pages/admin/Invoices";

import Home from "@/pages/Home";
import Review from "@/pages/Review";
import Payment from "@/pages/Payment";
import ThankYou from "@/pages/ThankYou";
import Login from "@/pages/auth/Login";
import ForgotPassword from "@/pages/auth/ForgotPassword";
import LinkCustomerAccount from "@/pages/auth/LinkCustomerAccount";
import NotFound from "@/pages/NotFound";
import Unauthorized from "@/pages/Unauthorized";
import RoleRedirect from "@/routes/RoleRedirect";

import CustomerDashboard from "@/pages/customer/Dashboard";
import StaffDashboard from "@/pages/staff/Dashboard";
import AdminDashboard from "@/pages/admin/Dashboard";
import PortalProfile from "@/pages/portal/Profile";
import PortalSettings from "@/pages/portal/Settings";
import ChangePassword from "@/pages/portal/ChangePassword";
import SetNewPassword from "@/pages/portal/SetNewPassword";
import PlaceholderPage from "@/pages/portal/PlaceholderPage";
import ProjectDetails from "@/pages/admin/ProjectDetails";
import Staff from "@/pages/admin/Staff";
import CompleteProfile from "@/pages/staff/CompleteProfile";
import CompleteProfileForm from "@/components/staff/CompleteProfileForm";
import DailyReports from "@/pages/staff/DailyReports";
import AdminDailyReports from "@/pages/admin/DailyReports";
import CustomerProjects from "@/pages/customer/Projects";
import CustomerDailyReports from "@/pages/customer/DailyReports";
import CustomerPayments from "@/pages/customer/Payments";
import AdminPayments from "@/pages/admin/Payments";
import Receipts from "@/pages/customer/Receipts";
import AdminReceipts from "@/pages/admin/Receipts";
import FinancePayments from "@/pages/finance/Payments";
import ReceiptManager from "@/components/receipts/ReceiptManager";
import CustomerInvoices from "@/pages/customer/Invoices";
import StaffCustomers from "@/pages/staff/Customers";
import Reviews from "@/pages/admin/Reviews";
import EmployeeScan from "@/pages/EmployeeScan";
import EmployeeHome from "@/pages/employee/Home";
import EmployeeQrScanner from "@/pages/EmployeeQrScanner";
import EmployeeApproval from "@/pages/EmployeeApproval";
import EmployeeSessions from "@/pages/employee/Sessions";
import EmployeeLoginHistory from "@/pages/employee/LoginHistory";
import Authenticator from "@/pages/portal/Authenticator";
import RoleDashboard from "@/pages/employee/RoleDashboard";
import EmployeeWorkspace from "@/pages/employee/Workspace";
import Pricing from "@/pages/Pricing";

const customerNav = [
  { label: "Dashboard", path: "/customer/dashboard", icon: LayoutDashboard },
  { label: "Projects", path: "/customer/projects", icon: FolderKanban },
  { label: "Invoices", path: "/customer/invoices", icon: FileText },
  { label: "Payments", path: "/customer/payments", icon: CreditCard },
  { label: "Agreements", path: "/customer/agreements", icon: FileCheck },
  { label: "Receipts", path: "/customer/receipts", icon: Receipt },
  { label: "Daily Reports", path: "/customer/daily-reports", icon: FileText },
];

const staffNav = [
  { label: "Dashboard", path: "/staff/dashboard", icon: LayoutDashboard },
  { label: "My Work", path: "/staff/workspace", icon: FileText },
  { label: "Customers", path: "/staff/customers", icon: FolderKanban },
  { label: "Projects", path: "/staff/projects", icon: FolderKanban },
  { label: "Daily Reports", path: "/staff/daily-reports", icon: FileText },
];

const adminNav = [
  { label: "Dashboard", path: "/admin/dashboard", icon: LayoutDashboard },
  { label: "Employee Workspace", path: "/admin/workspace", icon: FileText },

  { label: "Customers", path: "/admin/customers", icon: FolderKanban },

  { label: "Staff", path: "/admin/staff", icon: FolderKanban },
  { label: "Attendance", path: "/admin/attendance", icon: CalendarDays },

  {
    label: "Daily Reports",
    path: "/admin/daily-reports",
    icon: FileText,
  },

  { label: "Projects", path: "/admin/projects", icon: FolderKanban },

  { label: "Payments", path: "/admin/payments", icon: CreditCard },

  { label: "Receipts", path: "/admin/receipts", icon: Receipt },

  { label: "Invoices", path: "/admin/invoices", icon: FileText },

  { label: "Reviews", path: "/admin/reviews", icon: Star },

  { label: "Documents", path: "/admin/documents", icon: Files },

  { label: "Analytics", path: "/admin/analytics", icon: LayoutDashboard },

  { label: "Activity Logs", path: "/admin/activity", icon: Milestone },

  { label: "Settings", path: "/admin/global-settings", icon: FileCheck },
];

const hrNav = [
  { label: "Dashboard", path: "/hr/dashboard", icon: LayoutDashboard },
  { label: "Staff Management", path: "/hr/staff", icon: Contact },
  { label: "Attendance Management", path: "/hr/attendance", icon: CalendarDays },
  { label: "Leave Management", path: "/hr/leave", icon: CalendarCheck },
  { label: "Employee Documents", path: "/hr/documents", icon: FileStack },
  { label: "Staff Tasks", path: "/hr/tasks", icon: ClipboardCheck },
  { label: "Daily Work Reports", path: "/hr/reports", icon: FileText },
  { label: "Staff Queries", path: "/hr/staff-queries", icon: MessageSquare },
  { label: "Customer Queries", path: "/hr/customer-queries", icon: MessageSquare },
  { label: "Performance Management", path: "/hr/performance", icon: UserRoundCog },
  { label: "Announcements", path: "/hr/announcements", icon: Megaphone },
  { label: "Employee Activity", path: "/hr/activity", icon: Activity },
  { label: "My Work", path: "/hr/workspace", icon: FileText },
  { label: "Profile", path: "/hr/profile", icon: Contact },
  { label: "Settings", path: "/hr/settings", icon: FileCheck },
  { label: "Authenticator", path: "/hr/authenticator", icon: ShieldCheck },
  { label: "Change Password", path: "/hr/change-password", icon: KeyRound },
  { label: "Projects", path: "/hr/projects", icon: FolderKanban },
  { label: "Assigned Customers", path: "/hr/customers", icon: Contact },
];
const financeNav = [
  { label: "Dashboard", path: "/finance/dashboard", icon: LayoutDashboard },
  { label: "My Work", path: "/finance/workspace", icon: FileText },
  { label: "Payments", path: "/finance/payments", icon: CreditCard },
  { label: "Invoices", path: "/finance/invoices", icon: FileText },
  { label: "Receipts", path: "/finance/receipts", icon: Receipt },
  { label: "Projects", path: "/finance/projects", icon: FolderKanban },
  { label: "Assigned Customers", path: "/finance/customers", icon: Contact },
];
const teamNav = (base: string) => [
  { label: "Dashboard", path: `${base}/dashboard`, icon: LayoutDashboard },
  { label: "My Work", path: `${base}/workspace`, icon: FileText },
  { label: "Projects", path: `${base}/projects`, icon: FolderKanban },
  { label: "Assigned Customers", path: `${base}/customers`, icon: Contact },
];

export default function AppRoutes() {
  return (
    <Routes>
      {/* Public website — preserved unchanged */}
      <Route path="/" element={<Home />} />
      <Route path="/review" element={<Review />} />
      <Route path="/payment" element={<Payment />} />
      <Route path="/thank-you" element={<ThankYou />} />
      <Route path="/pricing" element={<Pricing />} />

      {/* Authentication */}
      <Route element={<AuthLayout />}>
        <Route path="/login" element={<Login />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />
        <Route
          path="/link-account"
          element={
            <ProtectedRoute requireLinked={false}>
              <LinkCustomerAccount />
            </ProtectedRoute>
          }
        />
      </Route>

      <Route path="/employee/scan/:reference" element={<EmployeeScan />} />
      <Route path="/employee/scan-login" element={<EmployeeQrScanner />} />
      <Route path="/employee/approve/:challengeId" element={<EmployeeApproval />} />
      <Route path="/employee/sessions" element={<ProtectedRoute allowedRoles={["admin", "staff", "employee", "hr", "finance", "marketing", "tech", "operations"]}><EmployeeSessions /></ProtectedRoute>} />
      <Route path="/employee/authenticator" element={<ProtectedRoute allowedRoles={["admin", "staff", "employee", "hr", "finance", "marketing", "tech", "operations", "customer"]}><Authenticator /></ProtectedRoute>} />
      <Route path="/employee/history" element={<ProtectedRoute allowedRoles={["admin", "staff", "employee", "hr", "finance", "marketing", "tech", "operations"]}><EmployeeLoginHistory /></ProtectedRoute>} />
      <Route path="/employee/manage" element={<ProtectedRoute allowedRoles={["admin"]}><Navigate to="/admin/staff" replace /></ProtectedRoute>} />
      <Route path="/employee/set-password" element={<ProtectedRoute allowedRoles={["staff", "employee", "hr", "finance", "marketing", "tech", "operations"]}><SetNewPassword /></ProtectedRoute>} />
      <Route path="/employee" element={<ProtectedRoute allowedRoles={["admin", "staff", "employee", "hr", "finance", "marketing", "tech", "operations"]}><EmployeeHome /></ProtectedRoute>} />

      {/* Role redirect hub */}
      <Route path="/portal" element={<RoleRedirect />} />

      <Route path="/hr" element={<ProtectedRoute allowedRoles={["admin", "hr"]}><PortalLayout role="hr" basePath="/hr" navItems={hrNav} /></ProtectedRoute>}>
        <Route index element={<Navigate to="dashboard" replace />} />
        <Route path="dashboard" element={<RoleDashboard role="hr" />} />
        <Route path="workspace" element={<EmployeeWorkspace />} />
        <Route path="staff" element={<Staff />} />
        <Route path="projects" element={<Projects />} />
        <Route path="customers" element={<StaffCustomers />} />
        <Route path="attendance" element={<EmployeeWorkspace section="attendance" />} />
        <Route path="leave" element={<EmployeeWorkspace section="leaveRequests" />} />
        <Route path="documents" element={<EmployeeWorkspace section="employeeDocuments" />} />
        <Route path="tasks" element={<EmployeeWorkspace section="employeeTasks" />} />
        <Route path="reports" element={<EmployeeWorkspace section="dailyReports" />} />
        <Route path="staff-queries" element={<EmployeeWorkspace section="staffQueries" />} />
        <Route path="customer-queries" element={<EmployeeWorkspace section="customerQueries" />} />
        <Route path="performance" element={<EmployeeWorkspace section="performanceReviews" />} />
        <Route path="announcements" element={<EmployeeWorkspace section="announcements" />} />
        <Route path="activity" element={<EmployeeWorkspace section="auditLogs" />} />
        <Route path="profile" element={<PortalProfile />} />
        <Route path="settings" element={<PortalSettings />} />
        <Route path="authenticator" element={<Authenticator />} />
        <Route path="change-password" element={<ChangePassword />} />
      </Route>

      <Route path="/finance" element={<ProtectedRoute allowedRoles={["admin", "finance"]}><PortalLayout role="finance" basePath="/finance" navItems={financeNav} /></ProtectedRoute>}>
        <Route index element={<Navigate to="dashboard" replace />} />
        <Route path="dashboard" element={<RoleDashboard role="finance" />} />
        <Route path="workspace" element={<EmployeeWorkspace />} />
        <Route path="profile" element={<PortalProfile />} />
        <Route path="settings" element={<PortalSettings />} />
        <Route path="authenticator" element={<Authenticator />} />
        <Route path="change-password" element={<ChangePassword />} />
        <Route path="invoices" element={<AdminInvoices />} />
        <Route path="receipts" element={<ReceiptManager role="finance" />} />
        <Route path="payments" element={<FinancePayments />} />
        <Route path="projects" element={<Projects />} />
        <Route path="customers" element={<StaffCustomers />} />
      </Route>

      {(["marketing", "tech", "operations"] as const).map((role) => (
        <Route key={role} path={`/${role}`} element={<ProtectedRoute allowedRoles={["admin", role]}><PortalLayout role={role} basePath={`/${role}`} navItems={teamNav(`/${role}`)} /></ProtectedRoute>}>
          <Route index element={<Navigate to="dashboard" replace />} />
          <Route path="dashboard" element={<RoleDashboard role={role} />} />
          <Route path="workspace" element={<EmployeeWorkspace />} />
          <Route path="projects" element={<Projects />} />
          <Route path="customers" element={<StaffCustomers />} />
          <Route path="profile" element={<PortalProfile />} />
          <Route path="settings" element={<PortalSettings />} />
          <Route path="authenticator" element={<Authenticator />} />
          <Route path="change-password" element={<ChangePassword />} />
        </Route>
      ))}

      {/* Customer portal */}
      <Route
        path="/customer"
        element={
          <ProtectedRoute allowedRoles={["customer"]}>
            <PortalLayout
              role="customer"
              basePath="/customer"
              navItems={customerNav}
            />
          </ProtectedRoute>
        }
      >
        <Route index element={<Navigate to="dashboard" replace />} />
        <Route path="dashboard" element={<CustomerDashboard />} />
      
       <Route path="projects" element={<CustomerProjects />} />

        <Route
  path="invoices"
  element={<CustomerInvoices />}
/>
        <Route path="payments" element={<CustomerPayments />} />
       
        <Route path="documents" element={<PlaceholderPage title="Documents" />} />
        
        <Route path="agreements" element={<PlaceholderPage title="Agreements" />} />
        <Route path="receipts" element={<Receipts />} />
        <Route path="daily-reports" element={<CustomerDailyReports />} />
        <Route path="authenticator" element={<Authenticator />} />
        <Route path="profile" element={<PortalProfile />} />
        <Route path="settings" element={<PortalSettings />} />
        <Route path="change-password" element={<ChangePassword />} />
      </Route>

      {/* Staff portal */}
      <Route

  path="/staff/complete-profile"

  element={<CompleteProfileForm />}

/>

<Route

  path="/staff"

  element={

    <ProtectedRoute allowedRoles={["staff"]}>

      <PortalLayout

        role="staff"

        basePath="/staff"

        navItems={staffNav}

      />

    </ProtectedRoute>

  }

>

    <Route index element={<Navigate to="dashboard" replace />} />

    <Route path="dashboard" element={<StaffDashboard />} />
    <Route path="workspace" element={<EmployeeWorkspace />} />
    <Route path="daily-reports" element={<DailyReports />} />
        <Route
  path="customers"
  element={<StaffCustomers />}
/>
        <Route path="projects" element={<Projects />} />
        <Route
  path="projects/:id"
  element={<ProjectDetails />}
/>
        <Route path="milestones" element={<PlaceholderPage title="Milestones" />} />
        <Route path="documents" element={<PlaceholderPage title="Documents" />} />
        <Route path="authenticator" element={<Authenticator />} />
        <Route path="profile" element={<PortalProfile />} />
        <Route path="settings" element={<PortalSettings />} />
        <Route path="change-password" element={<ChangePassword />} />
      </Route>

      {/* Admin portal */}
    <Route
  path="/admin"
  element={
    <ProtectedRoute allowedRoles={["admin"]}>
      <PortalLayout
        role="admin"
        basePath="/admin"
        navItems={adminNav}
      />
    </ProtectedRoute>
  }
>
  <Route index element={<Navigate to="dashboard" replace />} />

  <Route path="dashboard" element={<AdminDashboard />} />
  <Route path="workspace" element={<EmployeeWorkspace />} />

  <Route path="customers" element={<Customers />} />
  <Route path="customers/:id" element={<CustomerProfile />} />
  <Route path="staff" element={<Staff />} />
  <Route path="attendance" element={<EmployeeWorkspace section="attendance" />} />
  <Route path="employees" element={<Navigate to="/admin/staff" replace />} />
  <Route path="authenticator" element={<Authenticator />} />
  <Route

  path="daily-reports"

  element={<AdminDailyReports />}

/>
  <Route
  path="complete-profile"
  element={<CompleteProfile />}
/>
  <Route path="projects" element={<Projects />} />
  <Route
  path="projects/:id"
  element={<ProjectDetails />}
/>
  <Route path="payments" element={<AdminPayments />} />
  <Route path="receipts" element={<AdminReceipts />} />
  <Route path="invoices" element={<AdminInvoices />} />
  <Route path="reviews" element={<Reviews />} />
  <Route path="documents" element={<PlaceholderPage title="Documents" />} />
  <Route path="analytics" element={<PlaceholderPage title="Analytics" />} />
  <Route path="activity" element={<PlaceholderPage title="Activity Logs" />} />
  <Route path="global-settings" element={<PlaceholderPage title="Global Settings" />} />
  <Route path="profile" element={<PortalProfile />} />
  <Route path="settings" element={<PortalSettings />} />
  <Route path="change-password" element={<ChangePassword />} />
</Route>

      {/* Error pages */}
      <Route path="/unauthorized" element={<Unauthorized />} />
      <Route path="/404" element={<NotFound />} />
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}
