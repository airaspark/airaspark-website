import express from "express";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { auth, firestore } from "../firebaseAdmin.js";
import { getAppCheck } from "firebase-admin/app-check";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { isActiveCardRecord, isActiveStaffRecord, isUnexpiredEmployeeLoginCredential, isValidCardReference, isValidEmployeeLoginCredential } from "../utils/aeisSecurity.js";
import { resolvePrincipal } from "../utils/authorization.js";
import { validateStaffInput } from "../../shared/staffValidation.js";
import { normalizeStaffRecords } from "../../shared/staffRecords.js";
import { allocateEmployeeId } from "../utils/employeeId.js";

const router = express.Router();
const statusValues = new Set(["active", "inactive", "terminated"]);
const employeeRoles = new Set(["STAFF", "HR", "FINANCE", "MARKETING", "TECH", "OPERATIONS"]);
const permissionValues = new Set(["employee.read", "employee.write", "employee.cards.write"]);
const profileFields = ["fullName", "photoUrl", "jobRole", "designation", "department", "officialEmail", "phone", "joiningDate", "managerEmployeeId", "status", "cardExpiresAt"];

async function writeAudit(actorUid, actorRole, action, targetId, targetCollection, metadata = {}) {
  try {
    await firestore.collection("auditLogs").add({ actorUid, actorRole: String(actorRole).toLowerCase(), action, targetId, targetCollection, metadata, createdAt: Timestamp.now() });
  } catch (error) {
    // Auditing is best-effort after the business transaction; do not turn a
    // successful employee write into a retry that could create a duplicate.
    console.error(`Unable to write ${action} audit event:`, error);
  }
}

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
    req.firebaseUser = await auth.verifyIdToken(header.slice(7), true);
    const principal = await resolvePrincipal(req.firebaseUser.uid);
    if (principal.data?.mustChangePassword === true) return res.status(403).json({ success: false, code: "PASSWORD_CHANGE_REQUIRED", message: "Change your temporary password before accessing employee features." });
    return next();
  } catch { return res.status(401).json({ success: false, message: "Invalid session or App Check token." }); }
}

async function authorizeEmployeeSession(req, res, next) {
  try {
    const tokenSession = req.firebaseUser.employeeSessionId;
    const sessionId = tokenSession || req.header("X-AEIS-Session");
    // Standard Firebase-authenticated portal users predate AEIS device sessions.
    // Continue to authorize those requests from their active server-side employee
    // record below; when a request is explicitly bound to an AEIS session, enforce
    // that session so revocation immediately blocks QR-authenticated tokens.
    if (!sessionId) return next();
    const snap = await firestore.collection("employeeSessions").doc(String(sessionId)).get();
    if (!snap.exists || snap.data().uid !== req.firebaseUser.uid || snap.data().status !== "active") return res.status(403).json({ success:false, message:"This employee device session has been revoked." });
    req.employeeSessionId = String(sessionId);
    return next();
  } catch (error) { console.error("Employee session check failed:",error); return res.status(500).json({success:false,message:"Could not validate this employee session."}); }
}

async function authorizeEmployeeManager(req, res, next) {
  try {
    const principal = await resolvePrincipal(req.firebaseUser.uid);
    if (!["ADMIN", "HR"].includes(principal.role)) return res.status(403).json({ success: false, message: "Employee management permission required." });
    req.principal = principal;
    req.employeeManager = { admin: principal.role === "ADMIN", employeeId: principal.recordId };
    return next();
  } catch (error) {
    console.error("Employee authorization failed:", error);
    return res.status(500).json({ success: false, message: "Authorization failed." });
  }
}

function requireAdminQr(req, res, next) {
  if (req.employeeManager?.admin) return next();
  return res.status(403).json({ success: false, message: "Only Admin can manage Login QR credentials." });
}

