import type { ProviderAdapter, TokenUsage } from "../../llm/types";

export type ProviderId = ProviderAdapter["id"];

export const FREE_QUERY_LIMIT = 15;

export const PRO_QUERY_LIMIT = 250;

export const PRO_PRICE_MONTHLY_USD = 8;

/** $5.00 a month across every model, in micro-dollars ($0.000001). About $7.47 of the $8 is left after Stripe's fees. */
export const PRO_BUDGET_LIMIT_MICROS = 5_000_000;

/** Once that is spent, Pro carries on with the free model for up to $1.00 more. */
export const PRO_BACKUP_MICROS = 1_000_000;

/**
 * Per-1M-token wholesale API rates in USD (1 token = rate micro-dollars), from each provider's pricing page on
 * 2026-12-22. The Pro budget is only as right as these, so check them whenever a model is added.
 */
export const MODEL_TOKEN_RATES_USD_PER_1M: Record<string, { input: number; output: number }> = {
  "gemini-3.5-flash-lite": { input: 0.3, output: 2.5 },
  "gemini-helium": { input: 1.5, output: 7.5 },
  "gemini-4-neon": { input: 3.0, output: 15.0 },
  "gemini-4-carbon": { input: 4.0, output: 20.0 },
  "gpt-6-luna": { input: 0.1, output: 0.5 },
  // No longer on the pricing page; this is its last known rate
  "gpt-6.1-sol": { input: 2.5, output: 10.0 },
  "claude-haiku-4-5": { input: 1.0, output: 5.0 },
  "claude-sonnet-5-5": { input: 2.0, output: 10.0 },
  "claude-opus-5-5": { input: 4.0, output: 20.0 },
  "claude-fable-5-1": { input: 10.0, output: 50.0 },
};

export function calculateTokenCostMicros(model: string, usage?: TokenUsage): number {
  const rate = MODEL_TOKEN_RATES_USD_PER_1M[model] ?? { input: 1.0, output: 4.0 };
  const inputTokens = Math.max(0, usage?.inputTokens ?? 500);
  const outputTokens = Math.max(0, usage?.outputTokens ?? 500);
  return Math.max(1, Math.ceil(inputTokens * rate.input + outputTokens * rate.output));
}

/** What free questions run on: about a fifth of Helium's cost. It is also Pro's backup. */
export const FREE_MODEL = "gemini-3.5-flash-lite";

export const FREE_ELIGIBLE_MODELS: ReadonlySet<string> = new Set<string>([FREE_MODEL]);

export function isFreeEligibleModel(model: string): boolean {
  return FREE_ELIGIBLE_MODELS.has(model);
}

export type SubscriptionPlan = "free" | "pro";

export function getServerApiKey(providerId: ProviderId): string | undefined {
  switch (providerId) {
    case "gemini":
      return process.env.GEMINI_API_KEY?.trim() || undefined;
    case "openai":
      return process.env.OPENAI_API_KEY?.trim() || undefined;
    case "anthropic":
      return process.env.ANTHROPIC_API_KEY?.trim() || undefined;
  }
}

export function getServerKeysConfigured(): { gemini: boolean; openai: boolean; anthropic: boolean } {
  return {
    gemini: Boolean(getServerApiKey("gemini")),
    openai: Boolean(getServerApiKey("openai")),
    anthropic: Boolean(getServerApiKey("anthropic")),
  };
}

export function isStripeConfigured(): boolean {
  return Boolean(process.env.STRIPE_SECRET_KEY?.trim() && process.env.STRIPE_PRO_PRICE_ID?.trim());
}
