/** @typedef {[string, string, string, string, string, string]} TotpDigits */

/** @returns {TotpDigits} */
export function emptyTotpDigits() {
  return ["", "", "", "", "", ""];
}

/** @param {string} value */
export function normalizeTotpDigits(value) {
  return value.replace(/\D/g, "").slice(0, 6).split("");
}

/** @param {TotpDigits} current @param {number} index @param {string} rawValue */
export function enterTotpDigit(current, index, rawValue) {
  const entered = normalizeTotpDigits(rawValue);
  if (entered.length > 1) {
    const digits = Array.from({ length: 6 }, (_, position) => entered[position] || "");
    return { digits, focusIndex: Math.min(entered.length, 5) };
  }
  const digits = [...current];
  digits[index] = entered[0] || "";
  return { digits, focusIndex: digits[index] && index < 5 ? index + 1 : index };
}

/** @param {string} value @returns {TotpDigits|null} */
export function pasteTotpCode(value) {
  const digits = normalizeTotpDigits(value);
  if (!digits.length) return null;
  return Array.from({ length: 6 }, (_, index) => digits[index] || "");
}

/** @param {TotpDigits} digits @param {number} index */
export function totpBackspaceFocus(digits, index) {
  return index > 0 && !digits[index] ? index - 1 : index;
}

/** @param {unknown} error */
export function isFirebaseTotpChallenge(error) {
  return Boolean(error && typeof error === "object" && "code" in error && error.code === "auth/multi-factor-auth-required");
}
