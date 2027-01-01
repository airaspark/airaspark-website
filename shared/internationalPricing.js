export const INTERNATIONAL_UPLIFT_INR = 4000;
export const BASE_PACKAGE_PRICES_INR = {
  website: [6999, 12999, 18999],
  mobileApp: [29999, 59999, 119999],
};

export function calculateDisplayAmount(basePriceInr, currency, rateFromInr) {
  if (!Number.isFinite(basePriceInr) || basePriceInr < 0) {
    throw new TypeError("Base price must be a non-negative number.");
  }

  if (currency === "INR") return basePriceInr;
  if (!Number.isFinite(rateFromInr) || rateFromInr <= 0) return null;

  return Math.round((basePriceInr + INTERNATIONAL_UPLIFT_INR) * rateFromInr);
}
