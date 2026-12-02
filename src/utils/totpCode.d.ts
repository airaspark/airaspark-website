export type TotpDigits = [string, string, string, string, string, string];
export function emptyTotpDigits(): TotpDigits;
export function normalizeTotpDigits(value: string): string[];
export function enterTotpDigit(current: TotpDigits, index: number, rawValue: string): { digits: TotpDigits; focusIndex: number };
export function pasteTotpCode(value: string): TotpDigits | null;
export function totpBackspaceFocus(digits: TotpDigits, index: number): number;
export function isFirebaseTotpChallenge(error: unknown): boolean;
