import { anthropic } from "./anthropic";
import { gemini } from "./gemini";
import { openai } from "./openai";
import { throwIfRefused } from "./provider-error";
import type { ProviderAdapter, StructuredRequest, TokenUsage } from "./types";

export const DEFAULT_MODEL = "gemini-helium";

/**
 * Open tabs keep asking for these after an update. The two Flash models were free, so they go to the free one.
 * Can be removed once nobody has the older site open.
 */
const RETIRED_MODELS: Record<string, string> = {
  "gemini-3.1-flash-lite": "gemini-3.5-flash-lite",
  "gemini-3.8-flash": "gemini-3.5-flash-lite",
  "gemini-3.1-pro-preview": "gemini-helium",
};

export const currentModel = (model: string): string => RETIRED_MODELS[model] ?? model;

const REQUEST_TIMEOUT_MS = 90_000;

export function resolveProvider(model: string = DEFAULT_MODEL): ProviderAdapter {
  if (model.startsWith("gpt-")) return openai;
  if (model.startsWith("claude-")) return anthropic;
  return gemini;
}

export function estimateUsage(prompt: string, reply: string): TokenUsage {
  return {
    inputTokens: Math.max(250, Math.ceil(prompt.length / 4)),
    outputTokens: Math.max(250, Math.ceil(reply.length / 4)),
  };
}

/**
 * Sends one structured-output request to whichever provider serves `model`
 * and returns the parsed JSON. Provider-specific details live in the adapters.
 */
export async function generateStructured(
  request: StructuredRequest,
  fetchImpl: typeof fetch = fetch,
): Promise<unknown> {
  const provider = resolveProvider(request.model);
  const { url, headers, body } = provider.buildRequest(request);

  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  const response = await fetchImpl(url, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
    signal: request.signal ? AbortSignal.any([timeout, request.signal]) : timeout,
  });

  await throwIfRefused(response);

  const payload = await response.json();
  const text = provider.extractText(payload);
  const usage = provider.extractUsage?.(payload);
  if (!text) throw new Error("API returned an empty response");

  const parsed: unknown = JSON.parse(text);
  request.onUsage?.(usage && (usage.inputTokens > 0 || usage.outputTokens > 0) ? usage : estimateUsage(request.prompt, text));
  return parsed;
}
