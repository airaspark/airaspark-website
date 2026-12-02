import express from "express";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { auth, firestore } from "../firebaseAdmin.js";
import { getAppCheck } from "firebase-admin/app-check";
import { Timestamp } from "firebase-admin/firestore";
import { employeeHasPermission, isActiveCardRecord, isActiveStaffRecord, isUnexpiredEmployeeLoginCredential, isValidCardReference, isValidEmployeeLoginCredential } from "../utils/aeisSecurity.js";

const router = express.Router();
const statusValues = new Set(["active", "inactive", "terminated"]);
const permissionValues = new Set(["employee.read", "employee.write", "employee.cards.write"]);
const profileFields = ["fullName", "photoUrl", "designation", "department", "officialEmail", "phone", "joiningDate", "managerEmployeeId", "status", "cardExpiresAt"];

async function allowPublicCardCheck(req) {
  const ip = String(req.headers["x-forwarded-for"] || req.socket?.remoteAddress || "unknown").split(",")[0].trim();
  const userAgent = String(req.get("user-agent") || "unknown").slice(0, 200);
  const id = createHash("sha256").update(`employee-card-preflight:${ip}:${userAgent}`).digest("hex");
  const ref = firestore.collection("employeeLoginRateLimits").doc(id);
  const now = Date.now();
  return firestore.runTransaction(async transaction => {
    const snapshot = await transaction.get(ref);
    const data = snapshot.data() || {};
    const sameWindow = Number(data.startedAt || 0) > 0 && now - Number(data.startedAt) < 15 * 60_000;
    const startedAt = sameWindow ? Number(data.startedAt) : now;
    const count = sameWindow ? Number(data.count || 0) + 1 : 1;
    transaction.set(ref, { startedAt, count, expiresAt: Timestamp.fromMillis(startedAt + 30 * 60_000) });
    return count <= 30;
  });
}

async function validateAppCheck(req, res) {
  if (process.env.REQUIRE_APPCHECK !== "true") return true;
  const token = req.header("X-Firebase-AppCheck");
  if (!token) { res.status(401).json({ success: false, message: "App Check token required." }); return false; }
  try { await getAppCheck().verifyToken(token); return true; }
  catch { res.status(401).json({ success: false, message: "Invalid App Check token." }); return false; }
}

async function allowScanVerification(uid) {
  const id = createHash("sha256").update(`employee-card-scan:${uid}`).digest("hex");
  const ref = firestore.collection("employeeLoginRateLimits").doc(id);
  const now = Date.now();
  return firestore.runTransaction(async transaction => {
    const snapshot = await transaction.get(ref);
    const data = snapshot.data() || {};
    const sameWindow = Number(data.startedAt || 0) > 0 && now - Number(data.startedAt) < 15 * 60_000;
    const startedAt = sameWindow ? Number(data.startedAt) : now;
    const count = sameWindow ? Number(data.count || 0) + 1 : 1;
    transaction.set(ref, { startedAt, count, expiresAt: Timestamp.fromMillis(startedAt + 30 * 60_000) });
    return count <= 15;
  });
}

async function allowCredentialAttempt(req, credentialHash = "", maximum = 10, credentialWide = false) {
  const ip = String(req.headers["x-forwarded-for"] || req.socket?.remoteAddress || "unknown").split(",")[0].trim();
  const key = createHash("sha256").update(`employee-login-qr:${credentialWide ? "credential" : ip}:${credentialHash}`).digest("hex");
  const ref = firestore.collection("employeeLoginRateLimits").doc(key);
  const now = Date.now();
  return firestore.runTransaction(async transaction => {
    const snapshot = await transaction.get(ref);
    const data = snapshot.data() || {};
    const sameWindow = Number(data.startedAt || 0) > 0 && now - Number(data.startedAt) < 15 * 60_000;
    const startedAt = sameWindow ? Number(data.startedAt) : now;
    const count = sameWindow ? Number(data.count || 0) + 1 : 1;
    transaction.set(ref, { startedAt, count, expiresAt: Timestamp.fromMillis(startedAt + 30 * 60_000) });
    return count <= maximum;
  });
}

