import express from "express";
import { createHash, randomBytes, randomUUID, scryptSync } from "node:crypto";
import bcrypt from "bcryptjs";
import { Timestamp } from "firebase-admin/firestore";
import { auth, firestore, authenticatorCodeHmacKey } from "../firebaseAdmin.js";
import { resolvePrincipal } from "../utils/authorization.js";
import { getAppCheck } from "firebase-admin/app-check";
import { consumeRecoveryCode, isActiveSessionRecord } from "../utils/aeisSecurity.js";
import { authenticatorCodeHash, AUTHENTICATOR_CODE_TTL_MS, generateAuthenticatorLoginCode, isAuthenticatorCodeUnexpired, isAuthenticatorLoginCode, isMobileAuthenticatorSession } from "../utils/authenticatorLoginCode.js";
import { isAuthenticatorCredentialBoundToProfile, isEligibleAuthenticatorPrincipal, isAuthenticatorRole, isLinkedActiveAuthenticatorProfile, resolveAuthenticatorProfileRole } from "../utils/authenticatorAccess.js";

const router = express.Router();
router.use(async(req,res,next)=>{if(process.env.REQUIRE_APPCHECK!=="true")return next();const token=req.header("X-Firebase-AppCheck");if(!token)return res.status(401).json({success:false,message:"App Check token required."});try{await getAppCheck().verifyToken(token);return next();}catch{return res.status(401).json({success:false,message:"Invalid App Check token."});}});
const CHALLENGE_MS = 120_000;
const SESSION_COOKIE = "aeis_desktop_challenge";
const hash = (value) => createHash("sha256").update(String(value)).digest("hex");
const cookieValue = (request, key) => { const entry = String(request.headers.cookie || "").split(";").map((v) => v.trim()).find((v) => v.startsWith(`${key}=`)); return entry ? decodeURIComponent(entry.slice(key.length + 1)) : ""; };
// Express req.ip only trusts forwarded headers when the app is explicitly configured to trust a proxy.
const clientIp = (req) => String(req.ip || req.socket?.remoteAddress || "unknown").slice(0, 100);
const context = (req) => String(req.get("user-agent") || "Unknown browser").slice(0, 300);
let missingAuthenticatorKeyDiagnosticWritten = false;

function reportMissingAuthenticatorCodeKey() {
  if (missingAuthenticatorKeyDiagnosticWritten) return;
  missingAuthenticatorKeyDiagnosticWritten = true;
  console.error("[AEIS] Authenticator Code unavailable: configure the existing Firebase Admin service-account private key via FIREBASE_PRIVATE_KEY or server/firebase-admin-key.json (private_key). No credential value was logged.");
}

async function rateLimit(key, maximum, windowMs) {
  const id = hash(key); const ref = firestore.collection("employeeLoginRateLimits").doc(id); const now = Date.now();
  return firestore.runTransaction(async (tx) => { const snap = await tx.get(ref); const data = snap.data() || {}; const start = Number(data.startedAt || 0); const count = start && now - start < windowMs ? Number(data.count || 0) + 1 : 1; const startedAt = start && now - start < windowMs ? start : now; tx.set(ref, { startedAt, count, expiresAt: Timestamp.fromMillis(startedAt + windowMs * 2) }); return count <= maximum; });
}

async function userFromToken(req, res, next) {
  const bearer = req.header("Authorization"); if (!bearer?.startsWith("Bearer ")) return res.status(401).json({ success:false, message:"Sign in to continue." });
  try { req.firebaseUser = await auth.verifyIdToken(bearer.slice(7), true); const principal = await resolvePrincipal(req.firebaseUser.uid); if (principal.data?.mustChangePassword === true) return res.status(403).json({ success:false, code:"PASSWORD_CHANGE_REQUIRED", message:"Change your temporary password before accessing employee features." }); return next(); }
  catch { return res.status(401).json({ success:false, message:"Your sign-in session is invalid or expired." }); }
}

async function requireEmployeeSession(req,res,next){try{const id=req.firebaseUser.employeeSessionId||req.header("X-AEIS-Session");if(!id)return res.status(403).json({success:false,message:"Register this device session before continuing."});const snap=await firestore.collection("employeeSessions").doc(String(id)).get();if(!snap.exists||!isActiveSessionRecord(snap.data(),req.firebaseUser.uid))return res.status(403).json({success:false,message:"This device session is revoked."});return next();}catch(error){console.error(error);return res.status(500).json({success:false,message:"Could not verify the device session."});}}

