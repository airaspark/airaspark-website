import {
  signInWithPopup,
  signInWithEmailAndPassword,
  signInWithCustomToken,
  createUserWithEmailAndPassword,
  signOut as firebaseSignOut,
  sendPasswordResetEmail,
  updatePassword,
  reauthenticateWithCredential,
  EmailAuthProvider,
  signInWithPhoneNumber,
  setPersistence,
  browserLocalPersistence,
  browserSessionPersistence,
  type User,
  type ConfirmationResult,
} from "firebase/auth";

import {
  auth,
  googleProvider,
  getRecaptchaVerifier,
  clearRecaptchaVerifier,
  appCheck,
} from "@/firebase";
import { getToken } from "firebase/app-check";

import {
  upsertUserFromAuth,
} from "@/services/user.service";

// Portal login now handled server-side via /api/auth/login

import { setRememberMePreference } from "@/utils/session";

import type { UserProfile } from "@/types";

export async function setAuthPersistence(rememberMe: boolean): Promise<void> {
  setRememberMePreference(rememberMe);
  await setPersistence(
    auth,
    rememberMe ? browserLocalPersistence : browserSessionPersistence
  );
}

export async function signInWithGoogle(
  rememberMe = true
): Promise<UserProfile> {
  // Start each attempt without a previously authenticated portal account.
  if (auth.currentUser) await signOut();
  sessionStorage.removeItem("airaspark_employee_session");
  sessionStorage.removeItem("airaspark_employee_session_uid");
  sessionStorage.removeItem("staffDocId");
  sessionStorage.removeItem("staffId");
  await setAuthPersistence(rememberMe);
  const result = await signInWithPopup(auth, googleProvider);
  try {
    const response = await fetch("/api/auth/profile", {
      method: "POST",
      headers: { Authorization: `Bearer ${await result.user.getIdToken()}` },
    });
    const body = await response.json();
    const profile = body?.profile as (UserProfile & { accountActive?: boolean }) | undefined;
    if (!response.ok || !body?.success || !profile?.isLinked || profile.role === "pending" || profile.accountActive === false) {
      throw new Error("This Google account is not linked to an active AiraSpark portal account.");
    }
    await result.user.getIdToken(true);
    return profile;
  } catch (error) {
    await firebaseSignOut(auth);
    throw error;
  }
}

export async function signInWithEmail(
  email: string,
  password: string,
  rememberMe = true
): Promise<UserProfile> {
  await setAuthPersistence(rememberMe);
  const result = await signInWithEmailAndPassword(auth, email.trim(), password);
  return upsertUserFromAuth(result.user.uid, {
    email: result.user.email,
    phone: result.user.phoneNumber,
    displayName: result.user.displayName,
    photoURL: result.user.photoURL,
  });
}

export async function signUpWithEmail(
  email: string,
  password: string
): Promise<UserProfile> {
  await setAuthPersistence(true);
  const result = await createUserWithEmailAndPassword(auth, email, password);
  return upsertUserFromAuth(result.user.uid, {
    email: result.user.email,
    phone: result.user.phoneNumber,
    displayName: result.user.displayName,
    photoURL: result.user.photoURL,
  });
}

export async function sendPhoneOtp(
  phoneNumber: string,
  recaptchaContainerId: string
): Promise<ConfirmationResult> {

  const verifier = getRecaptchaVerifier(recaptchaContainerId);

  let formattedPhone = phoneNumber.trim();

  // Remove spaces and dashes
  formattedPhone = formattedPhone.replace(/[\s-]/g, "");

  // Convert Indian number to E.164
  if (!formattedPhone.startsWith("+")) {
    if (formattedPhone.startsWith("91") && formattedPhone.length === 12) {
      formattedPhone = `+${formattedPhone}`;
    } else {
      formattedPhone = `+91${formattedPhone}`;
    }
  }

  return signInWithPhoneNumber(
    auth,
    formattedPhone,
    verifier
  );
}

export async function verifyPhoneOtp(
  confirmationResult: ConfirmationResult,
  otp: string,
  rememberMe = true
): Promise<UserProfile> {

  await setAuthPersistence(rememberMe);

  const result = await confirmationResult.confirm(otp);

  clearRecaptchaVerifier();

  const uid = result.user.uid;
  const phone = result.user.phoneNumber;

  if (!phone) {
    throw new Error("Phone number not found.");
  }

  return upsertUserFromAuth(uid, {
    email: result.user.email,
    phone,
    displayName: result.user.displayName,
    photoURL: result.user.photoURL,
  });
}

