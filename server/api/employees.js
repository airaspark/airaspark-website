import express from "express";
import { randomUUID } from "node:crypto";
import { auth, firestore } from "../firebaseAdmin.js";
import { getAppCheck } from "firebase-admin/app-check";

const router = express.Router();
const statusValues = new Set(["active", "inactive", "terminated"]);
const permissionValues = new Set(["employee.read", "employee.write", "employee.cards.write"]);
const profileFields = ["fullName", "photoUrl", "designation", "department", "officialEmail", "phone", "joiningDate", "managerEmployeeId", "status"];

async function authenticate(req, res, next) {
  const header = req.header("Authorization");
  if (!header?.startsWith("Bearer ")) return res.status(401).json({ success: false, message: "Authentication required." });
  try {
    if(process.env.REQUIRE_APPCHECK==="true"){const check=req.header("X-Firebase-AppCheck");if(!check)return res.status(401).json({success:false,message:"App Check token required."});await getAppCheck().verifyToken(check);}
    req.firebaseUser = await auth.verifyIdToken(header.slice(7), true); return next();
  } catch { return res.status(401).json({ success: false, message: "Invalid session or App Check token." }); }
}

async function authorizeEmployeeSession(req, res, next) {
  try {
    const tokenSession = req.firebaseUser.employeeSessionId;
    const sessionId = tokenSession || req.header("X-AEIS-Session");
    if (!sessionId) return res.status(403).json({ success:false, message:"Register this device session before accessing employee data." });
    const snap = await firestore.collection("employeeSessions").doc(String(sessionId)).get();
    if (!snap.exists || snap.data().uid !== req.firebaseUser.uid || snap.data().status !== "active") return res.status(403).json({ success:false, message:"This employee device session has been revoked." });
    req.employeeSessionId = String(sessionId);
    return next();
  } catch (error) { console.error("Employee session check failed:",error); return res.status(500).json({success:false,message:"Could not validate this employee session."}); }
}

async function authorizeEmployeeManager(req, res, next) {
  try {
    const uid = req.firebaseUser.uid;
    const adminSnapshot = await firestore.collection("admins").where("firebaseUid", "==", uid).limit(1).get();
    const admin = adminSnapshot.docs.find((item) => item.data().active !== false && item.data().isActive !== false);
    if (admin) { req.employeeManager = { admin: true }; return next(); }
    const employeeSnapshot = await firestore.collection("employees").where("firebaseUid", "==", uid).limit(1).get();
    const employee = employeeSnapshot.docs[0];
    if (!employee || employee.data().status !== "active" || !employee.data().permissions?.includes("employee.write")) return res.status(403).json({ success: false, message: "Employee management permission required." });
    req.employeeManager = { admin: false, employeeId: employee.id };
    return next();
  } catch (error) {
    console.error("Employee authorization failed:", error);
    return res.status(500).json({ success: false, message: "Authorization failed." });
  }
}

