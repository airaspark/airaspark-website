import { scryptSync, timingSafeEqual } from "node:crypto";

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const EMPLOYEE_LOGIN_CREDENTIAL = /^[A-Za-z0-9_-]{43}$/;

export function isValidEmployeeLoginCredential(value) {
  return typeof value === "string" && EMPLOYEE_LOGIN_CREDENTIAL.test(value);
}

export function isUnexpiredEmployeeLoginCredential(record, now = Date.now()) {
  if (!record || !record.tokenHash) return false;
  const expiresAt = typeof record.expiresAt?.toMillis === "function" ? record.expiresAt.toMillis() : Date.parse(record.expiresAt || "");
  return Number.isFinite(expiresAt) && expiresAt > now;
}

export function isActiveStaffRecord(staff) {
  const status = String(staff?.status || "active").toLowerCase();
  return Boolean(staff && staff.active !== false && status !== "inactive" && status !== "terminated");
}

export function isValidCardReference(reference) {
  return typeof reference === "string" && UUID_V4.test(reference);
}

function expirationMillis(value) {
  if (value == null) return null;
  if (typeof value?.toMillis === "function") return value.toMillis();
  if (value instanceof Date) return value.getTime();
  if (typeof value === "number") return value;
  const text = String(value);
  const isDate = /^\d{4}-\d{2}-\d{2}$/.test(text);
  const parsed = Date.parse(isDate ? `${text}T23:59:59.999Z` : text);
  if (isDate && (!Number.isFinite(parsed) || new Date(parsed).toISOString().slice(0, 10) !== text)) return Number.NaN;
  return Number.isNaN(parsed) ? Number.NaN : parsed;
}

export function isActiveCardRecord(record, reference, now = Date.now()) {
  if (!record || !isValidCardReference(reference)) return false;
  if (record.cardReference !== reference || record.status !== "active") return false;
  if (record.cardExpiresAt == null) return true;
  const expiresAt = expirationMillis(record.cardExpiresAt);
  return Number.isFinite(expiresAt) && expiresAt > now;
}

export function isActiveSessionRecord(session, uid) {
  return Boolean(session && uid && session.uid === uid && session.status === "active");
}

export function employeeHasPermission(employee, permission) {
  return Boolean(employee && employee.status === "active" && Array.isArray(employee.permissions) && employee.permissions.includes(permission));
}

export function consumeRecoveryCode(codes, candidate, usedAt = new Date()) {
  if (!Array.isArray(codes) || typeof candidate !== "string") return null;
  const normalized = candidate.toUpperCase();
  for (let index = 0; index < codes.length; index += 1) {
    const item = codes[index];
    if (!item || item.usedAt || typeof item.salt !== "string" || typeof item.hash !== "string" || !/^[a-f0-9]{64}$/i.test(item.hash)) continue;
    const actual = Buffer.from(scryptSync(normalized, item.salt, 32).toString("hex"));
    const expected = Buffer.from(item.hash);
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) continue;
    return codes.map((code, position) => position === index ? { ...code, usedAt } : code);
  }
  return null;
}
