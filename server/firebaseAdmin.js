import { initializeApp, cert, getApps } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { deriveAuthenticatorCodeKey } from "./utils/authenticatorLoginCode.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let app;
let firebaseAdminPrivateKey = null;

// =========================
// VERCEL PRODUCTION
// =========================

if (process.env.FIREBASE_PRIVATE_KEY) {
  const missingConfig = ["FIREBASE_PROJECT_ID", "FIREBASE_CLIENT_EMAIL"].filter((name) => !process.env[name]);
  if (missingConfig.length) {
    console.error(`[Firebase Admin] Missing required server configuration: ${missingConfig.join(", ")}. Credential values are not logged.`);
    throw new Error("Firebase Admin server configuration is incomplete.");
  }
  console.log("Using Firebase Admin from Environment Variables");
  firebaseAdminPrivateKey = process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, "\n");

  if (!getApps().length) {
    app = initializeApp({
      credential: cert({
        projectId: process.env.FIREBASE_PROJECT_ID,
        clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
        privateKey: firebaseAdminPrivateKey,
      }),
      storageBucket:
        process.env.FIREBASE_STORAGE_BUCKET ||
        "airaspark-website.firebasestorage.app",
    });
  } else {
    app = getApps()[0];
  }
}

// =========================
// LOCAL DEVELOPMENT
// =========================

else {
  console.log("Using local firebase-admin-key.json");

  const keyPath = path.join(__dirname, "firebase-admin-key.json");
  if (!fs.existsSync(keyPath)) {
    console.error("[Firebase Admin] Local configuration is missing server/firebase-admin-key.json. No credential values are logged.");
    throw new Error("Firebase Admin local configuration is incomplete.");
  }

  const serviceAccount = JSON.parse(fs.readFileSync(keyPath, "utf8"));
  firebaseAdminPrivateKey = typeof serviceAccount.private_key === "string" ? serviceAccount.private_key : null;
  if (!firebaseAdminPrivateKey) {
    console.error("[Firebase Admin] Local service-account JSON is missing private_key. No credential values are logged.");
    throw new Error("Firebase Admin local configuration is incomplete.");
  }

  if (!getApps().length) {
    app = initializeApp({
      credential: cert(serviceAccount),
      storageBucket:
        process.env.FIREBASE_STORAGE_BUCKET ||
        "airaspark-website.firebasestorage.app",
    });
  } else {
    app = getApps()[0];
  }
}

export const auth = getAuth(app);
export const firestore = getFirestore(app);
export const storage = getStorage(app);
// Derive a purpose-specific HMAC key from the existing server-only Admin credential.
// No extra secret needs to be duplicated into frontend or deployment configuration.
export const authenticatorCodeHmacKey = deriveAuthenticatorCodeKey(firebaseAdminPrivateKey);

export default app;