async function activeEmployee(uid) {
  const principal = await resolvePrincipal(uid);
  if (principal.data?.mustChangePassword === true || !["ADMIN", "HR", "FINANCE", "MARKETING", "TECH", "OPERATIONS", "STAFF"].includes(principal.role) || !principal.data) return null;
  const employeeId = principal.data.employeeId || principal.data.staffId || principal.data.adminId;
  if (!employeeId) return null;
  return { id: principal.recordId, ...principal.data, employeeId, sourceType: principal.source };
}

async function trustedPortalRole(uid) {
  const principal = await resolvePrincipal(uid);
  return principal.role.toLowerCase();
}

function requireRecentAuth(req, res) {
  const authTime = Number(req.firebaseUser.auth_time || 0);
  if (!authTime || Date.now() / 1000 - authTime > 600) { res.status(403).json({ success:false, message:"Please sign in again before changing recovery codes." }); return false; }
  return true;
}

async function findPortalAccount(portalId) {
  const id = String(portalId || "").trim().toUpperCase();
  const collectionName = id.startsWith("ADM-") ? "admins" : id.startsWith("STF-") ? "staff" : null;
  const idField = collectionName === "admins" ? "adminId" : "staffId";
  if (!collectionName) return null;
  const result = await firestore.collection(collectionName).where(idField, "==", id).limit(1).get();
  if (result.empty) return null;
  const doc = result.docs[0]; const data = doc.data();
  if (data.active === false || data.isActive === false || String(data.status || "active").toLowerCase() !== "active") return null;
  return { collectionName, doc, data, role:collectionName === "admins" ? "admin" : "staff" };
}

router.post("/challenges", async (req, res) => {
  try {
    if (!await rateLimit(`create:${clientIp(req)}`, 8, 60_000)) return res.status(429).json({ success:false, message:"Too many login requests. Wait a minute and try again." });
    const challengeId = randomUUID(); const desktopSecret = randomBytes(32).toString("base64url"); const expiresAt = Date.now() + CHALLENGE_MS;
    await firestore.collection("loginChallenges").doc(challengeId).create({ challengeId, status:"pending", desktopSessionHash:hash(desktopSecret), createdAt:Timestamp.now(), expiresAt:Timestamp.fromMillis(expiresAt), expiresAtMs:expiresAt, requestContext:context(req), pollCount:0 });
    res.cookie(SESSION_COOKIE, `${challengeId}.${desktopSecret}`, { httpOnly:true, secure:process.env.NODE_ENV === "production", sameSite:"strict", maxAge:CHALLENGE_MS, path:"/api/employee-login" });
    return res.status(201).json({ success:true, challengeId, qrUrl:`/employee/approve/${challengeId}`, expiresAt });
  } catch (error) { console.error("Create employee challenge failed:", error); return res.status(500).json({ success:false, message:"Could not start QR sign-in." }); }
});

router.get("/challenges/:challengeId/context", async (req,res)=>{try{if(!await rateLimit(`context:${req.params.challengeId}:${clientIp(req)}`,30,60_000))return res.status(429).json({success:false,message:"Too many requests."});const snap=await firestore.collection("loginChallenges").doc(req.params.challengeId).get();if(!snap.exists)return res.status(404).json({success:false,message:"Login request was not found."});const data=snap.data();if(Date.now()>Number(data.expiresAtMs||0)||!["pending","approved","rejected"].includes(data.status))return res.status(410).json({success:false,message:"This login request has expired."});return res.json({success:true,status:data.status,requestContext:data.requestContext,expiresAt:data.expiresAtMs});}catch(error){console.error(error);return res.status(500).json({success:false,message:"Could not read login request details."});}});

