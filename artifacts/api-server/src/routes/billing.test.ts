import crypto from "node:crypto";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import app from "../app";
import {
  FREE_MODEL,
  FREE_QUERY_LIMIT,
  PRO_BACKUP_MICROS,
  PRO_BUDGET_LIMIT_MICROS,
  PRO_QUERY_LIMIT,
  normalizeCanonicalEmail,
  resetBillingStoreForTests,
  updateSubscription,
} from "../lib/billing";

let server: Server;
let baseUrl: string;
const realFetch = globalThis.fetch;

beforeAll(async () => {
  server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => {
  server.close();
});

beforeEach(() => {
  resetBillingStoreForTests();
  delete process.env.GEMINI_API_KEY;
  delete process.env.OPENAI_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;
  delete process.env.STRIPE_SECRET_KEY;
  delete process.env.STRIPE_PRO_PRICE_ID;
  delete process.env.STRIPE_WEBHOOK_SECRET;
  delete process.env.SUPABASE_JWT_SECRET;
});

afterEach(() => {
  vi.restoreAllMocks();
});

function mockProvider(payload: unknown, status = 200) {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = String(input);
    if (url.startsWith(baseUrl)) return realFetch(input, init);
    return status === 200 ? Response.json(payload) : new Response(JSON.stringify(payload), { status });
  });
}

function createSignedJwt(payload: Record<string, unknown>, secret: string): string {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = crypto.createHmac("sha256", secret).update(`${header}.${body}`).digest("base64url");
  return `${header}.${body}.${signature}`;
}

function signStripeWebhook(rawBody: string, secret: string, timestamp = Math.floor(Date.now() / 1000)): string {
  const sig = crypto.createHmac("sha256", secret).update(`${timestamp}.${rawBody}`, "utf8").digest("hex");
  return `t=${timestamp},v1=${sig}`;
}

