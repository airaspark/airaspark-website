import "dotenv/config";
import express from "express";
import cors from "cors";

import { encrypt, decrypt } from "./encryption.js";
import { auth, firestore } from "./firebaseAdmin.js";
import { sendContactNotification } from "./contactNotification.js";

import authRoutes from "./api/auth.js";
import paymentRoutes from "./api/payments.js";
import adminInvoiceRoutes from "./api/adminInvoices.js";
import staffInvoiceRoutes from "./api/staffInvoices.js";
import receiptRoutes from "./routes/receipt.routes.js";
import receiptFilesRoutes from "./api/receiptFiles.js";
import customerReceiptRoutes from "./api/receipts.js";
import dashboardRoutes from "./api/dashboard.js";
import staffDashboardRoutes from "./api/staffDashboard.js";
import staffCustomersRoutes from "./api/staffCustomers.js";
import employeeRoutes from "./api/employees.js";
import employeeLoginRoutes from "./api/employeeLogin.js";
import roleDashboardRoutes from "./api/roleDashboard.js";
import employeeModuleRoutes from "./api/employeeModules.js";

const app = express();

// Vercel's API proxy is the single trusted hop; local/direct deployments use the socket IP by default.
if (process.env.VERCEL === "1") app.set("trust proxy", 1);

app.use(cors());
app.use(express.json());

const PORT = process.env.PORT || 5001;

// ==============================
// HEALTH
// ==============================

app.get("/api/health", (req, res) => {
  res.json({
    status: "ok",
    message: "AiraSpark™ Server Running",
  });
});

// ==============================
// AUTH
// ==============================

app.use("/api/auth", authRoutes);

// ==============================
// PAYMENTS (RAZORPAY)
// ==============================

app.use("/api/payments", paymentRoutes);
app.use("/api/dashboard", dashboardRoutes);
app.use("/api/dashboard", staffDashboardRoutes);
app.use("/api/staff", staffCustomersRoutes);
app.use("/api/employees", employeeRoutes);
app.use("/api/employee-login", employeeLoginRoutes);
app.use("/api/role-dashboard", roleDashboardRoutes);
app.use("/api/employee-modules", employeeModuleRoutes);

// ==============================

// ADMIN INVOICES

// ==============================

app.use("/api/admin/invoices", adminInvoiceRoutes);

// ==============================
// STAFF INVOICES
// ==============================

app.use("/api/staff/invoices", staffInvoiceRoutes);

// ==============================

// RECEIPTS

// ==============================

app.use("/api/admin/receipts", receiptRoutes);
app.use("/api/receipt-files", receiptFilesRoutes);
app.use("/api/receipts", customerReceiptRoutes);

// ==============================
// CONTACT ENCRYPTION
// ==============================

