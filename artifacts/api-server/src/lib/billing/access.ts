import type { Request } from "express";
import { MAX_SOURCE_CHARS } from "@workspace/study-core";
import type { TokenUsage } from "../../llm/types";
import { type ProviderId, calculateTokenCostMicros, FREE_QUERY_LIMIT, PRO_BUDGET_LIMIT_MICROS, PRO_BACKUP_MICROS, FREE_ELIGIBLE_MODELS, isFreeEligibleModel, type SubscriptionPlan, getServerApiKey, getServerKeysConfigured, isStripeConfigured } from "./plans";
import { resolveAuthenticatedUser } from "./auth";
import { type UserSubscription, getSubscription, incrementQuotaUsage, computeUsagePercent } from "./subscriptions";

export interface BillingStatusResponse {
  authenticated: boolean;
  userId: string | null;
  email: string | null;
  plan: SubscriptionPlan;
  queriesUsed: number;
  queriesLimit: number;
  budgetUsedMicros: number;
  budgetLimitMicros: number;
  usagePercent: number;
  /** Pro has spent its budget and is on the backup allowance */
  onBackup: boolean;
  remaining: number;
  currentPeriodEnd: string | null;
  freeEligibleModels: string[];
  stripeConfigured: boolean;
  serverKeysConfigured: {
    gemini: boolean;
    openai: boolean;
    anthropic: boolean;
  };
}

export async function getBillingStatus(req: Request): Promise<BillingStatusResponse> {
  const user = await resolveAuthenticatedUser(req);
  const freeEligibleModels = Array.from(FREE_ELIGIBLE_MODELS);
  const stripeConfigured = isStripeConfigured();
  const serverKeysConfigured = getServerKeysConfigured();

  if (!user) {
    return {
      authenticated: false,
      userId: null,
      email: null,
      plan: "free",
      queriesUsed: 0,
      queriesLimit: FREE_QUERY_LIMIT,
      budgetUsedMicros: 0,
      budgetLimitMicros: PRO_BUDGET_LIMIT_MICROS,
      usagePercent: 0,
      onBackup: false,
      remaining: FREE_QUERY_LIMIT,
      currentPeriodEnd: null,
      freeEligibleModels,
      stripeConfigured,
      serverKeysConfigured,
    };
  }

  const sub = await getSubscription(user.id, user.email);
  const usagePercent = computeUsagePercent(sub);
  const remaining =
    sub.plan === "pro"
      ? Math.max(0, 100 - usagePercent)
      : Math.max(0, sub.queriesLimit - sub.queriesUsed);

  return {
    authenticated: true,
    userId: sub.userId,
    email: sub.email ?? null,
    plan: sub.plan,
    queriesUsed: sub.queriesUsed,
    queriesLimit: sub.queriesLimit,
    budgetUsedMicros: sub.budgetUsedMicros,
    budgetLimitMicros: sub.budgetLimitMicros,
    usagePercent,
    onBackup:
      sub.plan === "pro" &&
      sub.budgetUsedMicros >= sub.budgetLimitMicros &&
      sub.budgetUsedMicros < sub.budgetLimitMicros + PRO_BACKUP_MICROS,
    remaining,
    currentPeriodEnd: sub.currentPeriodEnd,
    freeEligibleModels,
    stripeConfigured,
    serverKeysConfigured,
  };
}

export type ExecutionAccessResult =
  | {
      allowed: true;
      apiKey: string;
      mode: "byok" | "server_quota";
      userId?: string;
      release: () => void;
      consumeQuota: (usage?: TokenUsage) => Promise<void>;
    }
  | {
      allowed: false;
      reason: "missing_key" | "pro_model_required" | "quota_exceeded";
      userId?: string;
      subscription?: UserSubscription;
    };

interface Held {
  questions: number;
  micros: number;
}

/**
 * Questions being answered right now. They count as used, so asking several at once can't go past the limit. Kept in
 * memory, so it holds for one server; running several would need this in the database.
 */
const answering = new Map<string, Held>();

function holdQuestion(userId: string, micros: number): () => void {
  const add = (questions: number, cost: number) => {
    const held = answering.get(userId) ?? { questions: 0, micros: 0 };
    const next = { questions: held.questions + questions, micros: held.micros + cost };
    if (next.questions > 0) answering.set(userId, next);
    else answering.delete(userId);
  };
  add(1, micros);
  let isHeld = true;
  return () => {
    if (isHeld) add(-1, -micros);
    isHeld = false;
  };
}

/** A question with as many pages as are ever sent, and a long answer. */
const FULL_QUESTION: TokenUsage = { inputTokens: MAX_SOURCE_CHARS / 4, outputTokens: 2000 };

/**
 * Resolves whether a study explanation request can proceed:
 * 1. If the user supplied a BYOK header (`x-gemini-api-key`, `x-openai-api-key`, `x-anthropic-api-key`),
 *    use it directly with zero quota impact.
 * 2. Otherwise, if the user is signed in, check their subscription plan (`free` vs `pro`),
 *    model eligibility, remaining quota, and server-side API key availability.
 */
export async function resolveExecutionAccess(params: {
  req: Request;
  model: string;
  provider: ProviderId;
  userProvidedKey?: string;
  /** Set when the caller will call `release` once the question is answered or has failed */
  hold?: boolean;
}): Promise<ExecutionAccessResult> {
  const { req, model, provider, userProvidedKey } = params;

  // 1. BYOK always takes priority and never consumes server quota
  if (userProvidedKey && userProvidedKey.trim()) {
    return {
      allowed: true,
      apiKey: userProvidedKey.trim(),
      mode: "byok",
      consumeQuota: async () => {},
      release: () => {},
    };
  }

  // 2. Check if user is signed in
  const user = await resolveAuthenticatedUser(req);
  if (!user) {
    return { allowed: false, reason: "missing_key" };
  }

  const subscription = await getSubscription(user.id, user.email);

  // 3. Check model eligibility on the Free plan
  if (subscription.plan === "free" && !isFreeEligibleModel(model)) {
    return {
      allowed: false,
      reason: "pro_model_required",
      userId: user.id,
      subscription,
    };
  }

  // 4. Check remaining quota on the user's current plan:
  //    - Free tier: 15 free questions cap (queriesUsed >= queriesLimit)
  //    - Pro tier: a monthly API budget across all 3 providers, then a little more on the free model only
  const held = answering.get(user.id) ?? { questions: 0, micros: 0 };
  const proLimit = subscription.budgetLimitMicros + (isFreeEligibleModel(model) ? PRO_BACKUP_MICROS : 0);
  const isQuotaExceeded =
    subscription.plan === "pro"
      ? subscription.budgetUsedMicros + held.micros >= proLimit
      : subscription.queriesUsed + held.questions >= subscription.queriesLimit;

  if (isQuotaExceeded) {
    return {
      allowed: false,
      reason: "quota_exceeded",
      userId: user.id,
      subscription,
    };
  }

  // 5. Resolve server-side API key for the requested provider
  const serverKey = getServerApiKey(provider);
  if (!serverKey) {
    return { allowed: false, reason: "missing_key", userId: user.id, subscription };
  }

  return {
    allowed: true,
    apiKey: serverKey,
    mode: "server_quota",
    userId: user.id,
    consumeQuota: async (usage?: TokenUsage) => {
      await incrementQuotaUsage(user.id, model, usage);
    },
    release: params.hold ? holdQuestion(user.id, calculateTokenCostMicros(model, FULL_QUESTION)) : () => {},
  };
}
