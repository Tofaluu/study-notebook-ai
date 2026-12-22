import type { ProviderAdapter, TokenUsage } from "../../llm/types";

export type ProviderId = ProviderAdapter["id"];

export const FREE_QUERY_LIMIT = 15;

export const PRO_QUERY_LIMIT = 250;

export const PRO_PRICE_MONTHLY_USD = 8;

export const PRO_BUDGET_LIMIT_USD = 10;

/** $10.00 total monthly API budget across Google, OpenAI, and Anthropic, stored in micro-dollars ($0.000001). */
export const PRO_BUDGET_LIMIT_MICROS = 10_000_000;

/**
 * Per-1M-token wholesale API rates in USD (1 token = rate micro-dollars).
 */
export const MODEL_TOKEN_RATES_USD_PER_1M: Record<string, { input: number; output: number }> = {
  "gemini-3.1-flash-lite": { input: 0.1, output: 0.4 },
  "gemini-3.8-flash": { input: 0.15, output: 0.6 },
  "gemini-3.1-pro-preview": { input: 1.25, output: 5.0 },
  "gpt-6-luna": { input: 0.25, output: 1.0 },
  "gpt-6.1-sol": { input: 2.5, output: 10.0 },
  "claude-haiku-4-5": { input: 0.8, output: 4.0 },
  "claude-sonnet-5-5": { input: 3.0, output: 15.0 },
  "claude-opus-5-5": { input: 15.0, output: 75.0 },
  "claude-fable-5-1": { input: 15.0, output: 75.0 },
};

export function calculateTokenCostMicros(model: string, usage?: TokenUsage): number {
  const rate = MODEL_TOKEN_RATES_USD_PER_1M[model] ?? { input: 1.0, output: 4.0 };
  const inputTokens = Math.max(0, usage?.inputTokens ?? 500);
  const outputTokens = Math.max(0, usage?.outputTokens ?? 500);
  return Math.max(1, Math.ceil(inputTokens * rate.input + outputTokens * rate.output));
}

export const FREE_ELIGIBLE_MODELS: ReadonlySet<string> = new Set<string>([
  "gemini-3.1-flash-lite",
  "gemini-3.8-flash",
]);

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
