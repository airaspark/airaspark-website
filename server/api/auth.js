import express from 'express';
import bcrypt from 'bcryptjs';
import { createHash } from 'node:crypto';
import { Timestamp } from 'firebase-admin/firestore';
import { getAppCheck } from 'firebase-admin/app-check';
import { auth, firestore } from '../firebaseAdmin.js';
import { normalizeEmployeeRole } from '../../shared/aeisPermissions.js';
import { validateStrongPassword } from '../../shared/passwordPolicy.js';
import { resolvePrincipal } from '../utils/authorization.js';

const router = express.Router();
const digest=(value)=>createHash("sha256").update(String(value)).digest("hex");
async function allowPortalAttempt(req,portalId){const id=digest(`portal:${req.ip||req.socket?.remoteAddress||"unknown"}:${String(portalId).toUpperCase()}`);const ref=firestore.collection("employeeLoginRateLimits").doc(id);const now=Date.now();return firestore.runTransaction(async tx=>{const snap=await tx.get(ref);const data=snap.data()||{};const fresh=Number(data.startedAt||0)&&now-Number(data.startedAt)<10*60_000;const startedAt=fresh?Number(data.startedAt):now;const count=fresh?Number(data.count||0)+1:1;tx.set(ref,{startedAt,count,expiresAt:Timestamp.fromMillis(startedAt+20*60_000)});return count<=10;});}


function normalizePortalId(id) {
  return (id || '').trim().toUpperCase();
}

router.post('/profile', async (req, res) => {
  try {
    const header = req.header('Authorization');
    if (!header?.startsWith('Bearer ')) return res.status(401).json({ success: false, message: 'Authentication is required.' });
    const token = await auth.verifyIdToken(header.slice(7), true);
    let principal = await resolvePrincipal(token.uid);
    if (principal.role === 'PENDING' && token.email && token.email_verified) {
      const email = token.email.trim().toLowerCase();
      const matches = [];
      for (const collectionName of ['admins', 'employees', 'staff', 'customers']) {
        const field = collectionName === 'employees' ? 'officialEmail' : 'email';
        const snapshot = await firestore.collection(collectionName).where(field, '==', email).limit(2).get();
        for (const record of snapshot.docs) {
          const data = record.data();
          const recordEmail = String(collectionName === 'employees' ? data.officialEmail : data.email || data.authEmail || '').trim().toLowerCase();
          if (recordEmail === email && (!data.firebaseUid || data.firebaseUid === token.uid)) matches.push({ ref: record.ref, data });
        }
      }
      if (matches.length === 1) {
        await matches[0].ref.update({ firebaseUid: token.uid, updatedAt: new Date() });
        principal = await resolvePrincipal(token.uid);
      }
    }
    const profileRef = firestore.collection('users').doc(token.uid);
    const existing = await profileRef.get();
    const data = principal.data || {};
    const createdAt = existing.data()?.createdAt?.toDate?.()?.toISOString?.() || existing.data()?.createdAt || new Date().toISOString();
    const profile = {
      uid: token.uid,
      email: token.email || existing.data()?.email || null,
      phone: token.phone_number || existing.data()?.phone || null,
      displayName: token.name || existing.data()?.displayName || null,
      photoURL: token.picture || existing.data()?.photoURL || null,
      profilePhoto: existing.data()?.profilePhoto || null,
      role: principal.role.toLowerCase(),
      entityId: data.employeeId || data.staffId || data.adminId || data.customerId || null,
      isLinked: principal.role !== 'PENDING',
      accountActive: principal.role !== 'PENDING' && data.active !== false && data.isActive !== false && String(data.status || 'active').toLowerCase() === 'active',
      mustChangePassword: principal.data?.mustChangePassword === true,
      credentialStatus: principal.data?.credentialStatus || null,
      createdAt,
      updatedAt: new Date().toISOString(),
      lastLoginAt: new Date().toISOString(),
    };
    await profileRef.set(profile, { merge: true });
    const userRecord = await auth.getUser(token.uid);
    const nextClaims = { ...(userRecord.customClaims || {}), role: profile.role, aeisRole: profile.role, aeisEntityId: profile.entityId ?? null, aeisLinked: profile.isLinked };
    nextClaims.employeeLogin = principal.role !== 'PENDING' && principal.role !== 'CUSTOMER';
    await auth.setCustomUserClaims(token.uid, nextClaims);
    return res.json({ success: true, profile });
  } catch (error) {
    console.error('Trusted profile sync failed:', error);
    return res.status(401).json({ success: false, message: 'Could not verify the account role.' });
  }
});

