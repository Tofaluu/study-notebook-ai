import crypto from "node:crypto";
import { FREE_QUERY_LIMIT, PRO_QUERY_LIMIT, PRO_BUDGET_LIMIT_MICROS } from "./plans";
import { getSupabaseRestConfig, getSubscription, updateSubscription, findSubscriptionByStripeCustomer } from "./subscriptions";

export const processedWebhookEvents = new Set<string>();

/**
 * Verifies a Stripe webhook `Stripe-Signature` header (`t=...,v1=...`) using HMAC-SHA256
 * and timing-safe comparison, rejecting payloads outside the replay tolerance window.
 */
export function verifyStripeWebhookSignature(
  rawBody: string,
  signatureHeader: string | undefined,
  webhookSecret: string,
  toleranceSeconds = 300,
): boolean {
  if (!signatureHeader || !webhookSecret) return false;

  const parts = signatureHeader.split(",").map((part) => part.trim());
  const timestampPart = parts.find((part) => part.startsWith("t="));
  const v1Signatures = parts
    .filter((part) => part.startsWith("v1="))
    .map((part) => part.slice(3))
    .filter(Boolean);

  if (!timestampPart || v1Signatures.length === 0) return false;

  const timestamp = Number(timestampPart.slice(2));
  if (!Number.isFinite(timestamp) || timestamp <= 0) return false;

  const nowSeconds = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSeconds - timestamp) > toleranceSeconds) {
    return false;
  }

  const signedPayload = `${timestamp}.${rawBody}`;
  const expectedHex = crypto
    .createHmac("sha256", webhookSecret)
    .update(signedPayload, "utf8")
    .digest("hex");
  const expectedBuf = Buffer.from(expectedHex, "utf8");

  return v1Signatures.some((sig) => {
    const actualBuf = Buffer.from(sig, "utf8");
    return expectedBuf.length === actualBuf.length && crypto.timingSafeEqual(expectedBuf, actualBuf);
  });
}

export interface StripeWebhookEvent {
  id: string;
  type: string;
  data: {
    object: Record<string, any>;
  };
}

async function hasProcessedWebhookEvent(eventId: string): Promise<boolean> {
  if (processedWebhookEvents.has(eventId)) return true;

  const supabaseConfig = getSupabaseRestConfig();
  if (supabaseConfig) {
    try {
      const res = await fetch(
        `${supabaseConfig.url}/rest/v1/stripe_webhook_events?event_id=eq.${encodeURIComponent(eventId)}&select=event_id&limit=1`,
        { headers: supabaseConfig.headers },
      );
      if (res.ok) {
        const rows = (await res.json()) as Array<Record<string, unknown>>;
        if (rows.length > 0) {
          processedWebhookEvents.add(eventId);
          return true;
        }
      }
    } catch {
      // Fall back to in-memory set if transient error
    }
  }
  return false;
}

