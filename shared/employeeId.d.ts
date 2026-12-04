export function formatEmployeeId(year: number, sequence: number): string;
export function findNextEmployeeId(year: number, startingSequence: number, isTaken: (employeeId: string) => Promise<boolean> | boolean): Promise<{employeeId: string; sequence: number}>;