async function syncEmployeeAccountAccess(uid, active) {
  const userRef = firestore.collection("users").doc(uid);
  const userDoc = await userRef.get();
  if (!active) {
    await userRef.set({ role: "inactive", isLinked: false, accountActive: false, updatedAt: new Date().toISOString() }, { merge: true });
    const currentClaims = (await auth.getUser(uid)).customClaims || {};
    await auth.setCustomUserClaims(uid, { ...currentClaims, role: "inactive", aeisRole: "inactive", aeisLinked: false, employeeLogin: false });
    await auth.updateUser(uid, { disabled: true });
    await auth.revokeRefreshTokens(uid);
    return;
  }
  const principal = await resolvePrincipal(uid);
  if (principal.role === "PENDING" || principal.role === "CUSTOMER") throw new Error("Could not resolve an active employee role after reactivation.");
  const role = principal.role.toLowerCase();
  const entityId = principal.data?.employeeId || principal.data?.staffId || principal.data?.adminId || principal.recordId;
  const currentClaims = (await auth.getUser(uid)).customClaims || {};
  await auth.updateUser(uid, { disabled: false });
  await auth.setCustomUserClaims(uid, { ...currentClaims, role, aeisRole: role, aeisEntityId: entityId || "", aeisLinked: true, employeeLogin: true });
  await userRef.set({ uid, role, entityId: entityId || null, isLinked: true, accountActive: true, updatedAt: new Date().toISOString(), ...(userDoc.exists ? {} : { createdAt: new Date().toISOString() }) }, { merge: true });
  await auth.revokeRefreshTokens(uid);
}

