const firstText = (...values) => {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return "";
};

function reportIdentityKeys(report = {}) {
  return [report.staffId, report.employeeId, report.employeeUid, report.uid]
    .filter((value) => typeof value === "string" && value.trim())
    .map((value) => value.trim().toLowerCase());
}

function profileIdentityKeys(profile = {}) {
  return [profile.id, profile.staffId, profile.employeeId, profile.firebaseUid, profile.uid]
    .filter((value) => typeof value === "string" && value.trim())
    .map((value) => value.trim().toLowerCase());
}

/** Enriches legacy report rows from trusted staff profiles without changing stored data. */
export function normalizeDailyReports(reports, staffProfiles = []) {
  const namesByIdentity = new Map();
  for (const profile of Array.isArray(staffProfiles) ? staffProfiles : []) {
    if (!profile || typeof profile !== "object") continue;
    const name = firstText(profile.name, profile.fullName, profile.displayName);
    if (!name) continue;
    for (const key of profileIdentityKeys(profile)) namesByIdentity.set(key, name);
  }

  return (Array.isArray(reports) ? reports : []).map((report) => {
    const row = report && typeof report === "object" ? report : {};
    const profileName = reportIdentityKeys(row).map((key) => namesByIdentity.get(key)).find(Boolean);
    return {
      ...row,
      staffName: firstText(row.staffName, profileName) || "Unknown Staff",
      work: firstText(row.work, row.description),
      reportDate: firstText(row.reportDate, row.date),
    };
  });
}

export function filterDailyReports(reports, search = "", filterDate = "") {
  const needle = String(search || "").trim().toLowerCase();
  const date = String(filterDate || "");
  return (Array.isArray(reports) ? reports : []).filter((report) => {
    const staffName = firstText(report?.staffName) || "Unknown Staff";
    const reportDate = firstText(report?.reportDate, report?.date);
    return (!needle || staffName.toLowerCase().includes(needle))
      && (!date || reportDate === date);
  });
}