router.get("/challenges/:challengeId", async (req, res) => {
  try {
    const cookie = cookieValue(req, SESSION_COOKIE); const [cookieId, secret] = cookie.split(".");
    if (!secret || cookieId !== req.params.challengeId) return res.status(403).json({ success:false, message:"This browser session does not own the login request." });
    if (!await rateLimit(`poll:${req.params.challengeId}`, 130, 120_000)) return res.status(429).json({ success:false, message:"Polling limit reached. Restart QR sign-in." });
    const ref = firestore.collection("loginChallenges").doc(req.params.challengeId);
    const result = await firestore.runTransaction(async (tx) => {
      const snap = await tx.get(ref); if (!snap.exists) return { status:"expired" }; const data = snap.data();
      if (data.desktopSessionHash !== hash(secret)) return { status:"expired" };
      if (Date.now() > Number(data.expiresAtMs || 0) && data.status !== "consumed") { tx.update(ref,{status:"expired",updatedAt:Timestamp.now()}); return {status:"expired"}; }
      if (data.status === "approved") { tx.update(ref,{status:"consumed",consumedAt:Timestamp.now()}); return {status:"approved",uid:data.approvedByUid,employeeId:data.employeeId}; }
      if (data.status === "consumed") return {status:"consumed"};
      const polls=Number(data.pollCount||0)+1; tx.update(ref,{pollCount:polls,lastPolledAt:Timestamp.now()}); if(polls>120) return {status:"rate_limited"};
      return {status:data.status,requestContext:data.requestContext,expiresAtMs:data.expiresAtMs};
    });
    if (result.status === "approved") {
      const employee=await activeEmployee(result.uid); if(!employee || employee.employeeId!==result.employeeId) return res.status(403).json({success:false,message:"Employee is no longer active."});
      const sessionId=randomUUID(); const now=Timestamp.now();
      await firestore.collection("employeeSessions").doc(sessionId).create({sessionId,uid:result.uid,employeeId:employee.employeeId,deviceLabel:"Desktop browser",userAgent:context(req),createdAt:now,lastSeenAt:now,status:"active",source:"desktop_qr"});
      const customToken=await auth.createCustomToken(result.uid,{employeeSessionId:sessionId,aeisRole:await trustedPortalRole(result.uid),aeisEntityId:employee.employeeId,aeisLinked:true,employeeLogin:true});
      await firestore.collection("employeeLoginLogs").add({employeeId:employee.employeeId,uid:result.uid,action:"desktop_qr_sign_in",sessionId,createdAt:now});
      res.clearCookie(SESSION_COOKIE,{path:"/api/employee-login"});
      return res.json({success:true,status:"approved",customToken,employee:{employeeId:employee.employeeId,fullName:employee.fullName}});
    }
    return res.json({success:true,status:result.status,requestContext:result.requestContext,expiresAt:result.expiresAtMs});
  } catch(error) { console.error("Poll employee challenge failed:",error); return res.status(500).json({success:false,message:"Could not check this login request."}); }
});

router.post("/challenges/:challengeId/decision", userFromToken, requireEmployeeSession, async (req,res)=>{
  try {
    const employee=await activeEmployee(req.firebaseUser.uid); if(!employee) return res.status(403).json({success:false,message:"An active, linked employee session is required."});
    const decision=req.body?.decision; if(!["approve","reject"].includes(decision)) return res.status(400).json({success:false,message:"Choose approve or reject."});
    const ref=firestore.collection("loginChallenges").doc(req.params.challengeId);
    const result=await firestore.runTransaction(async(tx)=>{const snap=await tx.get(ref);if(!snap.exists)return "expired";const data=snap.data();if(Date.now()>Number(data.expiresAtMs||0)){tx.update(ref,{status:"expired",updatedAt:Timestamp.now()});return "expired";}if(data.status!=="pending")return data.status;tx.update(ref,{status:decision==="approve"?"approved":"rejected",approvedByUid:decision==="approve"?req.firebaseUser.uid:null,employeeId:decision==="approve"?employee.employeeId:null,decidedAt:Timestamp.now()});return decision==="approve"?"approved":"rejected";});
    if(result!=="approved"&&result!=="rejected")return res.status(409).json({success:false,message:`This request is ${result}.`});
    await firestore.collection("employeeLoginLogs").add({employeeId:employee.employeeId,uid:req.firebaseUser.uid,action:decision==="approve"?"desktop_qr_approved":"desktop_qr_rejected",challengeId:req.params.challengeId,userAgent:context(req),createdAt:Timestamp.now()});
    return res.json({success:true,status:result});
  }catch(error){console.error("Decide employee challenge failed:",error);return res.status(500).json({success:false,message:"Could not update the login request."});}
});