async function recordProcessedWebhookEvent(eventId: string, eventType: string): Promise<void> {
  processedWebhookEvents.add(eventId);
  const supabaseConfig = getSupabaseRestConfig();
  if (supabaseConfig) {
    const res = await fetch(`${supabaseConfig.url}/rest/v1/stripe_webhook_events`, {
      method: "POST",
      headers: {
        ...supabaseConfig.headers,
        "Content-Type": "application/json",
        Prefer: "resolution=ignore-duplicates",
      },
      body: JSON.stringify({
        event_id: eventId,
        event_type: eventType,
      }),
    });
    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Failed to record webhook event (${res.status}): ${errText.slice(0, 200)}`);
    }
  }
}

/**
 * Processes verified Stripe webhook events idempotently.
 */
export async function processStripeWebhookEvent(
  event: StripeWebhookEvent,
): Promise<{ processed: boolean; duplicate: boolean }> {
  if (!event?.id || !event?.type) {
    throw new Error("Invalid Stripe event payload");
  }

  if (await hasProcessedWebhookEvent(event.id)) {
    return { processed: false, duplicate: true };
  }

  const obj = event.data?.object ?? {};

  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded": {
      // Gate fulfillment on payment_status when present (async payment methods may complete as "unpaid" first)
      if (event.type === "checkout.session.completed" && obj.payment_status === "unpaid") {
        break;
      }
      const userId =
        (typeof obj.client_reference_id === "string" && obj.client_reference_id) ||
        (typeof obj.metadata?.userId === "string" && obj.metadata.userId);
      if (userId) {
        const periodEnd = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
        await updateSubscription(userId, {
          plan: "pro",
          queriesUsed: 0,
          queriesLimit: PRO_QUERY_LIMIT,
          budgetUsedMicros: 0,
          budgetLimitMicros: PRO_BUDGET_LIMIT_MICROS,
          stripeCustomerId: typeof obj.customer === "string" ? obj.customer : null,
          stripeSubscriptionId: typeof obj.subscription === "string" ? obj.subscription : null,
          currentPeriodEnd: periodEnd,
        });
      }
      break;
    }

    case "customer.subscription.created":
    case "customer.subscription.updated": {
      const customerId = typeof obj.customer === "string" ? obj.customer : "";
      const subscriptionId = typeof obj.id === "string" ? obj.id : null;
      const userIdFromMeta = typeof obj.metadata?.userId === "string" ? obj.metadata.userId : null;
      // Resolve via Stripe object graph (customer/subscription) first, metadata as explicit fallback
      const target =
        (customerId ? await findSubscriptionByStripeCustomer(customerId, subscriptionId) : null) ??
        (userIdFromMeta ? await getSubscription(userIdFromMeta) : null);

      if (target) {
        const status = typeof obj.status === "string" ? obj.status : "";
        const isActive = status === "active" || status === "trialing";
        const currentPeriodEnd =
          typeof obj.current_period_end === "number"
            ? new Date(obj.current_period_end * 1000).toISOString()
            : target.currentPeriodEnd;

        await updateSubscription(target.userId, {
          plan: isActive ? "pro" : "free",
          queriesLimit: isActive ? PRO_QUERY_LIMIT : FREE_QUERY_LIMIT,
          stripeCustomerId: customerId || target.stripeCustomerId,
          stripeSubscriptionId: subscriptionId ?? target.stripeSubscriptionId,
          currentPeriodEnd,
        });
      }
      break;
    }

    case "customer.subscription.deleted": {
      const customerId = typeof obj.customer === "string" ? obj.customer : "";
      const subscriptionId = typeof obj.id === "string" ? obj.id : null;
      const userIdFromMeta = typeof obj.metadata?.userId === "string" ? obj.metadata.userId : null;
      const target =
        (customerId ? await findSubscriptionByStripeCustomer(customerId, subscriptionId) : null) ??
        (userIdFromMeta ? await getSubscription(userIdFromMeta) : null);

      if (target) {
        await updateSubscription(target.userId, {
          plan: "free",
          queriesLimit: FREE_QUERY_LIMIT,
          stripeSubscriptionId: null,
          currentPeriodEnd: null,
        });
      }
      break;
    }

    case "invoice.paid":
    case "invoice.payment_succeeded": {
      const customerId = typeof obj.customer === "string" ? obj.customer : "";
      const subscriptionId = typeof obj.subscription === "string" ? obj.subscription : null;
      if (customerId) {
        const target = await findSubscriptionByStripeCustomer(customerId, subscriptionId);
        if (target && target.plan === "pro") {
          await updateSubscription(target.userId, {
            queriesUsed: 0,
            queriesLimit: PRO_QUERY_LIMIT,
            budgetUsedMicros: 0,
            budgetLimitMicros: PRO_BUDGET_LIMIT_MICROS,
          });
        }
      }
      break;
    }

    case "invoice.payment_failed":
    case "charge.dispute.created":
    case "charge.refunded":
    case "radar.early_fraud_warning.created": {
      const customerId = typeof obj.customer === "string" ? obj.customer : "";
      const subscriptionId = typeof obj.subscription === "string" ? obj.subscription : null;
      if (customerId) {
        const target = await findSubscriptionByStripeCustomer(customerId, subscriptionId);
        if (target) {
          await updateSubscription(target.userId, {
            plan: "free",
            queriesLimit: FREE_QUERY_LIMIT,
          });
        }
      }
      break;
    }
  }

  await recordProcessedWebhookEvent(event.id, event.type);
  return { processed: true, duplicate: false };
}
