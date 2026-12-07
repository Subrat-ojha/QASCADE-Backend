import type { LlmPricing, TokenUsage } from "./types";

function price(name: string) {
  const raw = process.env[name]?.trim();
  if (!raw) return undefined;
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 ? value : undefined;
}

/** Model prices from LLM_INPUT_PRICE_PER_MTOK / LLM_OUTPUT_PRICE_PER_MTOK (US dollars per million tokens). */
export function llmPricing(): LlmPricing {
  const inputPerMTok = price("LLM_INPUT_PRICE_PER_MTOK");
  const outputPerMTok = price("LLM_OUTPUT_PRICE_PER_MTOK");
  return { configured: inputPerMTok !== undefined && outputPerMTok !== undefined, inputPerMTok, outputPerMTok };
}

/** Estimated cost in US dollars, or undefined when usage or prices are unknown. */
export function estimateCost(usage: TokenUsage | undefined, pricing = llmPricing()): number | undefined {
  if (!usage?.calls || !pricing.configured) return undefined;
  return (usage.input * pricing.inputPerMTok! + usage.output * pricing.outputPerMTok!) / 1_000_000;
}