router.post("/recovery-codes",userFromToken,requireEmployeeSession,async(req,res)=>{
  try{if(!requireRecentAuth(req,res))return;if(!await rateLimit(`recovery-generation:${req.firebaseUser.uid}`,4,60*60_000))return res.status(429).json({success:false,message:"Recovery codes can only be regenerated a few times per hour."});const employee=await activeEmployee(req.firebaseUser.uid);if(!employee)return res.status(403).json({success:false,message:"An active employee profile is required."});const account=await auth.getUser(req.firebaseUser.uid);if(!account.multiFactor?.enrolledFactors?.some(f=>f.factorId==="totp"))return res.status(409).json({success:false,message:"Enroll TOTP before creating recovery codes."});const codes=Array.from({length:10},()=>randomBytes(10).toString("hex").toUpperCase());const stored=codes.map((code)=>{const salt=randomBytes(16).toString("hex");return {salt,hash:scryptSync(code,salt,32).toString("hex"),usedAt:null};});await firestore.collection("employeeRecoveryCodes").doc(req.firebaseUser.uid).set({uid:req.firebaseUser.uid,employeeId:employee.employeeId,codes:stored,generatedAt:Timestamp.now(),updatedAt:Timestamp.now()});return res.json({success:true,codes});}catch(error){console.error("Generate employee recovery codes failed:",error);return res.status(500).json({success:false,message:"Could not create recovery codes."});}
});

router.post("/recovery-login",async(req,res)=>{
  try {
    const portalId = String(req.body?.portalId || "").trim().toUpperCase();
    const password = String(req.body?.password || "");
    const supplied = String(req.body?.recoveryCode || "").replace(/[^a-f0-9]/gi, "").toUpperCase();
    if (!portalId || !password || supplied.length !== 20) return res.status(400).json({ success: false, message: "Enter your Login ID, password, and a 20-character recovery code." });
    const account = await findPortalAccount(portalId);
    if (!account || !account.data.passwordHash || !await bcrypt.compare(password, account.data.passwordHash)) return res.status(401).json({ success: false, message: "Login ID or password is incorrect." });
    const uid = account.data.firebaseUid;
    if (!uid) return res.status(401).json({ success: false, message: "This account is not linked to Firebase Authentication." });
    if (!await rateLimit(`recovery:${uid}:${clientIp(req)}`, 5, 15 * 60_000)) return res.status(429).json({ success: false, message: "Too many recovery attempts. Try again later." });
    const employee = await activeEmployee(uid);
    if (!employee) return res.status(403).json({ success: false, message: "No active employee identity is linked to this account." });
    const firebaseUser = await auth.getUser(uid);
    if (!firebaseUser.multiFactor?.enrolledFactors?.some(factor => factor.factorId === "totp")) return res.status(409).json({ success: false, message: "Authenticator MFA is not enrolled." });
    const codeRef = firestore.collection("employeeRecoveryCodes").doc(uid);
    const consumed = await firestore.runTransaction(async transaction => {
      const snapshot = await transaction.get(codeRef);
      if (!snapshot.exists) return false;
      const updatedCodes = consumeRecoveryCode(snapshot.data().codes, supplied, Timestamp.now());
      if (!updatedCodes) return false;
      transaction.update(codeRef, { codes: updatedCodes, updatedAt: Timestamp.now() });
      return true;
    });
    if (!consumed) return res.status(401).json({ success: false, message: "Recovery code is invalid or already used." });
    const sessionId = randomUUID();
    const now = Timestamp.now();
    await firestore.collection("employeeSessions").doc(sessionId).create({ sessionId, uid, employeeId: employee.employeeId, deviceLabel: "Recovery sign-in", userAgent: context(req), createdAt: now, lastSeenAt: now, status: "active", source: "recovery_code" });
    const customToken = await auth.createCustomToken(uid, { employeeSessionId: sessionId, aeisRole: await trustedPortalRole(uid), aeisEntityId: employee.employeeId, aeisLinked: true, employeeLogin: true });
    await firestore.collection("employeeLoginLogs").add({ employeeId: employee.employeeId, uid, action: "recovery_code_used", sessionId, createdAt: now });
    return res.json({ success: true, customToken, employee: { employeeId: employee.employeeId, fullName: employee.fullName } });
  } catch (error) {
    console.error("Employee recovery login failed:", error);
    return res.status(500).json({ success: false, message: "Recovery sign-in failed." });
  }
});