function cleanProfile(body, allowPermissions) {
  const profile = {};
  for (const field of profileFields) profile[field] = typeof body?.[field] === "string" ? body[field].trim() : "";
  if (profile.fullName.length < 2 || profile.fullName.length > 120) throw new Error("Enter a valid employee name.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(profile.officialEmail)) throw new Error("Enter a valid official email address.");
  if (!profile.designation || !profile.department || !/^\d{4}-\d{2}-\d{2}$/.test(profile.joiningDate)) throw new Error("Designation, department, and joining date are required.");
  if (!statusValues.has(profile.status)) throw new Error("Invalid employee status.");
  if (profile.photoUrl.length > 2048 || (profile.photoUrl && !/^https:\/\//i.test(profile.photoUrl)) || profile.phone.length > 40 || profile.managerEmployeeId.length > 32) throw new Error("Use an HTTPS photo URL and keep employee fields within their length limits.");
  if (allowPermissions && Array.isArray(body.permissions)) {
    if (!body.permissions.every((permission) => permissionValues.has(permission))) throw new Error("Invalid employee permission.");
    profile.permissions = [...new Set(body.permissions)];
  }
  return profile;
}

router.use(authenticate);

router.post("/scan/verify", async (req, res) => {
  try {
    const reference = typeof req.body?.reference === "string" ? req.body.reference : "";
    if (!reference || reference.length > 80) return res.status(400).json({ success: false, message: "Invalid card reference." });
    const matches = await firestore.collection("employees").where("cardReference", "==", reference).limit(1).get();
    const employeeDoc = matches.docs[0];
    if (!employeeDoc || employeeDoc.data().status !== "active") return res.status(404).json({ success: false, message: "This employee card has been revoked or is inactive." });
    const employee = employeeDoc.data();
    const token = req.firebaseUser;
    if (employee.firebaseUid && employee.firebaseUid !== token.uid) return res.status(403).json({ success: false, message: "This card belongs to another signed-in account." });
    if (!employee.firebaseUid) {
      const email = String(token.email || "").trim().toLowerCase();
      if (!token.email_verified || !email || email !== String(employee.officialEmail || "").trim().toLowerCase()) return res.status(403).json({ success: false, message: "Sign in with the verified official email assigned to this employee." });
      const ref = employeeDoc.ref;
      await firestore.runTransaction(async (transaction) => {
        const current = await transaction.get(ref);
        if (!current.exists || current.data().status !== "active") throw new Error("Employee is inactive.");
        const linkedUid = current.data().firebaseUid;
        if (linkedUid && linkedUid !== token.uid) throw new Error("Employee is linked to another account.");
        transaction.update(ref, { firebaseUid: token.uid, updatedAt: new Date().toISOString() });
      });
    }
    await firestore.collection("employeeLoginLogs").add({ employeeId: employee.employeeId, uid: token.uid, action: "card_scan_verified", cardVersion: Number(employee.cardVersion || 1), userAgent: String(req.get("user-agent") || "").slice(0, 300), createdAt: new Date() });
    return res.json({ success: true, employee: { employeeId: employee.employeeId, fullName: employee.fullName, designation: employee.designation, department: employee.department } });
  } catch (error) { return res.status(403).json({ success: false, message: error.message || "Unable to verify this card." }); }
});

router.get("/me", authorizeEmployeeSession, async (req, res) => {
  try {
    const snapshot = await firestore.collection("employees").where("firebaseUid", "==", req.firebaseUser.uid).limit(1).get();
    const employeeDoc = snapshot.docs[0];
    if (!employeeDoc || employeeDoc.data().status !== "active") return res.status(404).json({ success: false, message: "No active employee profile is linked to this account." });
    return res.json({ success: true, employee: { id: employeeDoc.id, ...employeeDoc.data() } });
  } catch (error) { console.error(error); return res.status(500).json({ success: false, message: "Unable to load employee profile." }); }
});

router.use(authorizeEmployeeSession, authorizeEmployeeManager);

router.get("/", async (req, res) => {
  try {
    const snapshot = await firestore.collection("employees").orderBy("employeeId").get();
    return res.json({ success: true, employees: snapshot.docs.map((item) => ({ id: item.id, ...item.data() })) });
  } catch (error) { console.error(error); return res.status(500).json({ success: false, message: "Unable to load employees." }); }
});

router.post("/", async (req, res) => {
  try {
    const profile = cleanProfile(req.body, req.employeeManager.admin);
    const counterRef = firestore.collection("identityCounters").doc("employee");
    const now = new Date().toISOString();
    const employee = await firestore.runTransaction(async (transaction) => {
      const counter = await transaction.get(counterRef);
      let next = Math.max(1, Number(counter.data()?.next) || 1);
      let employeeId; let employeeRef; let existing;
      do { employeeId = `AS-EMP-${String(next).padStart(4, "0")}`; employeeRef = firestore.collection("employees").doc(employeeId); existing = await transaction.get(employeeRef); if (existing.exists) next += 1; } while (existing.exists);
      const record = { ...profile, permissions: profile.permissions || ["employee.read"], employeeId, firebaseUid: null, cardReference: randomUUID(), cardVersion: 1, createdAt: now, updatedAt: now };
      transaction.set(counterRef, { next: next + 1, updatedAt: now });
      transaction.create(employeeRef, record);
      return { id: employeeId, ...record };
    });
    return res.status(201).json({ success: true, employee });
  } catch (error) { return res.status(400).json({ success: false, message: error.message || "Unable to create employee." }); }
});

router.patch("/:employeeId", async (req, res) => {
  try {
    const ref = firestore.collection("employees").doc(req.params.employeeId);
    const snapshot = await ref.get();
    if (!snapshot.exists) return res.status(404).json({ success: false, message: "Employee not found." });
    const profile = cleanProfile(req.body, req.employeeManager.admin);
    if (!req.employeeManager.admin) delete profile.permissions;
    await ref.update({ ...profile, updatedAt: new Date().toISOString() });
    if (profile.status === "terminated" && snapshot.data().firebaseUid) {
      await auth.updateUser(snapshot.data().firebaseUid, { disabled: true });
      await auth.revokeRefreshTokens(snapshot.data().firebaseUid);
    }
    return res.json({ success: true });
  } catch (error) { return res.status(400).json({ success: false, message: error.message || "Unable to update employee." }); }
});

router.post("/:employeeId/reissue-card", async (req, res) => {
  try {
    const ref = firestore.collection("employees").doc(req.params.employeeId);
    const result = await firestore.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(ref);
      if (!snapshot.exists) throw new Error("Employee not found.");
      const cardVersion = Number(snapshot.data().cardVersion || 0) + 1;
      transaction.update(ref, { cardReference: randomUUID(), cardVersion, updatedAt: new Date().toISOString() });
      return cardVersion;
    });
    return res.json({ success: true, cardVersion: result });
  } catch (error) { return res.status(404).json({ success: false, message: error.message || "Unable to reissue card." }); }
});

export default router;