router.post('/password/complete', async (req, res) => {
  try {
    const header = req.header('Authorization');
    if (!header?.startsWith('Bearer ')) return res.status(401).json({ success: false, message: 'Sign in again to continue.' });
    const token = await auth.verifyIdToken(header.slice(7), true);
    if (!token.auth_time || Date.now() / 1000 - Number(token.auth_time) > 10 * 60) return res.status(403).json({ success: false, message: 'Sign in again before changing your temporary password.' });
    const principal = await resolvePrincipal(token.uid);
    const employeeRoles = new Set(['HR', 'FINANCE', 'MARKETING', 'TECH', 'OPERATIONS', 'STAFF']);
    if (!principal.data || !employeeRoles.has(principal.role) || principal.data.mustChangePassword !== true) return res.status(403).json({ success: false, message: 'A pending employee password change is not available for this account.' });
    const newPassword = String(req.body?.newPassword || '');
    const passwordError = validateStrongPassword(newPassword);
    if (passwordError) return res.status(400).json({ success: false, message: passwordError });

    await auth.updateUser(token.uid, { password: newPassword });
    const changedAt = new Date();
    await firestore.collection(principal.source).doc(principal.recordId).update({ mustChangePassword: false, credentialStatus: 'active', passwordChangedAt: changedAt, updatedAt: changedAt });
    await firestore.collection('users').doc(token.uid).set({ mustChangePassword: false, credentialStatus: 'active', passwordChangedAt: changedAt.toISOString(), updatedAt: changedAt.toISOString() }, { merge: true });
    await firestore.collection('auditLogs').add({ actorUid: token.uid, actorRole: principal.role.toLowerCase(), action: 'employee_temporary_password_changed', targetId: principal.data.employeeId || principal.data.staffId || principal.recordId, createdAt: Timestamp.fromDate(changedAt) });
    return res.json({ success: true });
  } catch (error) {
    console.error('Required password update failed:', error);
    return res.status(500).json({ success: false, message: 'Could not save the new password. Please retry.' });
  }
});

router.post('/password/changed', async (req, res) => {
  try {
    const header = req.header('Authorization');
    if (!header?.startsWith('Bearer ')) return res.status(401).json({ success: false, message: 'Sign in again to continue.' });
    const token = await auth.verifyIdToken(header.slice(7), true);
    const principal = await resolvePrincipal(token.uid);
    if (!principal.data || principal.data.mustChangePassword === true || !['ADMIN', 'HR', 'FINANCE', 'MARKETING', 'TECH', 'OPERATIONS', 'STAFF', 'CUSTOMER'].includes(principal.role)) return res.status(403).json({ success: false, message: 'Password change metadata cannot be updated for this account.' });
    const changedAt = new Date();
    await firestore.collection(principal.source).doc(principal.recordId).update({ passwordChangedAt: changedAt, updatedAt: changedAt });
    await firestore.collection('users').doc(token.uid).set({ passwordChangedAt: changedAt.toISOString(), updatedAt: changedAt.toISOString() }, { merge: true });
    return res.json({ success: true });
  } catch (error) {
    console.error('Password metadata update failed:', error);
    return res.status(500).json({ success: false, message: 'Password changed, but account metadata could not be updated.' });
  }
});

