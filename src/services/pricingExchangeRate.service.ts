export interface PricingRateResponse {
  result: string;
  base_code: string;
  rates: Record<string, number>;
  time_last_update_utc?: string;
}

export async function getInrExchangeRates(signal?: AbortSignal): Promise<Record<string, number>> {
  const response = await fetch("https://open.er-api.com/v6/latest/INR", { signal });
  if (!response.ok) throw new Error(`Exchange-rate service returned ${response.status}.`);

  const data = (await response.json()) as PricingRateResponse;
  if (data.result !== "success" || data.base_code !== "INR" || !data.rates || typeof data.rates !== "object") {
    throw new Error("No valid INR exchange-rate table is available.");
  }

  return Object.fromEntries(
    Object.entries(data.rates).filter(([, rate]) => typeof rate === "number" && Number.isFinite(rate) && rate > 0),
  );
}
