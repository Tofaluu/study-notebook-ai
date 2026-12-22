import type { TokenUsage } from "../../llm/types";
import { FREE_QUERY_LIMIT, PRO_QUERY_LIMIT, PRO_BUDGET_LIMIT_MICROS, calculateTokenCostMicros, type SubscriptionPlan } from "./plans";

export interface UserSubscription {
  userId: string;
  email?: string;
  canonicalEmail?: string | null;
  plan: SubscriptionPlan;
  queriesUsed: number;
  queriesLimit: number;
  budgetUsedMicros: number;
  budgetLimitMicros: number;
  stripeCustomerId: string | null;
  stripeSubscriptionId: string | null;
  currentPeriodEnd: string | null;
  updatedAt: string;
}

// In-memory store for local dev / automated tests when SUPABASE_SERVICE_ROLE_KEY is not set
export const memorySubscriptions = new Map<string, UserSubscription>();

/**
 * Normalizes an email address to its canonical inbox form so `+alias` tags
 * and Gmail dot-variants (`j.doe+1@gmail.com` -> `jdoe@gmail.com`) map to one identity.
 */
export function normalizeCanonicalEmail(email?: string | null): string | null {
  if (!email) return null;
  const trimmed = email.trim().toLowerCase();
  const atIndex = trimmed.lastIndexOf("@");
  if (atIndex <= 0 || atIndex === trimmed.length - 1) return null;

  let local = trimmed.slice(0, atIndex);
  let domain = trimmed.slice(atIndex + 1);
  if (domain === "googlemail.com") domain = "gmail.com";

  // Strip +subaddressing across all providers
  const plusIndex = local.indexOf("+");
  if (plusIndex !== -1) {
    local = local.slice(0, plusIndex);
  }
  if (!local) return null;

  // Gmail ignores dots in the local part
  if (domain === "gmail.com") {
    local = local.replace(/\./g, "");
  }

  return `${local}@${domain}`;
}

export function getSupabaseRestConfig(): { url: string; serviceKey: string; headers: Record<string, string> } | null {
  const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL)?.trim();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !serviceKey) return null;
  const headers: Record<string, string> = {
    apikey: serviceKey,
  };
  // Legacy service_role keys are 3-part JWTs; new sb_secret_... keys are exchanged by the Supabase gateway via apikey header alone
  if (!serviceKey.startsWith("sb_secret_")) {
    headers.Authorization = `Bearer ${serviceKey}`;
  }
  return { url: url.replace(/\/+$/, ""), serviceKey, headers };
}

function createDefaultSubscription(userId: string, email?: string, queriesLimit = FREE_QUERY_LIMIT): UserSubscription {
  return {
    userId,
    email,
    canonicalEmail: normalizeCanonicalEmail(email),
    plan: "free",
    queriesUsed: 0,
    queriesLimit,
    budgetUsedMicros: 0,
    budgetLimitMicros: PRO_BUDGET_LIMIT_MICROS,
    stripeCustomerId: null,
    stripeSubscriptionId: null,
    currentPeriodEnd: null,
    updatedAt: new Date().toISOString(),
  };
}

function mapRowToSubscription(row: Record<string, unknown>, fallbackUserId: string): UserSubscription {
  const plan = row.plan === "pro" ? "pro" : "free";
  const email = typeof row.email === "string" ? row.email : undefined;
  return {
    userId: typeof row.user_id === "string" ? row.user_id : fallbackUserId,
    email,
    canonicalEmail:
      typeof row.canonical_email === "string" ? row.canonical_email : normalizeCanonicalEmail(email),
    plan,
    queriesUsed: typeof row.queries_used === "number" ? row.queries_used : 0,
    queriesLimit:
      typeof row.queries_limit === "number"
        ? row.queries_limit
        : plan === "pro"
          ? PRO_QUERY_LIMIT
          : FREE_QUERY_LIMIT,
    budgetUsedMicros: typeof row.budget_used_micros === "number" ? row.budget_used_micros : 0,
    budgetLimitMicros:
      typeof row.budget_limit_micros === "number" && row.budget_limit_micros > 0
        ? row.budget_limit_micros
        : PRO_BUDGET_LIMIT_MICROS,
    stripeCustomerId: typeof row.stripe_customer_id === "string" ? row.stripe_customer_id : null,
    stripeSubscriptionId: typeof row.stripe_subscription_id === "string" ? row.stripe_subscription_id : null,
    currentPeriodEnd: typeof row.current_period_end === "string" ? row.current_period_end : null,
    updatedAt: typeof row.updated_at === "string" ? row.updated_at : new Date().toISOString(),
  };
}