export async function signInWithPortalId(
  loginId: string,
  password: string,
  rememberMe = true
): Promise<UserProfile> {
  const login = loginId.trim().toUpperCase();

  const resp = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(appCheck ? { "X-Firebase-AppCheck": (await getToken(appCheck)).token } : {}) },
    body: JSON.stringify({ portalId: login, password }),
  });

  const body = await resp.json();

  if (!resp.ok) {
    const msg = body?.message ?? 'Login failed';
    throw new Error(msg);
  }

  // Handle first-login flow for staff
  if (body?.code === 'FIRST_LOGIN') {
    // preserve previous behavior (frontend expects FIRST_LOGIN thrown and sessionStorage keys set)
    sessionStorage.setItem('staffDocId', body.entityId);
    sessionStorage.setItem('staffId', body.staffId);
    throw new Error('FIRST_LOGIN');
  }

  if (!body.success || !body.customToken) {
    if (!(body.success && typeof body.email === "string" && body.requiresMfa === true)) throw new Error(body.message || 'Login failed');
  }

  await setAuthPersistence(rememberMe);

  const result = body.customToken
    ? await signInWithCustomToken(auth, body.customToken)
    : await signInWithEmailAndPassword(auth, body.email, password);

  // Now create/update local user profile
  return upsertUserFromAuth(result.user.uid, {
    email: result.user.email,
    phone: result.user.phoneNumber,
    displayName: result.user.displayName,
    photoURL: result.user.photoURL,
  });
}

export async function linkPortalAccount(
  uid: string,
  portalId: string,
  password: string
): Promise<UserProfile> {
  const currentUser = auth.currentUser;
  if (!currentUser || currentUser.uid !== uid) throw new Error("Sign in before linking a portal account.");
  const response = await fetch("/api/auth/link", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${await currentUser.getIdToken()}` },
    body: JSON.stringify({ portalId, password }),
  });
  const result = await response.json();
  if (!response.ok || !result.success || !result.profile) throw new Error(result.message || "Could not link this portal account.");
  await currentUser.getIdToken(true);
  return result.profile as UserProfile;
}

export async function sendForgotPasswordEmail(email: string): Promise<void> {
  await sendPasswordResetEmail(auth, email);
}

export async function changeUserPassword(
  currentPassword: string,
  newPassword: string
): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.email) {
    throw new Error("No authenticated user found.");
  }

  const credential = EmailAuthProvider.credential(user.email, currentPassword);
  await reauthenticateWithCredential(user, credential);
  await updatePassword(user, newPassword);
  await recordPasswordChangeMetadata();
}

async function recordPasswordChangeMetadata(): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error("Sign in again to continue.");
  const response = await fetch("/api/auth/password/changed", { method: "POST", headers: { Authorization: `Bearer ${await user.getIdToken()}` } });
  const result = await response.json();
  if (!response.ok || !result.success) throw new Error(result.message || "Password changed, but account metadata could not be updated.");
}

export async function completeRequiredPasswordChange(newPassword: string): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error("Sign in again to continue.");
  const response = await fetch("/api/auth/password/complete", { method: "POST", headers: { Authorization: `Bearer ${await user.getIdToken()}`, "Content-Type": "application/json" }, body: JSON.stringify({ newPassword }) });
  const result = await response.json();
  if (!response.ok || !result.success) throw new Error(result.message || "Could not update the temporary password.");
}

export async function signOut(): Promise<void> {
  clearRecaptchaVerifier();
  const claimSession=auth.currentUser?await auth.currentUser.getIdTokenResult().then(result=>typeof result.claims.employeeSessionId==="string"?result.claims.employeeSessionId:null).catch(()=>null):null;
  const sessionId=claimSession||sessionStorage.getItem("airaspark_employee_session");
  if(auth.currentUser&&sessionId){
    try{await fetch(`/api/employee-login/sessions/${encodeURIComponent(sessionId)}/revoke`,{method:"POST",headers:{Authorization:`Bearer ${await auth.currentUser.getIdToken()}`}});}catch{/* local sign-out still proceeds if the server is unavailable */}
  }
  sessionStorage.removeItem("airaspark_employee_session");
  sessionStorage.removeItem("airaspark_employee_session_uid");
  sessionStorage.removeItem("staffDocId");
  sessionStorage.removeItem("staffId");
  await firebaseSignOut(auth);
}

export function getCurrentFirebaseUser(): User | null {
  return auth.currentUser;
}

export { auth };
