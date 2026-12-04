export interface ExchangeRateResponse {
  result: string;
  base_code: string;
  rates: Record<string, number>;
}

/**
 * Gets the current USD → INR reference exchange rate.
 *
 * This rate is ONLY used for displaying an approximate
 * INR value to the Admin.
 *
 * It does NOT change the project's actual currency or amount.
 */
export async function getUsdToInrRate(): Promise<number> {
  const response = await fetch(
    "https://open.er-api.com/v6/latest/USD"
  );

  if (!response.ok) {
    throw new Error(
      `Exchange rate request failed: ${response.status}`
    );
  }

  const data =
    (await response.json()) as ExchangeRateResponse;

  const rate = data.rates?.INR;

  if (
    data.result !== "success" ||
    typeof rate !== "number" ||
    !Number.isFinite(rate) ||
    rate <= 0
  ) {
    throw new Error(
      "Invalid USD to INR exchange rate received."
    );
  }

  return rate;
}