describe("Billing & Subscription Quota Pipeline", () => {
  it("returns unauthenticated Free tier defaults when no token is provided", async () => {
    const res = await realFetch(`${baseUrl}/api/billing/status`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({
      authenticated: false,
      plan: "free",
      queriesUsed: 0,
      queriesLimit: FREE_QUERY_LIMIT,
      remaining: FREE_QUERY_LIMIT,
    });
  });

  it("authenticates users via signed JWT and tracks Free tier server-key usage", async () => {
    process.env.SUPABASE_JWT_SECRET = "super-secret-jwt-key";
    process.env.GEMINI_API_KEY = "server-gemini-key";

    const token = createSignedJwt(
      {
        sub: "user-jwt-123",
        email: "student@example.edu",
        exp: Math.floor(Date.now() / 1000) + 3600,
      },
      "super-secret-jwt-key",
    );

    mockProvider({
      candidates: [
        {
          content: {
            parts: [
              {
                text: JSON.stringify({
                  title: "Binary Search",
                  answerMarkdown: "Halves the search space.",
                  terms: [],
                  sourceRefs: [],
                }),
              },
            ],
          },
        },
      ],
    });

    const explainRes = await realFetch(`${baseUrl}/api/study/explain`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        prompt: "Explain binary search",
        sources: [],
        model: FREE_MODEL,
      }),
    });

    const explainBody = (await explainRes.json()) as { title: string };
    expect(explainBody.title).toBe("Binary Search");

    const statusRes = await realFetch(`${baseUrl}/api/billing/status`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const statusBody = await statusRes.json();
    expect(statusBody).toMatchObject({
      authenticated: true,
      userId: "user-jwt-123",
      email: "student@example.edu",
      plan: "free",
      queriesUsed: 1,
      queriesLimit: FREE_QUERY_LIMIT,
      remaining: FREE_QUERY_LIMIT - 1,
    });
  });

  it("does not deduct quota when an upstream LLM call fails", async () => {
    process.env.GEMINI_API_KEY = "server-gemini-key";
    mockProvider({ error: "upstream error" }, 500);

    const authHeader = { Authorization: "Bearer test-user:user-fail-check:fail@test.com" };
    const explainRes = await realFetch(`${baseUrl}/api/study/explain`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeader },
      body: JSON.stringify({ prompt: "What is a heap?", sources: [], model: FREE_MODEL }),
    });

    expect(explainRes.status).toBe(500);

    const statusRes = await realFetch(`${baseUrl}/api/billing/status`, { headers: authHeader });
    const statusBody = (await statusRes.json()) as { queriesUsed: number };
    expect(statusBody.queriesUsed).toBe(0);
  });

  it("does not deduct quota for a reply with no answer in it", async () => {
    process.env.GEMINI_API_KEY = "server-gemini-key";
    mockProvider({ candidates: [{ content: { parts: [{ text: JSON.stringify({ title: "Heaps" }) }] } }] });
    const headers = { "Content-Type": "application/json", Authorization: "Bearer test-user:user-empty:empty@test.com" };
    const reply = await realFetch(`${baseUrl}/api/study/explain`, {
      method: "POST",
      headers,
      body: JSON.stringify({ prompt: "What is a heap?", sources: [], model: FREE_MODEL }),
    });
    expect(reply.ok).toBe(false);
    const status = (await (await realFetch(`${baseUrl}/api/billing/status`, { headers })).json()) as { queriesUsed: number };
    expect(status.queriesUsed).toBe(0);
  });

  it("answers only as many questions as are left when several are asked at once", async () => {
    process.env.GEMINI_API_KEY = "server-gemini-key";
    mockProvider({ candidates: [{ content: { parts: [{ text: JSON.stringify({ title: "Heaps", answerMarkdown: "A heap is a tree." }) }] } }] });
    const userId = "user-parallel";
    const headers = { "Content-Type": "application/json", Authorization: `Bearer test-user:${userId}:parallel@test.com` };
    await updateSubscription(userId, { queriesUsed: FREE_QUERY_LIMIT - 2, queriesLimit: FREE_QUERY_LIMIT });
    const ask = () =>
      realFetch(`${baseUrl}/api/study/explain`, {
        method: "POST",
        headers,
        body: JSON.stringify({ prompt: "What is a heap?", sources: [], model: FREE_MODEL }),
      });

    const statuses = (await Promise.all([ask(), ask(), ask(), ask(), ask()])).map((response) => response.status);
    expect(statuses.sort()).toEqual([200, 200, 402, 402, 402]);
  });

  it("counts Pro questions in progress toward the monthly budget", async () => {
    process.env.GEMINI_API_KEY = "server-gemini-key";
    const reply = { candidates: [{ content: { parts: [{ text: JSON.stringify({ title: "Heaps", answerMarkdown: "A heap is a tree." }) }] } }] };
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
      // Long enough for the others to arrive while this one is being answered
      await new Promise((resolve) => setTimeout(resolve, 300));
      return Response.json(reply);
    });
    const userId = "user-pro-parallel";
    // Room for one full question and a bit
    await updateSubscription(userId, { plan: "pro", budgetLimitMicros: 1_000_000, budgetUsedMicros: 1_000_000 - 100_000 });
    const ask = () =>
      realFetch(`${baseUrl}/api/study/explain`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer test-user:${userId}:pro@test.com` },
        body: JSON.stringify({ prompt: "What is a heap?", sources: [], model: "gemini-helium" }),
      });

    const statuses = (await Promise.all([ask(), ask(), ask(), ask()])).map((response) => response.status);
    expect(statuses.sort()).toEqual([200, 200, 402, 402]);
  });

  it("keeps Helium for Pro, and still transcribes speech for free users", async () => {
    process.env.GEMINI_API_KEY = "server-gemini-key";
    mockProvider({ candidates: [{ content: { parts: [{ text: "what is a heap" }] } }] });
    const headers = { "Content-Type": "application/json", Authorization: "Bearer test-user:user-free-voice:voice@test.com" };
    const post = (path: string, body: object) => realFetch(`${baseUrl}/api/study/${path}`, { method: "POST", headers, body: JSON.stringify(body) });

    const helium = await post("explain", { prompt: "What is a heap?", sources: [], model: "gemini-helium" });
    expect(helium.status).toBe(402);
    expect(((await helium.json()) as { code: string }).code).toBe("pro_model_required");
    const voice = await post("voice/transcribe", { audio: "QUJD", mimeType: "audio/wav", model: FREE_MODEL });
    expect(await voice.json()).toEqual({ text: "what is a heap" });
  });

  it("moves Pro to the free model once its budget is spent, for a limited amount more", async () => {
    process.env.GEMINI_API_KEY = "server-gemini-key";
    mockProvider({ candidates: [{ content: { parts: [{ text: JSON.stringify({ title: "Heaps", answerMarkdown: "A heap is a tree." }) }] } }] });
    const userId = "user-pro-backup";
    const headers = { "Content-Type": "application/json", Authorization: `Bearer test-user:${userId}:backup@test.com` };
    const ask = (model: string) =>
      realFetch(`${baseUrl}/api/study/explain`, { method: "POST", headers, body: JSON.stringify({ prompt: "What is a heap?", sources: [], model }) });
    const onBackup = async () => ((await (await realFetch(`${baseUrl}/api/billing/status`, { headers })).json()) as { onBackup: boolean }).onBackup;

    await updateSubscription(userId, { plan: "pro", budgetUsedMicros: PRO_BUDGET_LIMIT_MICROS - 1 });
    expect(await onBackup()).toBe(false);

    await updateSubscription(userId, { budgetUsedMicros: PRO_BUDGET_LIMIT_MICROS });
    expect(await onBackup()).toBe(true);
    const helium = await ask("gemini-helium");
    expect(helium.status).toBe(402);
    expect(((await helium.json()) as { code: string }).code).toBe("pro_backup");
    expect((await ask(FREE_MODEL)).status).toBe(200);

    await updateSubscription(userId, { budgetUsedMicros: PRO_BUDGET_LIMIT_MICROS + PRO_BACKUP_MICROS });
    expect(await onBackup()).toBe(false);
    expect((await ask(FREE_MODEL)).status).toBe(402);
  });

  it("gates Pro-only models on the Free tier unless a BYOK key is provided", async () => {
    process.env.OPENAI_API_KEY = "server-openai-key";
    const authHeader = { Authorization: "Bearer test-user:user-free-gate:free@test.com" };

    // 1. Free user without BYOK tries to use gpt-6-luna -> gated
    const gatedRes = await realFetch(`${baseUrl}/api/study/explain`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeader },
      body: JSON.stringify({ prompt: "Explain dynamic programming", sources: [], model: "gpt-6-luna" }),
    });
    const gatedBody = (await gatedRes.json()) as { title: string; error: string };
    expect(gatedBody.title).toBe("Pro Plan or API Key Required");
    expect(gatedBody.error).toContain("Plan & Usage");
    expect(gatedBody.error).toContain("API Key Settings");

    // 2. Same Free user supplies their own x-openai-api-key (BYOK) -> allowed with 0 quota used
    mockProvider({
      choices: [
        {
          message: {
            content: JSON.stringify({
              title: "Dynamic Programming",
              answerMarkdown: "Optimal substructure.",
              terms: [],
              sourceRefs: [],
            }),
          },
        },
      ],
    });

    const byokRes = await realFetch(`${baseUrl}/api/study/explain`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...authHeader,
        "x-openai-api-key": "sk-user-personal-key",
      },
      body: JSON.stringify({ prompt: "Explain dynamic programming", sources: [], model: "gpt-6-luna" }),
    });
    const byokBody = (await byokRes.json()) as { title: string };
    expect(byokBody.title).toBe("Dynamic Programming");

    const statusRes = await realFetch(`${baseUrl}/api/billing/status`, { headers: authHeader });
    const statusBody = (await statusRes.json()) as { queriesUsed: number };
    expect(statusBody.queriesUsed).toBe(0);
  });

  it("enforces the 15-question Free limit and unlocks 250 questions across all models on upgrade", async () => {
    process.env.GEMINI_API_KEY = "server-gemini-key";
    process.env.OPENAI_API_KEY = "server-openai-key";
    const userId = "user-limit-test";
    const authHeader = { Authorization: `Bearer test-user:${userId}:limit@test.com` };

    // Set user at 15/15 used
    await updateSubscription(userId, { queriesUsed: FREE_QUERY_LIMIT, queriesLimit: FREE_QUERY_LIMIT });

    const limitRes = await realFetch(`${baseUrl}/api/study/explain`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeader },
      body: JSON.stringify({ prompt: "16th question", sources: [], model: FREE_MODEL }),
    });
    const limitBody = (await limitRes.json()) as { title: string; error: string };
    expect(limitBody.title).toBe("Free Limit Reached");
    expect(limitBody.error).toContain("Plan & Usage");

    // Upgrade via Demo Checkout (when Stripe env vars are not set)
    const checkoutRes = await realFetch(`${baseUrl}/api/billing/checkout`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeader },
      body: JSON.stringify({}),
    });
    expect(checkoutRes.status).toBe(200);
    const checkoutBody = (await checkoutRes.json()) as { mode: string; subscription: { plan: string; queriesLimit: number } };
    expect(checkoutBody.mode).toBe("demo");
    expect(checkoutBody.subscription.plan).toBe("pro");
    expect(checkoutBody.subscription.queriesLimit).toBe(PRO_QUERY_LIMIT);

    // Pro user can now use OpenAI server key and token cost is tracked against the monthly pool
    mockProvider({
      choices: [
        {
          message: {
            content: JSON.stringify({
              title: "Pro Answer",
              answerMarkdown: "Unlocked via Pro plan.",
              terms: [],
              sourceRefs: [],
            }),
          },
        },
      ],
      usage: {
        prompt_tokens: 2000,
        completion_tokens: 1000,
      },
    });

    const proExplainRes = await realFetch(`${baseUrl}/api/study/explain`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeader },
      body: JSON.stringify({ prompt: "Pro question", sources: [], model: "gpt-6-luna" }),
    });
    const proExplainBody = (await proExplainRes.json()) as { title: string };
    expect(proExplainBody.title).toBe("Pro Answer");

    const proStatusRes = await realFetch(`${baseUrl}/api/billing/status`, { headers: authHeader });
    const proStatusBody = (await proStatusRes.json()) as {
      budgetUsedMicros: number;
      budgetLimitMicros: number;
      usagePercent: number;
    };
    // gpt-6-luna: 2000 * $0.10/1M + 1000 * $0.50/1M = 200 + 500 = 700 micro-dollars ($0.0007)
    expect(proStatusBody.budgetUsedMicros).toBe(700);
    expect(proStatusBody.budgetLimitMicros).toBe(PRO_BUDGET_LIMIT_MICROS);
    expect(proStatusBody.usagePercent).toBe(1);

    // Exhaust the Pro budget and its backup, and verify it blocks further server-key requests
    await updateSubscription(userId, { budgetUsedMicros: PRO_BUDGET_LIMIT_MICROS + PRO_BACKUP_MICROS });
    const proCapRes = await realFetch(`${baseUrl}/api/study/explain`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeader },
      body: JSON.stringify({ prompt: "Over budget", sources: [], model: "gpt-6-luna" }),
    });
    const proCapBody = (await proCapRes.json()) as { title: string; error: string };
    expect(proCapBody.title).toBe("Monthly Pro Limit Reached");
    expect(proCapBody.error).toContain("100%");
  });

  it("verifies Stripe webhook HMAC-SHA256 signatures, blocks replays/tampering, and processes events idempotently", async () => {
    const webhookSecret = "whsec_test_secret_12345";
    process.env.STRIPE_WEBHOOK_SECRET = webhookSecret;

    const eventPayload = {
      id: "evt_checkout_001",
      type: "checkout.session.completed",
      data: {
        object: {
          client_reference_id: "user-stripe-99",
          customer: "cus_stripe_99",
          subscription: "sub_stripe_99",
        },
      },
    };
    const rawBody = JSON.stringify(eventPayload);

    // 1. Tampered signature is rejected with 400
    const badRes = await realFetch(`${baseUrl}/api/billing/webhook`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "stripe-signature": "t=1700000000,v1=deadbeef",
      },
      body: rawBody,
    });
    expect(badRes.status).toBe(400);

    // 2. Expired timestamp (> 5 min old) is rejected with 400
    const oldTimestamp = Math.floor(Date.now() / 1000) - 600;
    const expiredSig = signStripeWebhook(rawBody, webhookSecret, oldTimestamp);
    const expiredRes = await realFetch(`${baseUrl}/api/billing/webhook`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "stripe-signature": expiredSig,
      },
      body: rawBody,
    });
    expect(expiredRes.status).toBe(400);

    // 3. Valid signature upgrades user to Pro
    const validSig = signStripeWebhook(rawBody, webhookSecret);
    const validRes = await realFetch(`${baseUrl}/api/billing/webhook`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "stripe-signature": validSig,
      },
      body: rawBody,
    });
    expect(validRes.status).toBe(200);
    expect(await validRes.json()).toEqual({ received: true, processed: true, duplicate: false });

    const statusRes = await realFetch(`${baseUrl}/api/billing/status`, {
      headers: { Authorization: "Bearer test-user:user-stripe-99" },
    });
    const statusBody = await statusRes.json();
    expect(statusBody).toMatchObject({
      plan: "pro",
      queriesLimit: PRO_QUERY_LIMIT,
    });

    // 4. Duplicate webhook delivery with same event ID is ignored idempotently
    const dupRes = await realFetch(`${baseUrl}/api/billing/webhook`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "stripe-signature": validSig,
      },
      body: rawBody,
    });
    expect(dupRes.status).toBe(200);
    expect(await dupRes.json()).toEqual({ received: true, processed: false, duplicate: true });

    // 5. Subscription deletion webhook downgrades user back to Free
    const deleteEvent = {
      id: "evt_sub_deleted_002",
      type: "customer.subscription.deleted",
      data: {
        object: {
          id: "sub_stripe_99",
          customer: "cus_stripe_99",
        },
      },
    };
    const deleteRaw = JSON.stringify(deleteEvent);
    const deleteRes = await realFetch(`${baseUrl}/api/billing/webhook`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "stripe-signature": signStripeWebhook(deleteRaw, webhookSecret),
      },
      body: deleteRaw,
    });
    expect(deleteRes.status).toBe(200);

    const afterDeleteStatus = await realFetch(`${baseUrl}/api/billing/status`, {
      headers: { Authorization: "Bearer test-user:user-stripe-99" },
    });
    expect(await afterDeleteStatus.json()).toMatchObject({
      plan: "free",
      queriesLimit: FREE_QUERY_LIMIT,
    });
  });

  describe("after paying", () => {
    const secret = "whsec_after_paying";
    const auth = { Authorization: "Bearer test-user:buyer", "Content-Type": "application/json" };
    const periodEnd = 1_900_000_000;
    const subscription = { id: "sub_1", status: "active", items: { data: [{ current_period_end: periodEnd }] } };
    let stripeSubscription: Record<string, unknown>;
    let eventCount = 0;

    beforeEach(() => {
      process.env.STRIPE_SECRET_KEY = "sk_test_x";
      process.env.STRIPE_WEBHOOK_SECRET = secret;
      stripeSubscription = subscription;
      vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
        const url = String(input);
        if (url.includes("/checkout/sessions/")) {
          return Response.json({
            id: "cs_1", client_reference_id: "buyer", payment_status: "paid", customer: "cus_1", subscription: stripeSubscription,
          });
        }
        if (url.endsWith("/charges/ch_1")) return Response.json({ id: "ch_1", customer: "cus_1" });
        return new Response("{}", { status: 404 });
      });
    });

    const verify = async () => {
      const res = await realFetch(`${baseUrl}/api/billing/verify-session`, {
        method: "POST", headers: auth, body: JSON.stringify({ sessionId: "cs_1" }),
      });
      return (await res.json()) as { verified: boolean };
    };
    const send = async (type: string, object: Record<string, unknown>, previous_attributes?: Record<string, unknown>) => {
      const body = JSON.stringify({ id: `evt_after_${++eventCount}`, type, data: { object, previous_attributes } });
      return realFetch(`${baseUrl}/api/billing/webhook`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "stripe-signature": signStripeWebhook(body, secret) },
        body,
      });
    };
    const status = async () => (await realFetch(`${baseUrl}/api/billing/status`, { headers: auth })).json();

    it("counts a checkout once, however often it is sent", async () => {
      expect((await verify()).verified).toBe(true);
      expect(await status()).toMatchObject({ plan: "pro", currentPeriodEnd: new Date(periodEnd * 1000).toISOString() });

      await updateSubscription("buyer", { budgetUsedMicros: 4_000_000 });
      expect((await verify()).verified).toBe(true);
      expect(await status()).toMatchObject({ plan: "pro", budgetUsedMicros: 4_000_000 });
    });

    it("gives nothing for a checkout whose subscription has been cancelled", async () => {
      await verify();
      await send("customer.subscription.deleted", { id: "sub_1", customer: "cus_1" });
      stripeSubscription = { ...subscription, status: "canceled" };
      expect((await verify()).verified).toBe(false);
      expect(await status()).toMatchObject({ plan: "free" });
    });

    it.each(["charge.dispute.created", "radar.early_fraud_warning.created"])("ends Pro on %s, and later edits don't bring it back", async (type) => {
      await verify();
      expect((await send(type, { id: "x_1", charge: "ch_1" })).status).toBe(200);
      expect(await status()).toMatchObject({ plan: "free" });

      await send("customer.subscription.updated", { ...subscription, customer: "cus_1" }, { cancel_at_period_end: false });
      expect((await verify()).verified).toBe(false);
      expect(await status()).toMatchObject({ plan: "free" });
    });

    it("brings Pro back when a refunded customer pays for another month", async () => {
      await verify();
      await updateSubscription("buyer", { budgetUsedMicros: 4_000_000 });
      await send("charge.refunded", { id: "ch_1", customer: "cus_1" });
      await send("customer.subscription.updated", { ...subscription, customer: "cus_1" }, { current_period_end: periodEnd - 86400 });
      expect(await status()).toMatchObject({ plan: "free" });

      const renewal = { customer: "cus_1", subscription: "sub_1", billing_reason: "subscription_cycle" };
      await send("invoice.paid", { ...renewal, amount_paid: 0 });
      expect(await status()).toMatchObject({ plan: "free" });

      await send("invoice.paid", { ...renewal, amount_paid: 800 });
      expect(await status()).toMatchObject({ plan: "pro", queriesLimit: PRO_QUERY_LIMIT, budgetUsedMicros: 0 });
    });

    it("doesn't bring Pro back for a renewal that arrives after the subscription ended", async () => {
      await verify();
      await send("customer.subscription.deleted", { id: "sub_1", customer: "cus_1" });
      await send("invoice.paid", { customer: "cus_1", subscription: "sub_1", billing_reason: "subscription_cycle", amount_paid: 800 });
      expect(await status()).toMatchObject({ plan: "free" });
    });

    it("brings Pro back when a late payment goes through, and moves the renewal date", async () => {
      await verify();
      await send("customer.subscription.updated", { ...subscription, status: "past_due", customer: "cus_1" }, { status: "active" });
      expect(await status()).toMatchObject({ plan: "free" });

      const later = { data: [{ current_period_end: periodEnd + 86400 }] };
      await send("customer.subscription.updated", { ...subscription, items: later, customer: "cus_1" }, { status: "past_due" });
      expect(await status()).toMatchObject({ plan: "pro", currentPeriodEnd: new Date((periodEnd + 86400) * 1000).toISOString() });
    });
  });

  it("strips +aliases and Gmail dots to prevent farming extra free allowances", async () => {
    expect(normalizeCanonicalEmail("St.Udent+1@gmail.com")).toBe("student@gmail.com");
    expect(normalizeCanonicalEmail("user+promo@outlook.com")).toBe("user@outlook.com");

    const firstRes = await realFetch(`${baseUrl}/api/billing/status`, {
      headers: { Authorization: "Bearer test-user:user-orig-1:St.Udent@gmail.com" },
    });
    const firstBody = (await firstRes.json()) as { queriesLimit: number; remaining: number };
    expect(firstBody.queriesLimit).toBe(FREE_QUERY_LIMIT);
    expect(firstBody.remaining).toBe(FREE_QUERY_LIMIT);

    // Second account using +alias and dot variant of the same Gmail inbox gets 0 free allowance
    const aliasRes = await realFetch(`${baseUrl}/api/billing/status`, {
      headers: { Authorization: "Bearer test-user:user-alias-2:student+free2@gmail.com" },
    });
    const aliasBody = (await aliasRes.json()) as { queriesLimit: number; remaining: number };
    expect(aliasBody.queriesLimit).toBe(0);
    expect(aliasBody.remaining).toBe(0);
  });

  it("fails closed on unverified JWTs when SUPABASE_JWT_SECRET and Supabase Auth are unset", async () => {
    const forgedToken = createSignedJwt(
      { sub: "forged-user", exp: Math.floor(Date.now() / 1000) + 3600 },
      "wrong-or-missing-secret",
    );

    const res = await realFetch(`${baseUrl}/api/billing/status`, {
      headers: { Authorization: `Bearer ${forgedToken}` },
    });
    const body = (await res.json()) as { authenticated: boolean; userId: string | null };
    expect(body.authenticated).toBe(false);
    expect(body.userId).toBeNull();
  });

  it("blocks demo checkout in production when Stripe is unconfigured and resets budget on re-subscribe", async () => {
    const userId = "user-resub-1";
    const authHeader = { Authorization: `Bearer test-user:${userId}:resub@test.com` };

    // Exhaust Pro budget, then downgrade
    await updateSubscription(userId, {
      plan: "free",
      queriesUsed: 15,
      budgetUsedMicros: PRO_BUDGET_LIMIT_MICROS,
    });

    // Re-subscribe in dev demo mode -> resets budgetUsedMicros and queriesUsed to 0
    const demoRes = await realFetch(`${baseUrl}/api/billing/checkout`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeader },
      body: JSON.stringify({}),
    });
    expect(demoRes.status).toBe(200);
    const demoBody = (await demoRes.json()) as {
      subscription: { plan: string; queriesUsed: number; budgetUsedMicros: number };
    };
    expect(demoBody.subscription.plan).toBe("pro");
    expect(demoBody.subscription.queriesUsed).toBe(0);
    expect(demoBody.subscription.budgetUsedMicros).toBe(0);

    // Production guard: missing Stripe env vars returns 503 instead of upgrading for free
    const prevEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    try {
      const prodRes = await realFetch(`${baseUrl}/api/billing/checkout`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${createSignedJwt({ sub: "prod-user", exp: Math.floor(Date.now() / 1000) + 3600 }, "s")}`,
        },
        body: JSON.stringify({}),
      });
      // Unverified JWT fails closed with 401; with valid JWT in production without Stripe -> 503
      expect(prodRes.status).toBe(401);

      process.env.SUPABASE_JWT_SECRET = "s";
      const prodAuthRes = await realFetch(`${baseUrl}/api/billing/checkout`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${createSignedJwt({ sub: "prod-user", exp: Math.floor(Date.now() / 1000) + 3600 }, "s")}`,
        },
        body: JSON.stringify({}),
      });
      expect(prodAuthRes.status).toBe(503);
    } finally {
      process.env.NODE_ENV = prevEnv;
    }
  });
});