function cleanProfile(body, allowPermissions) {
  const profile = {};
  for (const field of profileFields) profile[field] = typeof body?.[field] === "string" ? body[field].trim() : "";
  // Older profile clients still send designation. Keep it readable, while
  // treating jobRole as the current canonical field.
  profile.jobRole = profile.jobRole || profile.designation;
  profile.designation = profile.designation || profile.jobRole;
  if (!profile.cardExpiresAt) profile.cardExpiresAt = null;
  if (profile.fullName.length < 2 || profile.fullName.length > 120) throw new Error("Enter a valid employee name.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(profile.officialEmail)) throw new Error("Enter a valid official email address.");
  if (!profile.jobRole || !profile.department || !/^\d{4}-\d{2}-\d{2}$/.test(profile.joiningDate)) throw new Error("Job role, department, and joining date are required.");
  if (!statusValues.has(profile.status)) throw new Error("Invalid employee status.");
  if (allowPermissions && body?.role !== undefined) {
    const role = String(body.role).trim().toUpperCase().replace(/[ -]+/g, "_");
    const normalizedRole = role === "NORMAL_STAFF" ? "STAFF" : role;
    if (!employeeRoles.has(normalizedRole)) throw new Error("Employee role must be HR, Finance, Marketing, Tech, Operations, or Normal Staff. Admin access is managed separately.");
    profile.role = normalizedRole;
  }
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
    if (hash === "invalid") return res.status(401).json({ success: false, message: "This Login QR is invalid or revoked." });
    const matches = await firestore.collection("employeeLoginCredentials").where("tokenHash", "==", hash).limit(1).get();
    const credentialDoc = matches.docs[0];
    if (!credentialDoc) return res.status(401).json({ success: false, message: "This Login QR is invalid or revoked." });
    const credentialRecord = credentialDoc.data();
    const isStaffCredential = credentialRecord.accountType === "staff";
    const targetRef = isStaffCredential
      ? firestore.collection("staff").doc(String(credentialRecord.staffDocId))
      : firestore.collection("employees").doc(String(credentialRecord.employeeId));
    const employeeSnapshot = await targetRef.get();
    const employee = employeeSnapshot.data();
    if (!employeeSnapshot.exists || !isUnexpiredEmployeeLoginCredential(credentialRecord) || (isStaffCredential ? !isActiveStaffRecord(employee) : employee.status !== "active")) return res.status(401).json({ success: false, message: "This Login QR is expired, revoked, or inactive." });

    let account;
    if (employee.firebaseUid) account = await auth.getUser(employee.firebaseUid);
    else {
      const officialEmail = String(isStaffCredential ? employee.email || "" : employee.officialEmail || "").trim();
      if (officialEmail) {
        try { account = await auth.getUserByEmail(officialEmail); }
        catch (error) { if (error.code !== "auth/user-not-found") throw error; account = await auth.createUser({ email: officialEmail, displayName: employee.fullName || employee.referenceName || employee.name || "AiraSpark™ Staff", emailVerified: true, disabled: false }); }
      } else account = await auth.createUser({ displayName: employee.referenceName || employee.name || employee.staffId || "AiraSpark™ Staff", disabled: false });
      const linkedCollection = isStaffCredential ? "staff" : "employees";
      const linked = await firestore.collection(linkedCollection).where("firebaseUid", "==", account.uid).limit(1).get();
      if (!linked.empty && linked.docs[0].id !== employeeSnapshot.id) return res.status(409).json({ success: false, message: "This account is linked to a different employee profile." });
      await targetRef.update({ firebaseUid: account.uid, updatedAt: new Date().toISOString() });
    }
    if (account.disabled) return res.status(403).json({ success: false, message: "This employee account is disabled. Contact an administrator." });
    if (account.multiFactor?.enrolledFactors?.length) return res.status(403).json({ success: false, message: "Authenticator MFA is enabled on this account. Sign in with Firebase first factor and complete the authenticator challenge." });
    const role = (await resolvePrincipal(account.uid)).role.toLowerCase();
    const businessEmployeeId = employee.employeeId || employee.staffId || accountId;
    const sessionId = randomUUID();
    const now = Timestamp.now();
    const customToken = await auth.createCustomToken(account.uid, { employeeSessionId: sessionId, aeisRole: role, aeisEntityId: businessEmployeeId, aeisLinked: true, employeeLogin: true });
    const sessionRef = firestore.collection("employeeSessions").doc(sessionId);
    const loginLogRef = firestore.collection("employeeLoginLogs").doc();
    await firestore.runTransaction(async transaction => {
      const currentCredential = await transaction.get(credentialDoc.ref);
      const currentEmployee = await transaction.get(targetRef);
      const activeNow = isStaffCredential ? isActiveStaffRecord(currentEmployee.data()) : currentEmployee.data()?.status === "active";
      if (!currentCredential.exists || currentCredential.data().tokenHash !== hash || !isUnexpiredEmployeeLoginCredential(currentCredential.data()) || !currentEmployee.exists || !activeNow || currentEmployee.data().firebaseUid !== account.uid) throw new Error("This Login QR was revoked or expired. Scan the current QR again.");
      const staffId = isStaffCredential ? employee.staffId : null;
      transaction.create(sessionRef, { sessionId, uid: account.uid, employeeId: businessEmployeeId, staffId, role, deviceLabel: "Employee QR login", userAgent: String(req.get("user-agent") || "Unknown browser").slice(0, 300), createdAt: now, lastSeenAt: now, status: "active", source: "employee_login_qr" });
      transaction.create(loginLogRef, { employeeId: businessEmployeeId, staffId, uid: account.uid, action: isStaffCredential ? "staff_qr_login" : "employee_qr_login", sessionId, credentialVersion: Number(credentialRecord.version || 1), userAgent: String(req.get("user-agent") || "Unknown browser").slice(0, 300), createdAt: now });
    });
    return res.json({ success: true, customToken, role, sessionId, employee: { employeeId: businessEmployeeId, fullName: employee.fullName || employee.name || employee.referenceName || businessEmployeeId } });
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
    return res.json({ success: true, employee: { employeeId: employee.employeeId, fullName: employee.fullName, jobRole: employee.jobRole || employee.designation, designation: employee.designation || employee.jobRole, department: employee.department } });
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

router.get("/:employeeId/login-credential", requireAdminQr, async (req, res, next) => {
  if (req.params.employeeId === "staff") return next();
  try {
    const [employee, credential] = await Promise.all([
      firestore.collection("employees").doc(req.params.employeeId).get(),
      firestore.collection("employeeLoginCredentials").doc(req.params.employeeId).get(),
    ]);
    if (!employee.exists) return res.status(404).json({ success: false, message: "Employee record not found." });
    const record = credential.data();
    return res.json({ success: true, issued: Boolean(record?.tokenHash), active: employee.data().status === "active" && isUnexpiredEmployeeLoginCredential(record), expiresAt: record?.expiresAt?.toDate?.().toISOString() || null, version: Number(record?.version || 0) });
  } catch (error) { console.error(error); return res.status(500).json({ success: false, message: "Unable to load employee QR status." }); }
});

router.get("/staff", async (req, res) => {
  try {
    const [staffSnapshot, employeesSnapshot] = await Promise.all([
      // Read unfiltered collections: Firestore orderBy omits legacy documents
      // that do not contain the ordered field. Sort after schema normalization.
      firestore.collection("staff").get(),
      firestore.collection("employees").get(),
    ]);
    const records = staffSnapshot.docs.map((item) => ({ id: item.id, data: item.data(), sourceType: "staff" }));
    records.push(...employeesSnapshot.docs.map((item) => ({ id: item.id, data: item.data(), sourceType: "employees" })));
    const staff = normalizeStaffRecords(records);
    return res.json({ success: true, staff });
  } catch (error) {
    console.error("Staff list load failed:", error);
    return res.status(500).json({ success: false, message: "Unable to load staff records." });
  }
});

router.post("/staff", async (req, res) => {
  let newAuthUid = null;
  let createdStaffRef = null;
  let createdUserProfileRef = null;
  try {
    const { errors, values } = validateStaffInput(req.body);
    if (Object.keys(errors).length) return res.status(400).json({ success: false, message: Object.values(errors)[0], fieldErrors: errors });
    const { name, email, phone, department, employeeRole, joiningDate, referenceName, active } = values;
    const status = active ? "active" : "inactive";
    const now = new Date();
    const year = now.getUTCFullYear();
    const normalizedEmail = email.trim().toLowerCase();
    const [staffMatches, employeeMatches] = await Promise.all([
      firestore.collection("staff").get(),
      firestore.collection("employees").get(),
    ]);
    const duplicate = [...staffMatches.docs, ...employeeMatches.docs].some((record) => {
      const data = record.data();
      return String(data.email || data.authEmail || data.officialEmail || "").trim().toLowerCase() === normalizedEmail;
    });
    if (duplicate) return res.status(409).json({ success: false, message: "An employee profile already uses this official email. Find that Staff ID and use the secure password reset action if needed." });

    try {
      await auth.getUserByEmail(normalizedEmail);
      return res.status(409).json({ success: false, message: "This official email is already attached to an account. Resolve the existing account before creating another employee." });
    } catch (lookupError) {
      if (lookupError?.code !== "auth/user-not-found") throw lookupError;
    }

    const temporaryPassword = `${randomBytes(24).toString("base64url")}aA1!`;
    const authUser = await auth.createUser({ email: normalizedEmail, password: temporaryPassword, displayName: name, disabled: status !== "active" });
    newAuthUid = authUser.uid;
    const staffDoc = firestore.collection("staff").doc();
    createdStaffRef = staffDoc;
    const created = await firestore.runTransaction(async (transaction) => {
      const employeeId = await allocateEmployeeId(transaction, firestore, year, now);
      const staffId = employeeId;
      const record = {
        employeeId, staffId, firebaseUid: authUser.uid, name, email: normalizedEmail, phone,
        department, joiningDate, referenceName,
        active: status === "active", status, role: req.principal.role === "ADMIN" ? employeeRole : "STAFF", profileCompleted: true, googleLinked: false,
        mustChangePassword: true, credentialStatus: "temporary",
        createdAt: now, updatedAt: now, createdBy: req.firebaseUser.uid,
      };
      transaction.create(staffDoc, record);
      return { ...record, id: staffDoc.id };
    });
    const accessRole = String(created.role || "STAFF").toLowerCase();
    await auth.setCustomUserClaims(authUser.uid, { ...(authUser.customClaims || {}), role: accessRole, aeisRole: accessRole, aeisEntityId: created.employeeId, aeisLinked: true, employeeLogin: true });
    // Keep the Auth account, canonical Staff record, and client-facing profile
    // consistent. This UID is newly created above, so deleting this profile is
    // a safe compensation if a later provisioning step fails.
    createdUserProfileRef = firestore.collection("users").doc(authUser.uid);
    await createdUserProfileRef.set({ uid: authUser.uid, email: normalizedEmail, phone: phone || null, displayName: name, photoURL: null, role: accessRole, entityId: created.employeeId, isLinked: true, accountActive: active, mustChangePassword: true, credentialStatus: "temporary", createdAt: now, updatedAt: now, lastLoginAt: null }, { merge: true });
    try {
      await firestore.collection("activityLogs").add({ actorUid: req.firebaseUser.uid, actorRole: req.principal.role.toLowerCase(), action: "employee_created", targetId: created.staffId, targetCollection: "staff", metadata: { role: created.role }, createdAt: now });
    } catch (error) {
      console.error("Unable to write staff creation activity log:", error);
    }
    await writeAudit(req.firebaseUser.uid, req.principal.role, "employee_created", created.employeeId, "staff", { role: created.role, staffId: created.staffId });
    return res.status(201).json({ success: true, staff: created, temporaryPassword });
  } catch (error) {
    if (createdStaffRef) {
      try { await createdStaffRef.delete(); } catch (rollbackError) { console.error("Staff profile rollback failed:", rollbackError); }
    }
    if (createdUserProfileRef) {
      try { await createdUserProfileRef.delete(); } catch (rollbackError) { console.error("New user profile rollback failed:", rollbackError); }
    }
    if (newAuthUid) {
      try { await auth.deleteUser(newAuthUid); } catch (rollbackError) { console.error("Temporary Auth account rollback failed:", rollbackError); }
    }
    console.error("Staff creation failed:", error);
    return res.status(500).json({ success: false, message: "Unable to create staff." });
  }
});

router.patch("/staff/:staffDocId", async (req, res) => {
const allowed = ["name", "email", "phone", "active", "department"];
  const changes = {};
  for (const key of allowed) {
    if (req.body?.[key] !== undefined) changes[key] = req.body[key];
  }
  if (!Object.keys(changes).length || (changes.active !== undefined && typeof changes.active !== "boolean")) return res.status(400).json({ success: false, message: "No valid staff changes were provided." });
  try {
    const sourceType = req.body?.sourceType === "employees" ? "employees" : "staff";
    const ref = firestore.collection(sourceType).doc(req.params.staffDocId);
    const snapshot = await ref.get();
    if (!snapshot.exists) return res.status(404).json({ success: false, message: "Staff record not found." });
    const staff = snapshot.data();
    const wasActive = sourceType === "employees" ? staff.status === "active" : staff.active !== false && String(staff.status || "active").toLowerCase() === "active";
    const persistedChanges = sourceType === "employees" ? {
      ...(changes.name !== undefined ? { fullName: changes.name } : {}),
      ...(changes.email !== undefined ? { officialEmail: changes.email } : {}),
      ...(changes.phone !== undefined ? { phone: changes.phone } : {}),
      ...(changes.department !== undefined ? { department: changes.department } : {}),
      ...(changes.active !== undefined ? { status: changes.active ? "active" : "inactive" } : {}),
      updatedAt: new Date().toISOString(),
    } : { ...changes, updatedAt: new Date() };
    await ref.update(persistedChanges);
    if (changes.active === false && wasActive) {
      const credentialRef = firestore.collection("employeeLoginCredentials").doc(sourceType === "employees" ? req.params.staffDocId : `staff_${req.params.staffDocId}`);
      await firestore.runTransaction(async (transaction) => {
        const credential = await transaction.get(credentialRef);
        if (!credential.exists || !credential.data().tokenHash) return;
        transaction.update(credentialRef, { tokenHash: null, revokedAt: new Date(), revokedBy: req.firebaseUser.uid, revokeReason: "employee_deactivated" });
        transaction.create(firestore.collection("employeeLoginLogs").doc(), { employeeId: staff.employeeId || staff.staffId, action: "employee_qr_credential_revoked", credentialVersion: Number(credential.data().version || 1), actorUid: req.firebaseUser.uid, createdAt: new Date() });
      });
    }
    if (typeof changes.active === "boolean" && changes.active !== wasActive && staff.firebaseUid) {
      await syncEmployeeAccountAccess(staff.firebaseUid, changes.active);
      if (!changes.active) {
        const sessions = await firestore.collection("employeeSessions").where("uid", "==", staff.firebaseUid).get();
        for (let offset = 0; offset < sessions.docs.length; offset += 400) {
          const batch = firestore.batch();
          sessions.docs.slice(offset, offset + 400).filter((item) => item.data().status === "active").forEach((item) => batch.update(item.ref, { status: "revoked", revokedAt: new Date(), revokeReason: "employee_deactivated" }));
          await batch.commit();
        }
      }
    }
    await firestore.collection("activityLogs").add({ actorUid: req.firebaseUser.uid, actorRole: req.principal.role.toLowerCase(), action: changes.active === false ? "employee_deactivated" : "employee_edited", targetId: staff.staffId || staff.employeeId, targetCollection: sourceType, metadata: Object.keys(changes), createdAt: new Date() });
    await writeAudit(req.firebaseUser.uid, req.principal.role, changes.active === false ? "employee_deactivated" : "employee_edited", staff.employeeId || staff.staffId, sourceType, Object.keys(changes));
    return res.json({ success: true });
  } catch (error) {
    console.error("Staff update failed:", error);
    return res.status(500).json({ success: false, message: "Unable to update the staff record." });
  }
});

router.post("/staff/:staffDocId/role", requireAdminQr, async (req, res) => {
  const rawRole = String(req.body?.role || "").trim().toUpperCase().replace(/[ -]+/g, "_");
  const role = rawRole === "NORMAL_STAFF" ? "STAFF" : rawRole;
  if (!employeeRoles.has(role)) return res.status(400).json({ success: false, message: "Choose HR, Finance, Marketing, Tech, Operations, or Normal Staff." });
  try {
    const sourceType = req.body?.sourceType === "employees" ? "employees" : "staff";
    const staffRef = firestore.collection(sourceType).doc(req.params.staffDocId);
    const staffSnap = await staffRef.get();
    if (!staffSnap.exists) return res.status(404).json({ success: false, message: "Staff record not found." });
    const staff = staffSnap.data();
    if (staff.firebaseUid) {
      const userRef = firestore.collection("users").doc(staff.firebaseUid);
      // Invalidate the old role while its source record and token claims are
      // being synchronized. A partial failure therefore denies access safely.
      await userRef.set({ role: "inactive", isLinked: false, accountActive: false, updatedAt: new Date() }, { merge: true });
      await staffRef.update({ role, updatedAt: new Date() });
      await userRef.set({ role: role.toLowerCase(), entityId: staff.employeeId || staff.staffId, isLinked: true, accountActive: true, updatedAt: new Date() }, { merge: true });
      const authUser = await auth.getUser(staff.firebaseUid);
      await auth.setCustomUserClaims(staff.firebaseUid, { ...(authUser.customClaims || {}), role: role.toLowerCase(), aeisRole: role.toLowerCase(), aeisEntityId: staff.employeeId || staff.staffId || "", aeisLinked: true, employeeLogin: true });
      await auth.revokeRefreshTokens(staff.firebaseUid);
      const sessions = await firestore.collection("employeeSessions").where("uid", "==", staff.firebaseUid).get();
      const batch = firestore.batch();
      sessions.docs.filter((item) => item.data().status === "active").forEach((item) => batch.update(item.ref, { status: "revoked", revokedAt: new Date(), revokeReason: "role_changed" }));
      if (sessions.size) await batch.commit();
    }
    else await staffRef.update({ role, updatedAt: new Date() });
    await firestore.collection("activityLogs").add({ actorUid: req.firebaseUser.uid, actorRole: "admin", action: "employee_role_assigned", targetId: staff.staffId || staff.employeeId, targetCollection: sourceType, metadata: { role }, createdAt: new Date() });
    await writeAudit(req.firebaseUser.uid, "ADMIN", "employee_role_assigned", staff.employeeId || staff.staffId, sourceType, { role });
    return res.json({ success: true, role });
  } catch (error) {
    console.error("Staff role update failed:", error);
    return res.status(500).json({ success: false, message: "Unable to update employee role." });
  }
});

router.delete("/staff/:staffDocId", requireAdminQr, async (req, res) => {
  const sourceType = req.body?.sourceType === "employees" ? "employees" : "staff";
  const ref = firestore.collection(sourceType).doc(req.params.staffDocId);
  try {
    const snapshot = await ref.get();
    if (!snapshot.exists) return res.status(404).json({ success: false, message: "Employee record not found." });
    const employee = snapshot.data();
    const employeeId = employee.employeeId || employee.staffId || ref.id;
    if (employee.firebaseUid) {
      await syncEmployeeAccountAccess(employee.firebaseUid, false);
      const sessions = await firestore.collection("employeeSessions").where("uid", "==", employee.firebaseUid).get();
      for (let offset = 0; offset < sessions.docs.length; offset += 400) {
        const batch = firestore.batch();
        sessions.docs.slice(offset, offset + 400).filter((item) => item.data().status === "active").forEach((item) => batch.update(item.ref, { status: "revoked", revokedAt: Timestamp.now(), revokeReason: "employee_record_deleted" }));
        await batch.commit();
      }
    }
    const credentialId = sourceType === "employees" ? req.params.staffDocId : `staff_${req.params.staffDocId}`;
    const credentialRef = firestore.collection("employeeLoginCredentials").doc(credentialId);
    const credential = await credentialRef.get();
    if (credential.exists && credential.data()?.tokenHash) {
      await credentialRef.update({ tokenHash: null, revokedAt: Timestamp.now(), revokedBy: req.firebaseUser.uid, revokeReason: "employee_record_deleted" });
    }
    await ref.delete();
    await writeAudit(req.firebaseUser.uid, "ADMIN", "employee_permanently_deleted", employeeId, sourceType, { uid: employee.firebaseUid || null, qrRevoked: Boolean(credential.exists) });
    return res.json({ success: true });
  } catch (error) {
    console.error("Employee record deletion failed:", error);
    return res.status(500).json({ success: false, message: "Unable to delete the employee record." });
  }
});

router.post("/:employeeId/login-credential", requireAdminQr, async (req, res) => {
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
    await writeAudit(req.firebaseUser.uid, "ADMIN", "employee_qr_generated", req.params.employeeId, "employees", { version, expiresAt: new Date(expiresAt).toISOString() });
    return res.json({ success: true, credential: token, expiresAt: new Date(expiresAt).toISOString(), version });
  } catch (error) { console.error(error); return res.status(500).json({ success: false, message: "Unable to issue employee QR credential." }); }
});

router.post("/:employeeId/login-credential/revoke", requireAdminQr, async (req, res) => {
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
    await writeAudit(req.firebaseUser.uid, "ADMIN", "employee_qr_revoked", req.params.employeeId, "employees");
    return res.json({ success: true });
  } catch (error) { console.error(error); return res.status(500).json({ success: false, message: "Unable to revoke employee QR credential." }); }
});

