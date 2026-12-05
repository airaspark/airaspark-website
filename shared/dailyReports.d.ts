export function normalizeDailyReports<T extends object>(
  reports: readonly T[] | unknown,
  staffProfiles?: readonly object[] | unknown,
): Array<T & { staffName: string; work: string; reportDate: string }>;

export function filterDailyReports<T extends object>(
  reports: readonly T[] | unknown,
  search?: string,
  filterDate?: string,
): T[];