// This method intentionally issues a short-lived login code only to an already-authenticated,
// active employee device session. It is distinct from Firebase's first-factor + TOTP resolver.
router.post("/authenticator-code/login", async (req, res) => {
  const code = typeof req.body?.code === "string" ? req.body.code : "";
  let codeHash = "invalid";
  try {
    const secret = authenticatorCodeHmacKey;
    if (secret && isAuthenticatorLoginCode(code)) codeHash = authenticatorCodeHash(code, secret);
    const ip = clientIp(req);
    const [ipAllowed, codeAllowed] = await Promise.all([
      rateLimit(`auth-code-login-ip:${ip}`, 8, 10 * 60_000),
      rateLimit(`auth-code-login-attempt:${codeHash}`, 4, 5 * 60_000),
    ]);
    if (!ipAllowed || !codeAllowed || codeHash === "invalid" || !secret) {
      if (!secret) reportMissingAuthenticatorCodeKey();
      return res.status(401).json({ success: false, message: "The Authenticator Code is invalid or expired." });
    }

    const credentialRef = firestore.collection("employeeAuthenticatorLoginCodes").doc(codeHash);
    const pointerCollection = firestore.collection("employeeAuthenticatorLoginCodePointers");
    const sessionId = randomUUID();
    const sessionRef = firestore.collection("employeeSessions").doc(sessionId);
    const logRef = firestore.collection("employeeLoginLogs").doc();
    const result = await firestore.runTransaction(async (tx) => {
      const credentialSnap = await tx.get(credentialRef);
      if (!credentialSnap.exists) return { ok: false, reason: "invalid" };
      const credential = credentialSnap.data();
      const pointerRef = pointerCollection.doc(String(credential.uid || "invalid"));
      const profileRef = credential.profileCollection && credential.profileId
        ? firestore.collection(credential.profileCollection).doc(String(credential.profileId))
        : null;
      const sourceSessionRef = credential.sourceSessionId ? firestore.collection("employeeSessions").doc(String(credential.sourceSessionId)) : null;
      const [pointerSnap, profileSnap, sourceSessionSnap] = await Promise.all([
        tx.get(pointerRef),
        profileRef ? tx.get(profileRef) : Promise.resolve(null),
        sourceSessionRef ? tx.get(sourceSessionRef) : Promise.resolve(null),
      ]);
      const nowMs = Date.now();
      const now = Timestamp.fromMillis(nowMs);
      if (!isAuthenticatorCodeUnexpired(credential, nowMs)) {
        if (credential.status === "active" && Number(credential.expiresAtMs || 0) <= nowMs) {
          tx.update(credentialRef, { status: "expired", expiredAt: now });
          tx.create(logRef, { uid: credential.uid || null, employeeId: credential.employeeId || null, action: "authenticator_code_expired", createdAt: now });
        }
        return { ok: false, reason: "expired" };
      }
      if (!pointerSnap?.exists || pointerSnap.data().codeHash !== codeHash || !profileSnap?.exists) return { ok: false, reason: "invalid" };
      const profile = profileSnap.data();
      if (!sourceSessionSnap?.exists || !isActiveSessionRecord(sourceSessionSnap.data(), credential.uid) || !isMobileAuthenticatorSession(sourceSessionSnap.data())) {
        tx.update(credentialRef, { status: "revoked", revokedAt: now, revokeReason: "source_session_revoked" });
        tx.create(logRef, { uid: credential.uid, employeeId: credential.employeeId, action: "authenticator_code_failed", reason: "source_session_revoked", createdAt: now });
        return { ok: false, reason: "source_session_revoked" };
      }
      if (!isLinkedActiveAuthenticatorProfile(profile, credential.uid)) {
        tx.update(credentialRef, { status: "revoked", revokedAt: now, revokeReason: "employee_inactive_or_unready" });
        tx.create(logRef, { uid: credential.uid, employeeId: credential.employeeId, action: "authenticator_code_failed", reason: "employee_inactive_or_unready", createdAt: now });
        return { ok: false, reason: "inactive" };
      }
      const role = resolveAuthenticatorProfileRole(profile, credential.profileCollection);
      if (!isAuthenticatorRole(role) || !isAuthenticatorCredentialBoundToProfile(credential, profile, credential.profileCollection)) return { ok: false, reason: "invalid" };
      const entityId = String(profile.employeeId || profile.staffId || profile.adminId || profile.customerId || "");
      if (!entityId) return { ok: false, reason: "invalid" };
      tx.update(credentialRef, { status: "consumed", consumedAt: now });
      tx.update(pointerRef, { codeHash: null, updatedAt: now });
      tx.create(sessionRef, { sessionId, uid: credential.uid, employeeId: role === "CUSTOMER" ? null : entityId, customerId: role === "CUSTOMER" ? entityId : null, entityId, role: role.toLowerCase(), deviceLabel: "Authenticator Code sign-in", userAgent: context(req), createdAt: now, lastSeenAt: now, status: "active", source: "authenticated_phone_code", mfaVerified: credential.mfaVerified === true });
      tx.create(logRef, { uid: credential.uid, employeeId: role === "CUSTOMER" ? null : entityId, customerId: role === "CUSTOMER" ? entityId : null, action: "authenticator_code_consumed", loginMethod: "authenticated_phone_code", sessionId, createdAt: now });
      return { ok: true, uid: credential.uid, role, entityId, mfaVerified: credential.mfaVerified === true };
    });
    if (!result.ok) {
      await firestore.collection("employeeLoginLogs").add({ action: "authenticator_code_failed", reason: "invalid_expired_or_unavailable", createdAt: Timestamp.now() });
      return res.status(401).json({ success: false, message: "The Authenticator Code is invalid or expired." });
    }

    // A code login is an explicitly approved alternative based on an active, previously authenticated
    // employee phone session. MFA-enrolled accounts can mint codes only from a session that recorded
    // Firebase's successful TOTP first-factor challenge (see sessions/register below).
    const firebaseUser = await auth.getUser(result.uid);
    const hasTotp = firebaseUser.multiFactor?.enrolledFactors?.some((factor) => factor.factorId === "totp") === true;
    if (firebaseUser.disabled || (hasTotp && result.mfaVerified !== true)) {
      await firestore.collection("employeeSessions").doc(sessionId).update({ status: "revoked", revokedAt: Timestamp.now(), revokeReason: "account_disabled" });
      return res.status(401).json({ success: false, message: "The Authenticator Code is invalid or expired." });
    }
    const customToken = await auth.createCustomToken(result.uid, { employeeSessionId: sessionId, aeisRole: result.role.toLowerCase(), aeisEntityId: result.entityId, aeisLinked: true, employeeLogin: result.role !== "CUSTOMER", loginMethod: "authenticated_phone_code" });
    await firestore.collection("employeeLoginLogs").add({ uid: result.uid, employeeId: result.role === "CUSTOMER" ? null : result.entityId, customerId: result.role === "CUSTOMER" ? result.entityId : null, action: "authenticator_code_login", loginMethod: "authenticated_phone_code", sessionId, createdAt: Timestamp.now() });
    return res.json({ success: true, customToken, role: result.role.toLowerCase() });
  } catch (error) {
    console.error("Authenticator Code login failed:", error);
    return res.status(401).json({ success: false, message: "The Authenticator Code is invalid or expired." });
  }
});