async function hasExistingCanonicalEmail(canonicalEmail: string, excludeUserId: string): Promise<boolean> {
  for (const sub of memorySubscriptions.values()) {
    if (sub.userId !== excludeUserId && sub.canonicalEmail === canonicalEmail) {
      return true;
    }
  }

  const supabaseConfig = getSupabaseRestConfig();
  if (supabaseConfig) {
    try {
      const res = await fetch(
        `${supabaseConfig.url}/rest/v1/user_subscriptions?canonical_email=eq.${encodeURIComponent(canonicalEmail)}&user_id=neq.${encodeURIComponent(excludeUserId)}&select=user_id&limit=1`,
        {
          headers: supabaseConfig.headers,
        },
      );
      if (res.ok) {
        const rows = (await res.json()) as Array<Record<string, unknown>>;
        if (rows.length > 0) return true;
      }
    } catch {
      // Ignore network errors
    }
  }

  return false;
}

export async function getSubscription(userId: string, email?: string): Promise<UserSubscription> {
  const supabaseConfig = getSupabaseRestConfig();
  if (supabaseConfig) {
    try {
      const res = await fetch(
        `${supabaseConfig.url}/rest/v1/user_subscriptions?user_id=eq.${encodeURIComponent(userId)}&select=*`,
        {
          headers: supabaseConfig.headers,
        },
      );
      if (res.ok) {
        const rows = (await res.json()) as Array<Record<string, unknown>>;
        if (rows.length > 0) {
          const sub = mapRowToSubscription(rows[0], userId);
          memorySubscriptions.set(userId, sub);
          return sub;
        }
      }
    } catch {
      // Fall back to in-memory store if network call fails
    }
  }

  const existing = memorySubscriptions.get(userId);
  if (existing) {
    if (email && !existing.email) {
      existing.email = email;
      existing.canonicalEmail = normalizeCanonicalEmail(email);
      if (existing.plan === "free" && existing.canonicalEmail) {
        const isAliasDuplicate = await hasExistingCanonicalEmail(existing.canonicalEmail, userId);
        if (isAliasDuplicate) {
          existing.queriesLimit = 0;
        }
      }
    }
    return existing;
  }

  const canonical = normalizeCanonicalEmail(email);
  const isAliasDuplicate = canonical ? await hasExistingCanonicalEmail(canonical, userId) : false;
  const created = createDefaultSubscription(userId, email, isAliasDuplicate ? 0 : FREE_QUERY_LIMIT);
  memorySubscriptions.set(userId, created);

  if (supabaseConfig) {
    try {
      await fetch(`${supabaseConfig.url}/rest/v1/user_subscriptions`, {
        method: "POST",
        headers: {
          ...supabaseConfig.headers,
          "Content-Type": "application/json",
          Prefer: "resolution=ignore-duplicates",
        },
        body: JSON.stringify({
          user_id: created.userId,
          email: created.email ?? null,
          canonical_email: created.canonicalEmail ?? null,
          plan: created.plan,
          queries_used: created.queriesUsed,
          queries_limit: created.queriesLimit,
          budget_used_micros: created.budgetUsedMicros,
          budget_limit_micros: created.budgetLimitMicros,
          updated_at: created.updatedAt,
        }),
      });
    } catch {
      // Initial row will be retried on next write
    }
  }

  return created;
}

