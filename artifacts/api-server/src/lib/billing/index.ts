import { verifiedTokenCache } from "./auth";
import { processedWebhookEvents } from "./stripe-webhook";
import { memorySubscriptions } from "./subscriptions";

export * from "./access";
export { resolveAuthenticatedUser, type AuthenticatedUser } from "./auth";
export * from "./plans";
export {
  isActiveSubscription,
  processStripeWebhookEvent,
  subscriptionPeriodEnd,
  verifyStripeWebhookSignature,
  type StripeWebhookEvent,
} from "./stripe-webhook";
export {
  computeUsagePercent,
  findSubscriptionByStripeCustomer,
  getSubscription,
  getSupabaseRestConfig,
  incrementQuotaUsage,
  listSubscriptionsForStats,
  normalizeCanonicalEmail,
  updateSubscription,
  type UserSubscription,
} from "./subscriptions";

export function resetBillingStoreForTests(): void {
  memorySubscriptions.clear();
  processedWebhookEvents.clear();
  verifiedTokenCache.clear();
}