router.use(userFromToken);
router.post("/sessions/register",async(req,res)=>{try{const uid=req.firebaseUser.uid;const tokenSession=typeof req.firebaseUser.employeeSessionId==="string"?req.firebaseUser.employeeSessionId:null;const id=tokenSession||String(req.body?.sessionId||randomUUID());if(!/^[a-f0-9-]{32,40}$/i.test(id))return res.status(400).json({success:false,message:"Invalid device session."});const role=await trustedPortalRole(uid);const ref=firestore.collection("employeeSessions").doc(id);const snap=await ref.get();if(snap.exists&&(snap.data().uid!==uid||snap.data().status!=="active"))return res.status(403).json({success:false,message:"This device session was revoked. Sign in again to create a new session."});if(tokenSession&&!snap.exists)return res.status(403).json({success:false,message:"This device session is no longer valid. Sign in again."});const employee=await activeEmployee(uid);const principal=await resolvePrincipal(uid);const entityId=principal.data?.employeeId||principal.data?.staffId||principal.data?.adminId||principal.data?.customerId||"";const now=Timestamp.now();const record={sessionId:id,uid,employeeId:employee?.employeeId||null,role,deviceLabel:String(req.body?.deviceLabel||"Employee device").slice(0,80),userAgent:context(req),createdAt:snap.exists?snap.data().createdAt:now,lastSeenAt:now,status:"active",source:snap.exists?(snap.data().source||"firebase_signin"):"firebase_signin",mfaVerified:(snap.exists&&snap.data().mfaVerified===true)||req.firebaseUser.firebase?.sign_in_second_factor==="totp"};await ref.set(record,{merge:true});if(!snap.exists&&employee)await firestore.collection("employeeLoginLogs").add({employeeId:employee.employeeId,uid,action:req.firebaseUser.firebase?.sign_in_second_factor==="totp"?"totp_sign_in":"firebase_sign_in",sessionId:id,userAgent:context(req),createdAt:now});const previousRole=String(req.firebaseUser.aeisRole||"");const needsBoundToken=!tokenSession||previousRole!==role;const customToken=needsBoundToken?await auth.createCustomToken(uid,{employeeSessionId:id,aeisRole:role,aeisEntityId:entityId,aeisLinked:principal.role!=="PENDING",employeeLogin:principal.role!=="PENDING"&&principal.role!=="CUSTOMER"}):null;return res.json({success:true,sessionId:id,customToken,role});}catch(error){console.error(error);return res.status(500).json({success:false,message:"Could not register this device."});}});
router.use(requireEmployeeSession);
router.post("/authenticator-code", async (req, res) => {
  try {
    const secret = authenticatorCodeHmacKey;
    if (!secret || secret.byteLength < 32) {
      reportMissingAuthenticatorCodeKey();
      return res.status(503).json({ success: false, message: "Authenticator Code generation is unavailable because server Firebase Admin configuration is incomplete." });
    }
    const uid = req.firebaseUser.uid;
    const principal = await resolvePrincipal(uid);
    if (!isEligibleAuthenticatorPrincipal(principal, uid)) return res.status(403).json({ success: false, message: "An active account is required." });
    if (!await rateLimit(`auth-code-issue-ip:${clientIp(req)}`, 20, 60_000) || !await rateLimit(`auth-code-issue-user:${uid}`, 6, 60_000)) return res.status(429).json({ success: false, message: "Please wait before generating another code." });

    const sessionId = String(req.firebaseUser.employeeSessionId || req.header("X-AEIS-Session") || "");
    const sessionRef = firestore.collection("employeeSessions").doc(sessionId);
    const sessionSnap = await sessionRef.get();
    if (!sessionSnap.exists || !isActiveSessionRecord(sessionSnap.data(), uid)) return res.status(403).json({ success: false, message: "An active employee device session is required." });
    if (!isMobileAuthenticatorSession(sessionSnap.data())) return res.status(403).json({ success: false, message: "Open Authenticator on your signed-in phone to generate a code." });
    const account = await auth.getUser(uid);
    if (account.disabled) return res.status(403).json({ success: false, message: "An active employee account is required." });
    const hasTotp = account.multiFactor?.enrolledFactors?.some((factor) => factor.factorId === "totp") === true;
    if (hasTotp && sessionSnap.data().mfaVerified !== true) return res.status(403).json({ success: false, code: "MFA_SESSION_REQUIRED", message: "Sign in on this device with your Firebase authenticator before generating a code." });

    const role = principal.role;
    const collectionName = principal.source;
    const entityId = String(principal.data.employeeId || principal.data.staffId || principal.data.adminId || principal.data.customerId || "");
    if (!entityId) return res.status(403).json({ success: false, message: "An active account is required." });
    const pointerRef = firestore.collection("employeeAuthenticatorLoginCodePointers").doc(uid);
    const codes = firestore.collection("employeeAuthenticatorLoginCodes");
    const logs = firestore.collection("employeeLoginLogs");
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const code = generateAuthenticatorLoginCode();
      const codeHash = authenticatorCodeHash(code, secret);
      const codeRef = codes.doc(codeHash);
      const logRef = logs.doc();
      const createdAtMs = Date.now();
      const expiresAtMs = createdAtMs + AUTHENTICATOR_CODE_TTL_MS;
      const created = await firestore.runTransaction(async (tx) => {
        const pointerSnap = await tx.get(pointerRef);
        const candidateSnap = await tx.get(codeRef);
        const previousHash = pointerSnap.exists ? pointerSnap.data().codeHash : null;
        const previousRef = previousHash && previousHash !== codeHash ? codes.doc(String(previousHash)) : null;
        const previousSnap = previousRef ? await tx.get(previousRef) : null;
        const transactionNowMs = Date.now();
        const transactionNow = Timestamp.fromMillis(transactionNowMs);
        if (transactionNowMs >= expiresAtMs) return false;
        if (candidateSnap.exists && isAuthenticatorCodeUnexpired(candidateSnap.data(), transactionNowMs)) return false;
        if (previousSnap?.exists && previousSnap.data().uid === uid && previousSnap.data().status === "active") {
          const previous = previousSnap.data();
          const expired = Number(previous.expiresAtMs || 0) <= transactionNowMs;
          tx.update(previousRef, { status: expired ? "expired" : "revoked", ...(expired ? { expiredAt: transactionNow } : { revokedAt: transactionNow, revokeReason: "reissued" }) });
          tx.create(logs.doc(), { uid, employeeId: previous.employeeId || null, customerId: previous.customerId || null, action: expired ? "authenticator_code_expired" : "authenticator_code_regenerated", createdAt: transactionNow });
        }
        tx.set(codeRef, { codeHash, uid, employeeId: role === "CUSTOMER" ? null : entityId, customerId: role === "CUSTOMER" ? entityId : null, entityId, role, sourceSessionId: sessionId, mfaVerified: sessionSnap.data().mfaVerified === true, profileCollection: collectionName, profileId: principal.recordId, status: "active", createdAt: transactionNow, expiresAt: Timestamp.fromMillis(expiresAtMs), expiresAtMs });
        tx.set(pointerRef, { uid, codeHash, updatedAt: transactionNow });
        tx.create(logRef, { uid, employeeId: role === "CUSTOMER" ? null : entityId, customerId: role === "CUSTOMER" ? entityId : null, action: "authenticator_code_generated", loginMethod: "authenticated_phone_code", expiresAt: Timestamp.fromMillis(expiresAtMs), createdAt: transactionNow });
        return true;
      });
      if (created) return res.json({ success: true, code, expiresAt: expiresAtMs, expiresInMs: AUTHENTICATOR_CODE_TTL_MS });
    }
    return res.status(503).json({ success: false, message: "Could not generate a unique code. Try again." });
  } catch (error) {
    console.error("Generate Authenticator Code failed:", error);
    return res.status(500).json({ success: false, message: "Could not generate an Authenticator Code." });
  }
});
router.get("/history",requireEmployeeSession,async(req,res)=>{try{const employee=await activeEmployee(req.firebaseUser.uid);if(!employee)return res.status(403).json({success:false,message:"Active employee profile required."});const snapshot=await firestore.collection("employeeLoginLogs").where("employeeId","==",employee.employeeId).orderBy("createdAt","desc").limit(100).get();return res.json({success:true,logs:snapshot.docs.map(doc=>({id:doc.id,...doc.data(),createdAt:doc.data().createdAt?.toDate?.().toISOString?.()||doc.data().createdAt||null}))});}catch(error){console.error(error);return res.status(500).json({success:false,message:"Could not load login history."});}});
router.get("/sessions",async(req,res)=>{try{const snapshot=await firestore.collection("employeeSessions").where("uid","==",req.firebaseUser.uid).get();return res.json({success:true,sessions:snapshot.docs.map(d=>({id:d.id,...d.data(),createdAt:d.data().createdAt?.toDate?.().toISOString()||null,lastSeenAt:d.data().lastSeenAt?.toDate?.().toISOString()||null})).sort((a,b)=>String(b.lastSeenAt).localeCompare(String(a.lastSeenAt)))});}catch(error){console.error(error);return res.status(500).json({success:false,message:"Could not load device sessions."});}});
router.post("/sessions/revoke-others",async(req,res)=>{try{const currentId=req.firebaseUser.employeeSessionId||req.header("X-AEIS-Session");if(!currentId)return res.status(403).json({success:false,message:"Current device session is missing."});const snapshot=await firestore.collection("employeeSessions").where("uid","==",req.firebaseUser.uid).get();const targets=snapshot.docs.filter(doc=>doc.id!==currentId&&doc.data().status==="active");for(let offset=0;offset<targets.length;offset+=400){const batch=firestore.batch();for(const doc of targets.slice(offset,offset+400))batch.update(doc.ref,{status:"revoked",revokedAt:Timestamp.now()});await batch.commit();}return res.json({success:true,revokedCount:targets.length});}catch(error){console.error(error);return res.status(500).json({success:false,message:"Could not revoke other device sessions."});}});
router.post("/sessions/:sessionId/revoke",async(req,res)=>{try{const ref=firestore.collection("employeeSessions").doc(req.params.sessionId);const snap=await ref.get();if(!snap.exists||snap.data().uid!==req.firebaseUser.uid)return res.status(404).json({success:false,message:"Device session not found."});await ref.update({status:"revoked",revokedAt:Timestamp.now()});return res.json({success:true});}catch(error){console.error(error);return res.status(500).json({success:false,message:"Could not revoke this device session."});}});
router.get("/sessions/:sessionId/check",async(req,res)=>{try{const ref=firestore.collection("employeeSessions").doc(req.params.sessionId);const snap=await ref.get();if(!snap.exists||snap.data().uid!==req.firebaseUser.uid||snap.data().status!=="active")return res.status(403).json({success:false,revoked:true});await ref.update({lastSeenAt:Timestamp.now()});return res.json({success:true,active:true});}catch(error){return res.status(500).json({success:false,message:"Session check failed."});}});

export default router;