app.post("/api/contact", async (req, res) => {
  try {
    const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
    const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
    const message = typeof req.body?.message === "string" ? req.body.message.trim() : "";
    const source = typeof req.body?.source === "string" ? req.body.source.trim().slice(0, 80) : "public-website";
    const idempotencyKey = typeof req.body?.idempotencyKey === "string"
      ? req.body.idempotencyKey.trim().slice(0, 100)
      : "";
    const service = typeof req.body?.service === "string" ? req.body.service.trim().slice(0, 120) : "";
    const packageName = typeof req.body?.packageName === "string" ? req.body.packageName.trim().slice(0, 120) : "";
    const country = typeof req.body?.country === "string" ? req.body.country.trim().slice(0, 100) : "";
    const countryCode = typeof req.body?.countryCode === "string" ? req.body.countryCode.trim().toUpperCase().slice(0, 2) : "";
    const currency = typeof req.body?.currency === "string" ? req.body.currency.trim().toUpperCase().slice(0, 3) : "";
    const budget = typeof req.body?.budget === "string" ? req.body.budget.trim().slice(0, 100) : "";
    const submittedAt = new Date();

    if (name.length < 2 || name.length > 100) {
      return res.status(400).json({ success: false, message: "Please enter a valid name." });
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
      return res.status(400).json({ success: false, message: "Please enter a valid email address." });
    }

    if (message.length < 10 || message.length > 5000) {
      return res.status(400).json({ success: false, message: "Please enter an enquiry between 10 and 5000 characters." });
    }

    if ((countryCode && !/^[A-Z]{2}$/.test(countryCode)) || (currency && !/^[A-Z]{3}$/.test(currency))) {
      return res.status(400).json({ success: false, message: "Please select a valid country and currency." });
    }

    const encryptedPayload = encrypt(message);
    const entryId = idempotencyKey || `contact-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    const recordRef = firestore.collection("contactEnquiries").doc(entryId);

    await recordRef.set({
      name,
      email,
      source,
      ...(service ? { service } : {}),
      ...(packageName ? { packageName } : {}),
      ...(country ? { country } : {}),
      ...(countryCode ? { countryCode } : {}),
      ...(currency ? { currency } : {}),
      ...(budget ? { budget } : {}),
      secureMessage: encryptedPayload,
      status: "new",
      createdAt: submittedAt,
      updatedAt: submittedAt,
    }, { merge: true });

    console.info("[Contact] Enquiry saved", { id: entryId, source });

    const notification = await sendContactNotification({
      name,
      email,
      message,
      service,
      packageName,
      country,
      countryCode,
      currency,
      budget,
      submittedAt,
    });

    return res.status(201).json({
      success: true,
      notificationSent: notification.sent,
      message: notification.sent
        ? "Your enquiry was submitted successfully."
        : "Your enquiry was saved, but the email notification could not be sent. Please contact contact@airaspark.com if your enquiry is urgent.",
      id: entryId,
    });
  } catch (error) {
    console.error("[Contact] Enquiry submission failed:", error);
    return res.status(500).json({
      success: false,
      message: "The enquiry could not be saved. Please try again or email contact@airaspark.com.",
    });
  }
});

// ==============================
// GET CONTACT
// ==============================

app.get("/api/contact/:id", async (req, res) => {
  const entryId = req.params.id;

  try {
    const recordSnap = await firestore.collection("contactEnquiries").doc(entryId).get();
    if (!recordSnap.exists) {
      return res.status(404).json({ success: false, message: "Record not found." });
    }

    const record = recordSnap.data();
    const decryptedMessage = decrypt(record.secureMessage);

    return res.json({
      success: true,
      name: record.name,
      email: record.email,
      message: decryptedMessage,
    });
  } catch (error) {
    console.error("[Contact] Failed to retrieve enquiry:", error);
    return res.status(500).json({ success: false, message: "Failed to decrypt data." });
  }
});

// ==============================
// CREATE CUSTOMER
// ==============================

app.post("/api/customers", async (req, res) => {
  try {
    const {
      name,
      company,
      email,
      phone,
      password,
    } = req.body;

    if (!name || !company || !email || !phone || !password) {
      return res.status(400).json({
        success: false,
        message: "All fields are required.",
      });
    }

    const user = await auth.createUser({
      email,
      password,
      displayName: name,
    });

    const customerId = `ASC-${new Date().getFullYear()}-${Math.floor(
      100 + Math.random() * 900
    )}`;

    await firestore.collection("customers").doc(user.uid).set({
      customerId,
      firebaseUid: user.uid,
      authEmail: email,

      name,
      company,
      email,
      phone,

      assignedStaffIds: [],

      isActive: true,

      createdAt: new Date(),
      updatedAt: new Date(),
    });

    return res.status(201).json({
      success: true,
      message: "Customer created successfully.",
      uid: user.uid,
      customerId,
    });
  } catch (error) {
    console.error("Create Customer Error:", error);

    if (error.code === "auth/email-already-exists") {
      return res.status(400).json({
        success: false,
        message: "Email already exists.",
      });
    }

    return res.status(500).json({
      success: false,
      message: error.message || "Failed to create customer.",
    });
  }
});

// ==============================
// START SERVER
// ==============================

if (process.env.NODE_ENV !== "production") {
  app.listen(PORT, () => {
    console.log(`🚀 Server running on port ${PORT}`);
  });
}

export default app;
