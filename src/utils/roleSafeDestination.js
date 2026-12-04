/**
 * Keeps a saved deep link inside the authenticated role's portal.
 * @param {string} role
 * @param {string | null | undefined} savedPath
 * @param {Record<string, string>} roleDashboardPaths
 * @returns {string}
 */
export function roleSafeDestination(role, savedPath, roleDashboardPaths) {
  const fallback = roleDashboardPaths[role] || "/portal";
  if (typeof savedPath !== "string" || !savedPath.startsWith("/") || savedPath.startsWith("//") || savedPath.includes("\\")) {
    return fallback;
  }
  try {
    if (savedPath.split("/").some((segment) => {
      const decoded = decodeURIComponent(segment);
      return decoded === "." || decoded === ".." || decoded.includes("/") || decoded.includes("\\");
    })) return fallback;
  } catch {
    return fallback;
  }

  const lastSlash = fallback.lastIndexOf("/");
  const portalRoot = lastSlash > 0 ? fallback.slice(0, lastSlash) : fallback;
  const prefix = `${portalRoot}/`;
  if (savedPath.startsWith(prefix)) return savedPath;
  return fallback;
}
