const PREFIX = "AS-EMP-LOGIN:";
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

export function formatEmployeeLoginQr(credential: string): string {
  if (!TOKEN.test(credential)) throw new Error("Invalid employee login credential format.");
  return `${PREFIX}${credential}`;
}

export function parseEmployeeLoginQr(value: string): string | null {
  const match = value.trim().match(/^AS-EMP-LOGIN:([A-Za-z0-9_-]{43})$/);
  return match?.[1] ?? null;
}