export async function updateSubscription(
  userId: string,
  patch: Partial<Omit<UserSubscription, "userId" | "updatedAt">>,
): Promise<UserSubscription> {
  const current = await getSubscription(userId, patch.email);
  const updated: UserSubscription = {
    ...current,
    ...patch,
    userId,
    updatedAt: new Date().toISOString(),
  };
  memorySubscriptions.set(userId, updated);

  const supabaseConfig = getSupabaseRestConfig();
  if (supabaseConfig) {
    const res = await fetch(`${supabaseConfig.url}/rest/v1/user_subscriptions`, {
      method: "POST",
      headers: {
        ...supabaseConfig.headers,
        "Content-Type": "application/json",
        Prefer: "resolution=merge-duplicates",
      },
      body: JSON.stringify({
        user_id: updated.userId,
        email: updated.email ?? null,
        canonical_email: updated.canonicalEmail ?? normalizeCanonicalEmail(updated.email),
        plan: updated.plan,
        queries_used: updated.queriesUsed,
        queries_limit: updated.queriesLimit,
        budget_used_micros: updated.budgetUsedMicros,
        budget_limit_micros: updated.budgetLimitMicros,
        stripe_customer_id: updated.stripeCustomerId,
        stripe_subscription_id: updated.stripeSubscriptionId,
        current_period_end: updated.currentPeriodEnd,
        updated_at: updated.updatedAt,
      }),
    });
    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Supabase subscription update failed (${res.status}): ${errText.slice(0, 200)}`);
    }
  }

  return updated;
}

export async function findSubscriptionByStripeCustomer(
  stripeCustomerId: string,
  stripeSubscriptionId?: string | null,
): Promise<UserSubscription | null> {
  for (const sub of memorySubscriptions.values()) {
    if (sub.stripeCustomerId === stripeCustomerId) return sub;
    if (stripeSubscriptionId && sub.stripeSubscriptionId === stripeSubscriptionId) return sub;
  }

  const supabaseConfig = getSupabaseRestConfig();
  if (supabaseConfig) {
    try {
      const filters: string[] = [];
      if (stripeCustomerId) {
        filters.push(`stripe_customer_id=eq.${encodeURIComponent(stripeCustomerId)}`);
      }
      if (stripeSubscriptionId) {
        filters.push(`stripe_subscription_id=eq.${encodeURIComponent(stripeSubscriptionId)}`);
      }
      for (const filter of filters) {
        const res = await fetch(
          `${supabaseConfig.url}/rest/v1/user_subscriptions?${filter}&select=*`,
          {
            headers: supabaseConfig.headers,
          },
        );
        if (res.ok) {
          const rows = (await res.json()) as Array<Record<string, unknown>>;
          if (rows.length > 0 && typeof rows[0].user_id === "string") {
            const sub = mapRowToSubscription(rows[0], rows[0].user_id);
            memorySubscriptions.set(sub.userId, sub);
            return sub;
          }
        }
      }
    } catch {
      // Ignore network errors
    }
  }

  return null;
}

export async function incrementQuotaUsage(
  userId: string,
  model?: string,
  usage?: TokenUsage,
): Promise<UserSubscription> {
  const costMicros = model ? calculateTokenCostMicros(model, usage) : 0;
  const supabaseConfig = getSupabaseRestConfig();

  if (supabaseConfig) {
    const res = await fetch(`${supabaseConfig.url}/rest/v1/rpc/increment_user_usage`, {
      method: "POST",
      headers: {
        ...supabaseConfig.headers,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        p_user_id: userId,
        p_budget_micros: costMicros,
      }),
    });
    if (res.ok) {
      const row = (await res.json()) as Record<string, unknown>;
      const updated = mapRowToSubscription(row, userId);
      memorySubscriptions.set(userId, updated);
      return updated;
    }
  }

  const current = await getSubscription(userId);
  return updateSubscription(userId, {
    queriesUsed: current.queriesUsed + 1,
    budgetUsedMicros: current.budgetUsedMicros + costMicros,
  });
}

export function computeUsagePercent(sub: UserSubscription): number {
  if (sub.plan === "pro") {
    if (sub.budgetUsedMicros <= 0) return 0;
    if (sub.budgetUsedMicros >= sub.budgetLimitMicros) return 100;
    return Math.min(99, Math.max(1, Math.round((sub.budgetUsedMicros / Math.max(1, sub.budgetLimitMicros)) * 100)));
  }
  if (sub.queriesUsed <= 0) return 0;
  if (sub.queriesUsed >= sub.queriesLimit) return 100;
  return Math.min(99, Math.max(1, Math.round((sub.queriesUsed / Math.max(1, sub.queriesLimit)) * 100)));
}

/**
 * Lists user subscription & usage rows for the private owner `/stats` dashboard.
 */
export async function listSubscriptionsForStats(limit = 200): Promise<UserSubscription[]> {
  const safeLimit = Math.max(1, Math.min(1000, Math.floor(limit)));
  const supabaseConfig = getSupabaseRestConfig();
  if (supabaseConfig) {
    try {
      const res = await fetch(
        `${supabaseConfig.url}/rest/v1/user_subscriptions?select=*&order=updated_at.desc&limit=${safeLimit}`,
        { headers: supabaseConfig.headers },
      );
      if (res.ok) {
        const rows = (await res.json()) as Array<Record<string, unknown>>;
        return rows.map((row) =>
          mapRowToSubscription(row, typeof row.user_id === "string" ? row.user_id : ""),
        );
      }
    } catch {
      // Fall back to in-memory store below
    }
  }

  return Array.from(memorySubscriptions.values())
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, safeLimit);
}
