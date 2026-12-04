import express from "express";
import { auth, firestore } from "../firebaseAdmin.js";
import { resolvePrincipal } from "../utils/authorization.js";

const router = express.Router();

function sendError(res, status, message) {
  return res.status(status).json({
    success: false,
    message,
  });
}

async function requireFirebaseUser(req, res, next) {
  const header = req.header("Authorization");

  if (!header?.startsWith("Bearer ")) {
    return sendError(
      res,
      401,
      "Authentication is required."
    );
  }

  try {
    req.firebaseUser = await auth.verifyIdToken(header.slice("Bearer ".length), true);
    const principal = await resolvePrincipal(req.firebaseUser.uid);
    if (principal.data?.mustChangePassword === true) return sendError(res, 403, "Change your temporary password before accessing dashboards.");

    next();
  } catch (error) {
    console.error(error);

    return sendError(
      res,
      401,
      "Your session has expired."
    );
  }
}

async function getStaffId(uid) {
  const principal = await resolvePrincipal(uid);
  if (principal.role !== "STAFF") return null;
  return { staffId: principal.data?.staffId || principal.data?.employeeId || null, data: principal.data };
}

router.get(
  "/staff",
  requireFirebaseUser,
  async (req, res) => {
    try {
      const staffPrincipal = await getStaffId(
        req.firebaseUser.uid
      );

      if (!staffPrincipal) {
        return sendError(
          res,
          403,
          "Staff account not found."
        );
      }

      const staff = staffPrincipal.data;

      const assignedCustomers =
        Array.isArray(staff.assignedCustomers)
          ? staff.assignedCustomers
          : [];

      const [customersSnapshot, projectsSnapshot] = await Promise.all([
        firestore.collection("customers").get(),
        firestore.collection("projects").get(),
      ]);

      const customers =
        customersSnapshot.docs.filter((doc) =>
          assignedCustomers.includes(
            doc.data().customerId
          )
        );

      const projects =
        projectsSnapshot.docs.filter((doc) =>
          assignedCustomers.includes(
            doc.data().customerId
          )
        );

              const stats = {
        assignedCustomers: customers.length,

        activeProjects: projects.filter(
          (project) =>
            project.data().status !== "Completed"
        ).length,

        dueMilestones: projects.filter(
          (project) =>
            project.data().status === "Planning" ||
            project.data().status === "In Progress"
        ).length,
      };

      const recentProjects = projects
        .map((doc) => ({
          id: doc.id,
          ...doc.data(),
        }))
        .sort(
          (a, b) =>
            new Date(
              b.updatedAt ?? b.createdAt
            ).getTime() -
            new Date(
              a.updatedAt ?? a.createdAt
            ).getTime()
        )
        .slice(0, 5);

              return res.json({
        success: true,

        stats,

        recentProjects,

        customers: customers.map((doc) => ({
          id: doc.id,
          ...doc.data(),
        })),
      });

    } catch (error) {
      console.error(error);

      return sendError(
        res,
        500,
        "Unable to load staff dashboard."
      );
    }
  }
);

export default router;
