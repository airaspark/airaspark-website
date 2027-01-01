export const INTERNATIONAL_UPLIFT_INR: number;
export const BASE_PACKAGE_PRICES_INR: {
	website: readonly [number, number, number];
	mobileApp: readonly [number, number, number];
};
export function calculateDisplayAmount(basePriceInr: number, currency: string, rateFromInr: number | null | undefined): number | null;