router.post("/staff/:staffDocId/temporary-password", requireAdminQr, async (req, res) => {
  let newlyCreatedAuthUid = null;
  let resetProfileRef = null;
  let originalProfile = null;
  let resetMetadataStarted = false;
  try {
    const sourceType = req.body?.sourceType === "employees" ? "employees" : "staff";
    const profileRef = firestore.collection(sourceType).doc(req.params.staffDocId);
    resetProfileRef = profileRef;
    const snapshot = await profileRef.get();
    if (!snapshot.exists) return res.status(404).json({ success: false, message: "Staff record not found." });
    const staff = snapshot.data();
    originalProfile = staff;
    const email = String(staff.email || staff.authEmail || staff.officialEmail || "").trim().toLowerCase();
    if (!email) return res.status(409).json({ success: false, message: "Add an official email before resetting this employee's password." });
    const temporaryPassword = `${randomBytes(24).toString("base64url")}aA1!`;
    let account;
    if (staff.firebaseUid) {
      account = await auth.getUser(staff.firebaseUid);
      if ((account.email || "").trim().toLowerCase() !== email) return res.status(409).json({ success: false, message: "The linked Auth account does not match this employee's official email." });
    } else {
      let existingAccount = null;
      try {
        existingAccount = await auth.getUserByEmail(email);
      } catch (error) {
        if (error?.code !== "auth/user-not-found") throw error;
      }
      if (existingAccount) {
        const linkedPrincipal = await resolvePrincipal(existingAccount.uid);
        if (linkedPrincipal.role !== "PENDING") return res.status(409).json({ success: false, message: "This email is already linked to another portal account." });
        account = existingAccount;
      } else {
        account = await auth.createUser({ email, password: temporaryPassword, displayName: staff.name || staff.fullName || undefined, disabled: staff.active === false || staff.isActive === false || String(staff.status || "active").toLowerCase() !== "active" });
        newlyCreatedAuthUid = account.uid;
      }
    }
    const role = String(staff.role || "STAFF").toLowerCase();
    const employeeActive = staff.active !== false && staff.isActive !== false && String(staff.status || "active").toLowerCase() === "active";
    const employeeId = String(staff.employeeId || staff.staffId || req.params.staffDocId);
    // Install the server-controlled first-login gate before changing an
    // existing account's password. This makes a partial reset fail closed in
    // Firestore and in employee APIs if a later Auth operation fails.
    resetMetadataStarted = true;
    await profileRef.update({ firebaseUid: account.uid, ...(sourceType === "staff" ? { profileCompleted: true } : {}), mustChangePassword: true, credentialStatus: "temporary", updatedAt: new Date() });
    await firestore.collection("users").doc(account.uid).set({ uid: account.uid, email, phone: staff.phone || null, displayName: staff.name || staff.fullName || staff.referenceName || null, photoURL: staff.photo || staff.photoUrl || null, role, entityId: employeeId, isLinked: true, accountActive: employeeActive, mustChangePassword: true, credentialStatus: "temporary", updatedAt: new Date().toISOString() }, { merge: true });
    await auth.revokeRefreshTokens(account.uid);
    if (!newlyCreatedAuthUid) await auth.updateUser(account.uid, { password: temporaryPassword, displayName: staff.name || staff.fullName || account.displayName, disabled: !employeeActive });
    const currentAccount = await auth.getUser(account.uid);
    await auth.setCustomUserClaims(account.uid, { ...(currentAccount.customClaims || {}), role, aeisRole: role, aeisEntityId: employeeId, aeisLinked: true, employeeLogin: true });
    const sessions = await firestore.collection("employeeSessions").where("uid", "==", account.uid).get();
    for (let offset = 0; offset < sessions.docs.length; offset += 450) {
      const batch = firestore.batch();
      for (const session of sessions.docs.slice(offset, offset + 450)) batch.update(session.ref, { status: "revoked", revokedAt: Timestamp.now(), revokedBy: req.firebaseUser.uid, revokeReason: "temporary_password_reset" });
      await batch.commit();
    }
    await writeAudit(req.firebaseUser.uid, "ADMIN", "employee_temporary_password_reset", employeeId, sourceType, { uid: account.uid });
    return res.json({ success: true, temporaryPassword });
  } catch (error) {
    if (newlyCreatedAuthUid) {
      let profileRestored = true;
      if (resetMetadataStarted && resetProfileRef && originalProfile) {
        const restoredFields = {};
        for (const field of ["firebaseUid", "profileCompleted", "mustChangePassword", "credentialStatus", "updatedAt"]) {
          restoredFields[field] = Object.prototype.hasOwnProperty.call(originalProfile, field) ? originalProfile[field] : FieldValue.delete();
        }
        try { await resetProfileRef.update(restoredFields); }
        catch (rollbackError) { profileRestored = false; console.error("New reset profile rollback failed; keeping Auth account linked for recovery:", rollbackError); }
      }
      if (profileRestored) {
        try { await firestore.collection("users").doc(newlyCreatedAuthUid).delete(); } catch (rollbackError) { console.error("New reset user profile rollback failed:", rollbackError); }
        try { await auth.deleteUser(newlyCreatedAuthUid); } catch (rollbackError) { console.error("New reset Auth account rollback failed:", rollbackError); }
      }
    }
    console.error("Temporary employee password reset failed:", error);
    return res.status(500).json({ success: false, message: "Unable to reset the employee password. Try again or contact support." });
  }
});