function credentialHash(value) {
  return createHash("sha256").update(value).digest("hex");
}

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
    if (!employee || !employeeHasPermission(employee.data(), "employee.write")) return res.status(403).json({ success: false, message: "Employee management permission required." });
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
  if (!profile.cardExpiresAt) profile.cardExpiresAt = null;
  if (profile.fullName.length < 2 || profile.fullName.length > 120) throw new Error("Enter a valid employee name.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(profile.officialEmail)) throw new Error("Enter a valid official email address.");
  if (!profile.designation || !profile.department || !/^\d{4}-\d{2}-\d{2}$/.test(profile.joiningDate)) throw new Error("Designation, department, and joining date are required.");
  if (!statusValues.has(profile.status)) throw new Error("Invalid employee status.");
  if (profile.cardExpiresAt && (!/^\d{4}-\d{2}-\d{2}$/.test(profile.cardExpiresAt) || Number.isNaN(Date.parse(`${profile.cardExpiresAt}T00:00:00.000Z`)) || new Date(`${profile.cardExpiresAt}T00:00:00.000Z`).toISOString().slice(0, 10) !== profile.cardExpiresAt)) throw new Error("Enter a valid card expiration date or leave it blank.");
  if (profile.photoUrl.length > 2048 || (profile.photoUrl && !/^https:\/\//i.test(profile.photoUrl)) || profile.phone.length > 40 || profile.managerEmployeeId.length > 32) throw new Error("Use an HTTPS photo URL and keep employee fields within their length limits.");
  if (allowPermissions && Array.isArray(body.permissions)) {
    if (!body.permissions.every((permission) => permissionValues.has(permission))) throw new Error("Invalid employee permission.");
    profile.permissions = [...new Set(body.permissions)];
  }
  return profile;
}

router.post("/scan/check", async (req, res) => {
  try {
    if (!await validateAppCheck(req, res)) return;
    if (!await allowPublicCardCheck(req)) return res.status(429).json({ success: false, message: "Too many card checks from this browser. Wait fifteen minutes and try again." });
    const reference = typeof req.body?.reference === "string" ? req.body.reference : "";
    if (!isValidCardReference(reference)) return res.status(404).json({ success: false, message: "This employee card reference is invalid, expired, or revoked." });
    const matches = await firestore.collection("employees").where("cardReference", "==", reference).limit(1).get();
    if (!matches.docs[0] || !isActiveCardRecord(matches.docs[0].data(), reference)) return res.status(404).json({ success: false, message: "This employee card reference is invalid, expired, or revoked." });
    return res.json({ success: true, valid: true, message: "Employee card is valid. Sign in with your official account to continue." });
  } catch (error) {
    console.error("Employee card preflight failed:", error);
    return res.status(503).json({ success: false, message: "Could not check this employee card right now. Please try again." });
  }
});

router.post("/scan/login", async (req, res) => {
  const credential = typeof req.body?.credential === "string" ? req.body.credential : "";
  const hash = isValidEmployeeLoginCredential(credential) ? credentialHash(credential) : "invalid";
  try {
    if (!await validateAppCheck(req, res)) return;
    if (!await allowCredentialAttempt(req, "", 30) || !await allowCredentialAttempt(req, hash) || !await allowCredentialAttempt(req, hash, 10, true)) return res.status(429).json({ success: false, message: "Too many QR login attempts. Wait fifteen minutes and try again." });
    if (hash === "invalid") return res.status(401).json({ success: false, message: "This employee login QR is invalid or revoked." });
    const matches = await firestore.collection("employeeLoginCredentials").where("tokenHash", "==", hash).limit(1).get();
    const credentialDoc = matches.docs[0];
    if (!credentialDoc) return res.status(401).json({ success: false, message: "This employee login QR is invalid or revoked." });
    const credentialRecord = credentialDoc.data();
    const isStaffCredential = credentialRecord.accountType === "staff";
    const targetRef = isStaffCredential
      ? firestore.collection("staff").doc(String(credentialRecord.staffDocId))
      : firestore.collection("employees").doc(String(credentialRecord.employeeId));
    const employeeSnapshot = await targetRef.get();
    const employee = employeeSnapshot.data();
    if (!employeeSnapshot.exists || !isUnexpiredEmployeeLoginCredential(credentialRecord) || (isStaffCredential ? !isActiveStaffRecord(employee) : employee.status !== "active")) return res.status(401).json({ success: false, message: "This employee login QR is expired, revoked, or inactive." });

    let account;
    if (employee.firebaseUid) account = await auth.getUser(employee.firebaseUid);
    else {
      const officialEmail = String(isStaffCredential ? employee.email || "" : employee.officialEmail || "").trim();
      if (officialEmail) {
        try { account = await auth.getUserByEmail(officialEmail); }
        catch (error) { if (error.code !== "auth/user-not-found") throw error; account = await auth.createUser({ email: officialEmail, displayName: employee.fullName || employee.referenceName || employee.name || "AiraSpark Staff", emailVerified: true, disabled: false }); }
      } else account = await auth.createUser({ displayName: employee.referenceName || employee.name || employee.staffId || "AiraSpark Staff", disabled: false });
      const linkedCollection = isStaffCredential ? "staff" : "employees";
      const linked = await firestore.collection(linkedCollection).where("firebaseUid", "==", account.uid).limit(1).get();
      if (!linked.empty && linked.docs[0].id !== employeeSnapshot.id) return res.status(409).json({ success: false, message: "This account is linked to a different employee profile." });
      await targetRef.update({ firebaseUid: account.uid, updatedAt: new Date().toISOString() });
    }
    if (account.disabled) return res.status(403).json({ success: false, message: "This employee account is disabled. Contact an administrator." });
    if (account.multiFactor?.enrolledFactors?.length) return res.status(403).json({ success: false, message: "Authenticator MFA is enabled on this account. Sign in with Firebase first factor and complete the authenticator challenge." });
    const role = isStaffCredential ? "staff" : await trustedPortalRole(account.uid);
    const sessionId = randomUUID();
    const now = Timestamp.now();
    const customToken = await auth.createCustomToken(account.uid, { employeeSessionId: sessionId, aeisRole: role, employeeLogin: true });
    const sessionRef = firestore.collection("employeeSessions").doc(sessionId);
    const loginLogRef = firestore.collection("employeeLoginLogs").doc();
    await firestore.runTransaction(async transaction => {
      const currentCredential = await transaction.get(credentialDoc.ref);
      const currentEmployee = await transaction.get(targetRef);
      const activeNow = isStaffCredential ? isActiveStaffRecord(currentEmployee.data()) : currentEmployee.data()?.status === "active";
      if (!currentCredential.exists || currentCredential.data().tokenHash !== hash || !isUnexpiredEmployeeLoginCredential(currentCredential.data()) || !currentEmployee.exists || !activeNow || currentEmployee.data().firebaseUid !== account.uid) throw new Error("This employee login QR was revoked or expired. Scan the current QR again.");
      const accountId = isStaffCredential ? employee.staffId : employee.employeeId;
      transaction.create(sessionRef, { sessionId, uid: account.uid, employeeId: isStaffCredential ? null : accountId, staffId: isStaffCredential ? accountId : null, role, deviceLabel: "Employee QR login", userAgent: String(req.get("user-agent") || "Unknown browser").slice(0, 300), createdAt: now, lastSeenAt: now, status: "active", source: "employee_login_qr" });
      transaction.create(loginLogRef, { employeeId: isStaffCredential ? null : accountId, staffId: isStaffCredential ? accountId : null, uid: account.uid, action: isStaffCredential ? "staff_qr_login" : "employee_qr_login", sessionId, credentialVersion: Number(credentialRecord.version || 1), userAgent: String(req.get("user-agent") || "Unknown browser").slice(0, 300), createdAt: now });
    });
    const accountId = isStaffCredential ? employee.staffId : employee.employeeId;
    return res.json({ success: true, customToken, role, sessionId, employee: { employeeId: accountId, fullName: employee.fullName || employee.name || employee.referenceName || accountId } });
  } catch (error) {
    console.error("Employee QR login failed:", error);
    return res.status(503).json({ success: false, message: "Could not complete employee QR sign-in. Try again or contact an administrator." });
  }
});

router.use(authenticate);

router.post("/scan/verify", authorizeEmployeeSession, async (req, res) => {
  try {
    if (!await allowScanVerification(req.firebaseUser.uid)) return res.status(429).json({ success: false, message: "Too many employee card checks. Wait fifteen minutes and try again." });
    const reference = typeof req.body?.reference === "string" ? req.body.reference : "";
    if (!isValidCardReference(reference)) return res.status(400).json({ success: false, message: "Invalid card reference." });
    const matches = await firestore.collection("employees").where("cardReference", "==", reference).limit(1).get();
    const employeeDoc = matches.docs[0];
    if (!employeeDoc || !isActiveCardRecord(employeeDoc.data(), reference)) return res.status(404).json({ success: false, message: "This employee card has expired, been revoked, or is inactive." });
    const employee = employeeDoc.data();
    const token = req.firebaseUser;
    const email = String(token.email || "").trim().toLowerCase();
    if (!token.email_verified || !email || email !== String(employee.officialEmail || "").trim().toLowerCase()) return res.status(403).json({ success: false, message: "Sign in with the verified official email assigned to this employee." });
    if (employee.firebaseUid && employee.firebaseUid !== token.uid) return res.status(403).json({ success: false, message: "This card belongs to another signed-in account." });
    if (!employee.firebaseUid) {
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

router.post("/:employeeId/login-credential", async (req, res) => {
  try {
    const employeeRef = firestore.collection("employees").doc(req.params.employeeId);
    const employeeSnapshot = await employeeRef.get();
    if (!employeeSnapshot.exists || employeeSnapshot.data().status !== "active") return res.status(404).json({ success: false, message: "Active employee not found." });
    const expiryText = typeof req.body?.expiresAt === "string" ? req.body.expiresAt : "";
    const requestedExpiry = /^\d{4}-\d{2}-\d{2}$/.test(expiryText) ? Date.parse(`${expiryText}T23:59:59.999Z`) : Number.NaN;
    if (!Number.isFinite(requestedExpiry) || new Date(requestedExpiry).toISOString().slice(0, 10) !== expiryText || requestedExpiry <= Date.now() || requestedExpiry > Date.now() + 366 * 24 * 60 * 60_000) return res.status(400).json({ success: false, message: "Choose a valid expiration date within the next year." });
    const expiresAt = requestedExpiry;
    const token = randomBytes(32).toString("base64url");
    const tokenHash = credentialHash(token);
    const credentialRef = firestore.collection("employeeLoginCredentials").doc(req.params.employeeId);
    const issuanceLogRef = firestore.collection("employeeLoginLogs").doc();
    const now = Timestamp.now();
    const version = await firestore.runTransaction(async transaction => {
      const current = await transaction.get(credentialRef);
      const nextVersion = Number(current.data()?.version || 0) + 1;
      transaction.set(credentialRef, { employeeId: req.params.employeeId, tokenHash, version: nextVersion, createdAt: now, createdBy: req.firebaseUser.uid, expiresAt: Timestamp.fromMillis(expiresAt), revokedAt: null });
      transaction.create(issuanceLogRef, { employeeId: req.params.employeeId, action: "employee_qr_credential_issued", credentialVersion: nextVersion, actorUid: req.firebaseUser.uid, createdAt: now });
      return nextVersion;
    });
    return res.json({ success: true, credential: token, expiresAt: new Date(expiresAt).toISOString(), version });
  } catch (error) { console.error(error); return res.status(500).json({ success: false, message: "Unable to issue employee QR credential." }); }
});

router.post("/:employeeId/login-credential/revoke", async (req, res) => {
  try {
    const ref = firestore.collection("employeeLoginCredentials").doc(req.params.employeeId);
    const snapshot = await ref.get();
    if (!snapshot.exists) return res.status(404).json({ success: false, message: "No active employee QR credential was found." });
    const now = Timestamp.now();
    const revokeLogRef = firestore.collection("employeeLoginLogs").doc();
    await firestore.runTransaction(async transaction => {
      const current = await transaction.get(ref);
      if (!current.exists || !current.data().tokenHash) throw new Error("No active employee QR credential was found.");
      transaction.update(ref, { tokenHash: null, revokedAt: now, revokedBy: req.firebaseUser.uid });
      transaction.create(revokeLogRef, { employeeId: req.params.employeeId, action: "employee_qr_credential_revoked", credentialVersion: Number(current.data().version || 1), actorUid: req.firebaseUser.uid, createdAt: now });
    });
    return res.json({ success: true });
  } catch (error) { console.error(error); return res.status(500).json({ success: false, message: "Unable to revoke employee QR credential." }); }
});

router.get("/staff/:staffDocId/login-credential", async (req, res) => {
  try {
    const credentialRef = firestore.collection("employeeLoginCredentials").doc(`staff_${req.params.staffDocId}`);
    const [staffSnapshot, credentialSnapshot] = await Promise.all([
      firestore.collection("staff").doc(req.params.staffDocId).get(),
      credentialRef.get(),
    ]);
    if (!staffSnapshot.exists) return res.status(404).json({ success: false, message: "Staff record not found." });
    const record = credentialSnapshot.data();
    return res.json({ success: true, issued: Boolean(record?.tokenHash), active: isActiveStaffRecord(staffSnapshot.data()) && isUnexpiredEmployeeLoginCredential(record), expiresAt: record?.expiresAt?.toDate?.().toISOString() || null, version: Number(record?.version || 0) });
  } catch (error) { console.error(error); return res.status(500).json({ success: false, message: "Unable to load Staff QR status." }); }
});

router.post("/staff/:staffDocId/login-credential", async (req, res) => {
  try {
    const staffRef = firestore.collection("staff").doc(req.params.staffDocId);
    const staffSnapshot = await staffRef.get();
    if (!staffSnapshot.exists || !isActiveStaffRecord(staffSnapshot.data())) return res.status(404).json({ success: false, message: "Active Staff record not found." });
    const expiryText = typeof req.body?.expiresAt === "string" ? req.body.expiresAt : "";
    const requestedExpiry = /^\d{4}-\d{2}-\d{2}$/.test(expiryText) ? Date.parse(`${expiryText}T23:59:59.999Z`) : Number.NaN;
    if (!Number.isFinite(requestedExpiry) || new Date(requestedExpiry).toISOString().slice(0, 10) !== expiryText || requestedExpiry <= Date.now() || requestedExpiry > Date.now() + 366 * 24 * 60 * 60_000) return res.status(400).json({ success: false, message: "Choose a valid expiration date within the next year." });
    const token = randomBytes(32).toString("base64url");
    const tokenHash = credentialHash(token);
    const credentialRef = firestore.collection("employeeLoginCredentials").doc(`staff_${req.params.staffDocId}`);
    const issueLogRef = firestore.collection("employeeLoginLogs").doc();
    const now = Timestamp.now();
    const version = await firestore.runTransaction(async transaction => {
      const [currentCredential, currentStaff] = await Promise.all([transaction.get(credentialRef), transaction.get(staffRef)]);
      if (!currentStaff.exists || !isActiveStaffRecord(currentStaff.data())) throw new Error("Staff record is inactive.");
      const nextVersion = Number(currentCredential.data()?.version || 0) + 1;
      transaction.set(credentialRef, { accountType: "staff", staffDocId: req.params.staffDocId, staffId: currentStaff.data().staffId, tokenHash, version: nextVersion, createdAt: now, createdBy: req.firebaseUser.uid, expiresAt: Timestamp.fromMillis(requestedExpiry), revokedAt: null });
      transaction.create(issueLogRef, { staffId: currentStaff.data().staffId, action: currentCredential.data()?.tokenHash ? "staff_qr_credential_regenerated" : "staff_qr_credential_issued", credentialVersion: nextVersion, actorUid: req.firebaseUser.uid, createdAt: now });
      return nextVersion;
    });
    return res.json({ success: true, credential: token, expiresAt: new Date(requestedExpiry).toISOString(), version });
  } catch (error) { console.error(error); return res.status(400).json({ success: false, message: error.message || "Unable to issue Staff QR credential." }); }
});

router.post("/staff/:staffDocId/login-credential/revoke", async (req, res) => {
  try {
    const ref = firestore.collection("employeeLoginCredentials").doc(`staff_${req.params.staffDocId}`);
    const current = await ref.get();
    if (!current.exists || !current.data().tokenHash) return res.status(404).json({ success: false, message: "No active Staff QR credential was found." });
    const now = Timestamp.now();
    const logRef = firestore.collection("employeeLoginLogs").doc();
    await firestore.runTransaction(async transaction => {
      const record = await transaction.get(ref);
      if (!record.exists || !record.data().tokenHash) throw new Error("No active Staff QR credential was found.");
      transaction.update(ref, { tokenHash: null, revokedAt: now, revokedBy: req.firebaseUser.uid });
      transaction.create(logRef, { staffId: record.data().staffId, action: "staff_qr_credential_revoked", credentialVersion: Number(record.data().version || 1), actorUid: req.firebaseUser.uid, createdAt: now });
    });
    return res.json({ success: true });
  } catch (error) { console.error(error); return res.status(500).json({ success: false, message: error.message || "Unable to revoke Staff QR credential." }); }
});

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
