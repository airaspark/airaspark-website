import test from "node:test";
import assert from "node:assert/strict";
import { countries } from "countries-list";
import {
  BASE_PACKAGE_PRICES_INR,
  INTERNATIONAL_UPLIFT_INR,
  calculateDisplayAmount,
} from "../shared/internationalPricing.js";

const packages = [
  ...BASE_PACKAGE_PRICES_INR.website,
  ...BASE_PACKAGE_PRICES_INR.mobileApp,
];

const requiredMarkets = [
  { country: "India", currency: "INR", rate: 1 },
  { country: "United States", currency: "USD", rate: 0.012 },
  { country: "United Kingdom", currency: "GBP", rate: 0.0095 },
  { country: "Canada", currency: "CAD", rate: 0.016 },
  { country: "Australia", currency: "AUD", rate: 0.018 },
  { country: "United Arab Emirates", currency: "AED", rate: 0.044 },
];

test("keeps all approved India base prices unchanged", () => {
  assert.deepEqual(BASE_PACKAGE_PRICES_INR.website, [6999, 12999, 18999]);
  assert.deepEqual(BASE_PACKAGE_PRICES_INR.mobileApp, [29999, 59999, 119999]);
  for (const basePrice of packages) {
    assert.equal(calculateDisplayAmount(basePrice, "INR", 1), basePrice);
  }
});

test("the required country selector markets resolve to their local currencies", () => {
  const expected = { IN: "INR", US: "USD", GB: "GBP", CA: "CAD", AU: "AUD", AE: "AED" };
  for (const [countryCode, currency] of Object.entries(expected)) {
    assert.equal(countries[countryCode].currency[0], currency, countryCode);
  }
});

test("adds exactly ₹4,000 before conversion for all packages in all required international markets", () => {
  assert.equal(INTERNATIONAL_UPLIFT_INR, 4000);
  for (const market of requiredMarkets.filter(({ currency }) => currency !== "INR")) {
    for (const basePrice of packages) {
      assert.equal(
        calculateDisplayAmount(basePrice, market.currency, market.rate),
        Math.round((basePrice + 4000) * market.rate),
        `${market.country} / ${market.currency} for INR ${basePrice}`,
      );
    }
  }
});

test("switching the shared selected currency recalculates every package from its INR base", () => {
  const rates = { INR: 1, USD: 0.012, GBP: 0.0095, CAD: 0.016, AUD: 0.018, AED: 0.044 };
  const switchSequence = ["INR", "USD", "GBP", "CAD", "AUD", "AED"];

  for (const currency of switchSequence) {
    const displayed = packages.map((basePrice) => calculateDisplayAmount(basePrice, currency, rates[currency]));
    const expected = packages.map((basePrice) => currency === "INR"
      ? basePrice
      : Math.round((basePrice + INTERNATIONAL_UPLIFT_INR) * rates[currency]));
    assert.deepEqual(displayed, expected, `prices should update immediately for ${currency}`);
  }
});

test("returns no fabricated price when the exchange rate is missing or invalid", () => {
  assert.equal(calculateDisplayAmount(6999, "USD", null), null);
  assert.equal(calculateDisplayAmount(6999, "USD", 0), null);
  assert.equal(calculateDisplayAmount(6999, "USD", Number.NaN), null);
});