router.get("/staff/:staffDocId/login-credential", requireAdminQr, async (req, res) => {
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

router.post("/staff/:staffDocId/login-credential", requireAdminQr, async (req, res) => {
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
    await writeAudit(req.firebaseUser.uid, "ADMIN", "staff_qr_generated", staffSnapshot.data().employeeId || staffSnapshot.data().staffId, "staff", { version, expiresAt: new Date(requestedExpiry).toISOString() });
    return res.json({ success: true, credential: token, expiresAt: new Date(requestedExpiry).toISOString(), version });
  } catch (error) { console.error(error); return res.status(400).json({ success: false, message: error.message || "Unable to issue Staff QR credential." }); }
});

router.post("/staff/:staffDocId/login-credential/revoke", requireAdminQr, async (req, res) => {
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
    await writeAudit(req.firebaseUser.uid, "ADMIN", "staff_qr_revoked", current.data().employeeId || current.data().staffId, "staff");
    return res.json({ success: true });
  } catch (error) { console.error(error); return res.status(500).json({ success: false, message: error.message || "Unable to revoke Staff QR credential." }); }
});

router.get("/", async (req, res) => {
  try {
    const snapshot = await firestore.collection("employees").get();
    const employees = snapshot.docs.map((item) => ({ id: item.id, ...item.data(), employeeId: item.data().employeeId || item.id }));
    employees.sort((a, b) => String(a.employeeId).localeCompare(String(b.employeeId)));
    return res.json({ success: true, employees });
  } catch (error) { console.error(error); return res.status(500).json({ success: false, message: "Unable to load employees." }); }
});

