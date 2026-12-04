export function validateStrongPassword(value) {
  const password = String(value || "");
  if (password.length < 12) return "Use at least 12 characters.";
  if (!/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/\d/.test(password) || !/[^A-Za-z0-9]/.test(password)) {
    return "Use upper- and lowercase letters, a number, and a symbol.";
  }
  return "";
}