router.post('/link', async (req, res) => {
  try {
    const header = req.header('Authorization');
    if (!header?.startsWith('Bearer ')) return res.status(401).json({ success: false, message: 'Sign in before linking a portal account.' });
    const token = await auth.verifyIdToken(header.slice(7), true);
    const portalId = String(req.body?.portalId || '').trim().toUpperCase();
    const password = String(req.body?.password || '');
    const collectionName = portalId.startsWith('ADM-') ? 'admins' : portalId.startsWith('STF-') ? 'staff' : portalId.startsWith('ASC-') ? 'customers' : null;
    const idField = collectionName === 'admins' ? 'adminId' : collectionName === 'staff' ? 'staffId' : 'customerId';
    if (!collectionName || !password) return res.status(400).json({ success: false, message: 'Enter a valid Portal ID and password.' });
    const result = await firestore.collection(collectionName).where(idField, '==', portalId).limit(1).get();
    if (result.empty) return res.status(404).json({ success: false, message: 'Portal account not found.' });
    const record = result.docs[0];
    const data = record.data();
    if (data.active === false || data.isActive === false || String(data.status || 'active').toLowerCase() !== 'active') return res.status(403).json({ success: false, message: 'This portal account is inactive.' });
    if (data.firebaseUid && data.firebaseUid !== token.uid) return res.status(409).json({ success: false, message: 'This portal account is linked to another user.' });
    let passwordMatches = false;
    if (typeof data.passwordHash === 'string' && data.passwordHash.startsWith('$2')) passwordMatches = await bcrypt.compare(password, data.passwordHash);
    else passwordMatches = typeof data.password === 'string' && data.password === password;
    if (!passwordMatches) return res.status(401).json({ success: false, message: 'Portal ID or password is incorrect.' });
    await record.ref.update({ firebaseUid: token.uid, updatedAt: new Date() });
    const principal = await resolvePrincipal(token.uid);
    const role = principal.role.toLowerCase();
    const profileRef = firestore.collection('users').doc(token.uid);
    const oldProfile = await profileRef.get();
    const profile = { uid: token.uid, email: token.email || data.email || null, phone: token.phone_number || data.phone || null, displayName: token.name || data.name || data.referenceName || null, photoURL: token.picture || data.photo || null, profilePhoto: oldProfile.data()?.profilePhoto || null, role, entityId: data.adminId || data.staffId || data.customerId || null, isLinked: true, accountActive: true, createdAt: oldProfile.data()?.createdAt || new Date().toISOString(), updatedAt: new Date().toISOString(), lastLoginAt: new Date().toISOString() };
    await profileRef.set(profile, { merge: true });
    const authRecord = await auth.getUser(token.uid);
    await auth.setCustomUserClaims(token.uid, { ...(authRecord.customClaims || {}), role, aeisRole: role, aeisEntityId: profile.entityId ?? null, aeisLinked: true, ...(collectionName !== 'customers' ? { employeeLogin: true } : {}) });
    return res.json({ success: true, profile });
  } catch (error) {
    console.error('Portal account linking failed:', error);
    return res.status(500).json({ success: false, message: 'Could not link this portal account.' });
  }
});

