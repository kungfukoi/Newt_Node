import { pricingQuote } from "./pricingCatalog.js";

// Atlas standard token rates, including whole-request long context, verified 2026-09-10.
// https://api.atlascloud.ai/api/v1/pricing/models
export const atlasLlmRates = Object.freeze({
  "gpt-5.6-sol": { input: 5, cached: 0.5, writes: 6.25, output: 30, long: { input: 10, cached: 1, writes: 12.5, output: 45 } },
  "gpt-5.6-luna": { input: 0.2, cached: 0.02, writes: 0.25, output: 1.2, long: { input: 0.4, cached: 0.04, writes: 0.5, output: 1.8 } },
  // Atlas standard price rows verified 2026-12-07, including cache and long-context tiers.
  "gpt-6.2-astra": { input: 8, cached: 0.4, writes: 10, output: 40, long: { input: 16, cached: 0.8, writes: 20, output: 60 } },
  "gpt-6-astra": { input: 10, cached: 1, writes: 12.5, output: 50, long: { input: 20, cached: 2, writes: 25, output: 75 } }
});

export const atlasLlmCatalogRates = Object.freeze({
  ...Object.fromEntries(Object.entries(atlasLlmRates).map(([model, rates]) => [`openai/${model}`, rates])),
  "deepseek-ai/deepseek-v3.2": { input: 0.287, cached: 0.058, output: 0.431 }
});

export function currentAtlasLlmRates() {
  return Object.fromEntries(Object.entries(atlasLlmRates).map(([model, base]) => {
    const rate = { ...base };
    for (const context of ["short", "long"]) {
      const resolved = Object.fromEntries(["input", "cached", "writes", "output"].map(metric =>
        [metric, pricingQuote("atlas", `openai/${model}`, { context, metric })?.amountUsd]));
      if (Object.values(resolved).every(Number.isFinite)) {
        if (context === "short") Object.assign(rate, resolved);
        else rate.long = resolved;
      }
    }
    return [model, rate];
  }));
}
