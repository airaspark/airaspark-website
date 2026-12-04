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
    req.principal = await resolvePrincipal(req.firebaseUser.uid);
    const roles = new Set(["ADMIN", "HR", "FINANCE", "MARKETING", "TECH", "OPERATIONS", "STAFF"]);
    if (!roles.has(req.principal.role) || !req.principal.data || req.principal.data.mustChangePassword === true) {
      return sendError(res, 403, "An active employee account is required.");
    }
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

router.get(
  "/customers",
  requireFirebaseUser,
  async (req, res) => {
    try {
      const { uid } = req.firebaseUser;
      const principal = req.principal;
      const isAdmin = principal.role === "ADMIN";
      const assignedCustomers = new Set(Array.isArray(principal.data.assignedCustomers) ? principal.data.assignedCustomers.map(String) : []);

      const search = String(
        req.query.search ?? ""
      )
        .trim()
        .toLowerCase();

      const customersSnapshot = await firestore
        .collection("customers")
        .get();

      const projectsSnapshot = await firestore
        .collection("projects")
        .get();

      const projectCustomerIds = new Set(projectsSnapshot.docs
        .filter((project) => Array.isArray(project.data().assignedStaffIds) && project.data().assignedStaffIds.includes(uid))
        .map((project) => String(project.data().customerId || "")));

      const customers = customersSnapshot.docs
        .filter((doc) => isAdmin || assignedCustomers.has(String(doc.data().customerId || "")) || (Array.isArray(doc.data().assignedStaffIds) && doc.data().assignedStaffIds.includes(uid)) || projectCustomerIds.has(String(doc.data().customerId || "")))
        .map((doc) => {
          const data = doc.data();

          const activeProjects =
            projectsSnapshot.docs.filter(
              (project) =>
                project.data().customerId ===
                  data.customerId &&
                project.data().status !==
                  "Completed"
            ).length;

          return {
            id: doc.id,

            customerId: data.customerId,

            name: data.name,

            company: data.company,

            email: data.email,

            phone: data.phone,

            activeProjects,
          };
        })
        .filter((customer) => {
          if (!search) return true;

          return (
            String(customer.name || "")
              .toLowerCase()
              .includes(search) ||
            String(customer.company || "")
              .toLowerCase()
              .includes(search) ||
            String(customer.customerId || "")
              .toLowerCase()
              .includes(search)
          );
        });

              customers.sort((a, b) =>
        a.name.localeCompare(b.name)
      );

      return res.json({
        success: true,

        totalCustomers: customers.length,

        customers,
      });

    } catch (error) {
      console.error(error);

      return sendError(
        res,
        500,
        "Unable to load assigned customers."
      );
    }
  }
);

export default router;
