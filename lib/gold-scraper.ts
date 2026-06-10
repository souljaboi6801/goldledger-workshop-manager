// Computes approximate Indian retail gold rates from international spot price + FX.
// (goodreturns.in blocks server-side requests with 403, so we no longer scrape it.)

export interface ChennaiRates {
  "24K": number;
  "22K": number;
  "18K": number;
}

export interface LiveRatesResult {
  success: boolean;
  rates: ChennaiRates | null;
  error?: string;
  goldUSDPerOz?: number;
  usdToInr?: number;
}

const GRAMS_PER_OZ = 31.1035;
// international price + ~15% import duty + 3% GST + ~2% margin ≈ ×1.20
const INDIAN_PREMIUM = 1.2;

export function karatsFrom24K(base24: number): ChennaiRates {
  return {
    "24K": Math.round(base24),
    "22K": Math.round((base24 * 22) / 24),
    "18K": Math.round((base24 * 18) / 24),
  };
}

export async function fetchLiveGoldRates(): Promise<LiveRatesResult> {
  try {
    // Step 1: spot gold price in USD per troy ounce
    let goldUSDPerOz = 0;
    try {
      const goldRes = await fetch("https://api.metals.live/v1/spot/gold", { next: { revalidate: 3600 } });
      if (goldRes.ok) {
        const goldData = await goldRes.json();
        goldUSDPerOz = Array.isArray(goldData)
          ? Number(goldData[0]?.price ?? goldData[0]?.gold ?? 0)
          : Number(goldData?.price ?? 0);
      }
    } catch {
      /* handled below */
    }

    if (!goldUSDPerOz || goldUSDPerOz < 500) {
      return { success: false, rates: null, error: "Could not fetch live gold price" };
    }

    // Step 2: USD → INR
    let usdToInr = 83.5;
    try {
      const forexRes = await fetch("https://api.exchangerate-api.com/v4/latest/USD", { next: { revalidate: 3600 } });
      if (forexRes.ok) {
        const forexData = await forexRes.json();
        if (forexData?.rates?.INR) usdToInr = Number(forexData.rates.INR);
      }
    } catch {
      /* keep default */
    }

    // Step 3 & 4: per gram in INR + Indian retail premium
    const goldINRPerGram = (goldUSDPerOz * usdToInr) / GRAMS_PER_OZ;
    const base24K = Math.round(goldINRPerGram * INDIAN_PREMIUM);

    return { success: true, rates: karatsFrom24K(base24K), goldUSDPerOz, usdToInr };
  } catch (error) {
    console.error("Live gold rate error:", error);
    return { success: false, rates: null, error: String(error) };
  }
}
