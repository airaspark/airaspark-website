export function formatEmployeeId(year, sequence) {
  const numericYear = Number(year);
  const numericSequence = Number(sequence);
  if (!Number.isInteger(numericYear) || numericYear < 1000 || numericYear > 9999) throw new Error("Employee ID year must be four digits.");
  if (!Number.isInteger(numericSequence) || numericSequence < 1 || numericSequence > 999) throw new Error("The three-digit employee ID sequence is exhausted for this year.");
  return `STF-${numericYear}-${String(numericSequence).padStart(3, "0")}`;
}

export async function findNextEmployeeId(year, startingSequence, isTaken) {
  let sequence = Math.max(1, Number(startingSequence) || 1);
  while (sequence <= 999) {
    const employeeId = formatEmployeeId(year, sequence);
    if (!await isTaken(employeeId)) return { employeeId, sequence };
    sequence += 1;
  }
  throw new Error("The three-digit employee ID sequence is exhausted for this year.");
}