router.post('/login', async (req, res) => {
  try {
    if(process.env.REQUIRE_APPCHECK==="true"){const token=req.header("X-Firebase-AppCheck");if(!token)return res.status(401).json({success:false,message:"App Check token required."});try{await getAppCheck().verifyToken(token);}catch{return res.status(401).json({success:false,message:"Invalid App Check token."});}}
    const { portalId, password } = req.body || {};
    if (!portalId || !password) {
      return res.status(400).json({ success: false, message: 'portalId and password are required' });
    }

    const loginId = normalizePortalId(portalId);
    if(!await allowPortalAttempt(req,loginId))return res.status(429).json({success:false,message:"Too many sign-in attempts. Wait ten minutes and try again."});
    let collectionName = null;
    let idField = null;

    if (loginId.startsWith('ADM-')) {
      collectionName = 'admins';
      idField = 'adminId';
    } else if (loginId.startsWith('STF-')) {
      collectionName = 'staff';
      idField = 'staffId';
    } else if (loginId.startsWith('ASC-')) {
      collectionName = 'customers';
      idField = 'customerId';
    } else {
      return res.status(401).json({ success: false, message: 'Staff ID or password is incorrect.' });
    }

    if (collectionName === 'staff') {
      const genericFailure = () => res.status(401).json({ success: false, message: 'Staff ID or password is incorrect.' });
      if (!/^STF-[A-Z0-9-]{1,32}$/.test(loginId) || typeof password !== 'string' || !password) return genericFailure();
      const [byStaffId, byEmployeeId, byLegacyEmployeeId, byLegacyStaffId] = await Promise.all([
        firestore.collection('staff').where('staffId', '==', loginId).limit(2).get(),
        firestore.collection('staff').where('employeeId', '==', loginId).limit(2).get(),
        firestore.collection('employees').where('employeeId', '==', loginId).limit(2).get(),
        firestore.collection('employees').where('staffId', '==', loginId).limit(2).get(),
      ]);
      const matches = [...byStaffId.docs, ...byEmployeeId.docs, ...byLegacyEmployeeId.docs, ...byLegacyStaffId.docs];
      const unique = [...new Map(matches.map((item) => [item.ref.path, item])).values()];
      if (unique.length !== 1) return genericFailure();
      const profileDoc = unique[0];
      const data = profileDoc.data();
      if (data.active === false || data.isActive === false || String(data.status || 'active').toLowerCase() !== 'active') return genericFailure();
      const email = String(data.email || data.authEmail || data.officialEmail || '').trim().toLowerCase();
      const apiKey = process.env.FIREBASE_WEB_API_KEY || process.env.VITE_FIREBASE_API_KEY;
      if (!email || !apiKey) return res.status(503).json({ success: false, message: 'Staff ID sign-in is temporarily unavailable.' });

      try {
        const firebaseResponse = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(apiKey)}`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password, returnSecureToken: true }),
        });
        const firebaseBody = await firebaseResponse.json();
        const firebaseError = String(firebaseBody?.error?.message || '');
        const mfaPending = !firebaseResponse.ok && (firebaseError.includes('MFA') || Boolean(firebaseBody?.mfaPendingCredential));
        if (!firebaseResponse.ok && !mfaPending) return genericFailure();
        const uid = firebaseBody.localId || (await auth.getUserByEmail(email)).uid;
        if (String(firebaseBody.email || email).trim().toLowerCase() !== email) return genericFailure();
        if (data.firebaseUid && data.firebaseUid !== uid) return genericFailure();
        const account = await auth.getUser(uid);
        if (account.disabled || (account.email || '').trim().toLowerCase() !== email) return genericFailure();
        if (data.firebaseUid !== uid) {
          const linked = await Promise.all([
            firestore.collection('staff').where('firebaseUid', '==', uid).limit(2).get(),
            firestore.collection('employees').where('firebaseUid', '==', uid).limit(2).get(),
            firestore.collection('admins').where('firebaseUid', '==', uid).limit(2).get(),
          ]);
          if (linked.some((snapshot) => snapshot.docs.some((item) => item.id !== profileDoc.id))) return genericFailure();
          await profileDoc.ref.update({ firebaseUid: uid, updatedAt: new Date() });
        }
        const needsSdkMfa = mfaPending || Boolean(account.multiFactor?.enrolledFactors?.length);
        if (needsSdkMfa) return res.json({ success: true, email, requiresMfa: true });
        const customToken = await auth.createCustomToken(uid);
        return res.json({ success: true, customToken, requiresMfa: false });
      } catch {
        return genericFailure();
      }
    }

    const q = firestore.collection(collectionName).where(idField, '==', loginId).limit(1);
    const snap = await q.get();
    if (snap.empty) {
      return res.status(404).json({ success: false, message: 'Account not found' });
    }

    const doc = snap.docs[0];
    const data = doc.data();

    // Check active flags in a forgiving way
    if (typeof data.active === 'boolean' && !data.active) {
      return res.status(403).json({ success: false, message: 'Inactive account' });
    }
    if (typeof data.isActive === 'boolean' && !data.isActive) {
      return res.status(403).json({ success: false, message: 'Inactive account' });
    }
    if (typeof data.status === 'string' && data.status.toLowerCase() !== 'active') {
      return res.status(403).json({ success: false, message: 'Inactive account' });
    }

   // Password verification (Admin, Staff, Customer)
let valid = false;

const hash = data.passwordHash;

if (!hash) {
  return res.status(500).json({
    success: false,
    message: "Password has not been configured for this account."
  });
}

valid = await bcrypt.compare(password, hash);

if (!valid) {
  return res.status(401).json({
    success: false,
    message: "Incorrect password"
  });
}

    // Staff first login handling
    if (collectionName === 'staff' && data.profileCompleted === false) {
      // Let client handle first-login flow
      return res.json({ success: false, code: 'FIRST_LOGIN', role: 'staff', entityId: doc.id, staffId: data.staffId });
    }

    // Determine email / uid for creating custom token
    const email = (data.authEmail || data.email || null);
    let targetUid = data.firebaseUid || null;

    if (!targetUid && email) {
      try {
        const userRecord = await auth.getUserByEmail(email);
        targetUid = userRecord.uid;
      } catch (err) {
        // user not found; create silently
        try {
          const created = await auth.createUser({
            email,
            emailVerified: true,
            displayName: data.name || undefined,
          });
          targetUid = created.uid;
        } catch (createErr) {
          console.error('Failed to create firebase user:', createErr);
          return res.status(500).json({ success: false, message: 'Failed to provision user' });
        }
      }
    }

    if (!targetUid) {
      // fallback: create a synthetic firebase user with unique email-like id
      try {
        const created = await auth.createUser({
          displayName: data.name || loginId,
        });
        targetUid = created.uid;
      } catch (err) {
        console.error('Failed creating fallback user', err);
        return res.status(500).json({ success: false, message: 'Failed to provision user' });
      }
    }

    // Ensure Firestore mapping of firebaseUid exists
    if (data.firebaseUid !== targetUid) {
      try {
        await firestore.collection(collectionName).doc(doc.id).update({ firebaseUid: targetUid, updatedAt: new Date() });
      } catch (e) {
        // non-fatal
        console.error('Failed to update firebaseUid mapping:', e);
      }
    }

    // A custom token does not run the Firebase TOTP resolver flow. Require enrolled MFA users
    // to use email or Google sign-in, which completes the second-factor challenge in the SDK.
    const accountRecord = await auth.getUser(targetUid);
    if (accountRecord.multiFactor?.enrolledFactors?.length) {
      return res.status(403).json({ success: false, code: "MFA_REQUIRED", message: "This account has authenticator MFA enabled. Sign in with email or Google to verify your six-digit code." });
    }

    // Create custom token
    console.log("✅ Password Verified");

console.log("Firebase UID:", targetUid);
    const accountRole = collectionName === 'admins'
      ? 'admin'
      : collectionName === 'customers'
        ? 'customer'
        : (normalizeEmployeeRole(data.role) || 'STAFF').toLowerCase();
    const employeeLogin = collectionName === 'admins' || collectionName === 'staff';
    await firestore.collection('users').doc(targetUid).set({
      uid: targetUid,
      email: email || null,
      phone: data.phone || null,
      displayName: data.name || data.referenceName || null,
      photoURL: data.photo || null,
      profilePhoto: data.photo || null,
      role: accountRole,
      entityId: data.adminId || data.staffId || data.customerId || null,
      isLinked: true,
      accountActive: true,
      updatedAt: new Date(),
      lastLoginAt: new Date(),
    }, { merge: true });
    const entityId = data.adminId || data.staffId || data.customerId || null;
    const customToken = await auth.createCustomToken(targetUid, { role: accountRole, aeisRole: accountRole, aeisEntityId: entityId || "", aeisLinked: true, ...(employeeLogin ? { employeeLogin: true } : {}) });

    return res.json({
      success: true,
      role: accountRole,
      customToken,
      entityId: doc.id,
      redirect: '/portal'
    });



console.log("Custom Token Created");

  } catch (err) {
    console.error('Auth login error', err);
    return res.status(500).json({ success: false, message: 'Server error' });
  }
});

export default router;