router.post("/", async (req, res) => {
  try {
    const profile = cleanProfile(req.body, req.employeeManager.admin);
    const now = new Date();
    const year = now.getUTCFullYear();
    const employee = await firestore.runTransaction(async (transaction) => {
      const employeeId = await allocateEmployeeId(transaction, firestore, year, now);
      const employeeRef = firestore.collection("employees").doc(employeeId);
      const record = { ...profile, role: profile.role || "STAFF", permissions: profile.permissions || ["employee.read"], employeeId, firebaseUid: null, cardReference: randomUUID(), cardVersion: 1, createdAt: now.toISOString(), updatedAt: now.toISOString() };
      transaction.create(employeeRef, record);
      return { id: employeeId, ...record };
    });
    await writeAudit(req.firebaseUser.uid, req.principal.role, "employee_created", employee.employeeId, "employees", { role: employee.role });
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
    if (profile.status !== snapshot.data().status && snapshot.data().firebaseUid) {
      await syncEmployeeAccountAccess(snapshot.data().firebaseUid, profile.status === "active");
    }
    await writeAudit(req.firebaseUser.uid, req.principal.role, profile.status === "inactive" || profile.status === "terminated" ? "employee_deactivated" : "employee_edited", req.params.employeeId, "employees", { role: profile.role || snapshot.data().role, status: profile.status });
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
