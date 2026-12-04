import { createHmac, hkdfSync, randomInt } from "node:crypto";

export const AUTHENTICATOR_CODE_TTL_MS = 20_000;
const CODE_PATTERN = /^\d{6}$/;

export function generateAuthenticatorLoginCode() {
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

export function deriveAuthenticatorCodeKey(firebaseAdminPrivateKey) {
  if (typeof firebaseAdminPrivateKey !== "string" || Buffer.byteLength(firebaseAdminPrivateKey, "utf8") < 32) return null;
  return Buffer.from(hkdfSync(
    "sha256",
    Buffer.from(firebaseAdminPrivateKey, "utf8"),
    Buffer.from("airaspark-aeis-authenticator-code-hmac-v1", "utf8"),
    Buffer.from("employeeAuthenticatorLoginCodes", "utf8"),
    32,
  ));
}

export function isAuthenticatorLoginCode(value) {
  return typeof value === "string" && CODE_PATTERN.test(value);
}

export function authenticatorCodeHash(code, secret) {
  if (!isAuthenticatorLoginCode(code)) throw new TypeError("A six-digit authenticator code is required.");
  const key = Buffer.isBuffer(secret) ? secret : typeof secret === "string" ? Buffer.from(secret, "utf8") : null;
  if (!key || key.length < 32) {
    throw new Error("The Firebase Admin credential did not produce a valid authenticator-code key.");
  }
  return createHmac("sha256", key).update(`airaspark:employee-authenticator-code:v1:${code}`).digest("hex");
}

export function isAuthenticatorCodeUnexpired(record, now = Date.now()) {
  return Boolean(record && record.status === "active" && Number.isFinite(Number(record.expiresAtMs)) && now < Number(record.expiresAtMs));
}

export function normalizeAuthenticatorCode(value) {
  return typeof value === "string" ? value.replace(/\D/g, "").slice(0, 6) : "";
}

export function isMobileAuthenticatorSession(session) {
  const userAgent = String(session?.userAgent || "");
  return /iPhone|iPod|Android/i.test(userAgent) && session?.source !== "authenticated_phone_code";
}
