import { anthropic } from "./anthropic";
import { gemini } from "./gemini";
import { openai } from "./openai";
import { readLines } from "@workspace/study-core";
import { wrapPlainAnswer } from "./normalize";
import type { ProviderAdapter, StructuredRequest, TokenUsage } from "./types";

export const DEFAULT_MODEL = "gemini-3.8-flash";
const REQUEST_TIMEOUT_MS = 90_000;

export function resolveProvider(model: string = DEFAULT_MODEL): ProviderAdapter {
  if (model.startsWith("gpt-")) return openai;
  if (model.startsWith("claude-")) return anthropic;
  return gemini;
}

/** Reads a provider's event stream to its end, reporting the JSON text as it grows. */
async function readStream(
  provider: ProviderAdapter,
  body: ReadableStream<Uint8Array>,
  onPartial: (json: string) => void,
): Promise<{ text: string; usage: TokenUsage }> {
  const usage: TokenUsage = { inputTokens: 0, outputTokens: 0 };
  let text = "";
  let prose = "";
  for await (const line of readLines(body as unknown as AsyncIterable<Uint8Array>)) {
    const data = line.startsWith("data:") ? line.slice(5).trim() : "";
    if (!data || data === "[DONE]") continue;
    const event: unknown = JSON.parse(data);

    // Counts are running totals, sometimes split across events
    const reported = provider.extractUsage?.(event);
    usage.inputTokens = Math.max(usage.inputTokens, reported?.inputTokens ?? 0);
    usage.outputTokens = Math.max(usage.outputTokens, reported?.outputTokens ?? 0);

    prose += provider.extractPlainDelta?.(event) ?? "";
    const delta = provider.extractDelta(event);
    if (!delta) continue;
    text += delta;
    onPartial(text);
  }
  return { text: text || (prose && wrapPlainAnswer(prose)), usage };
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
  const plain = provider.buildRequest(request);
  const { url, headers, body } = request.onPartial ? provider.toStreaming(plain) : plain;

  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  const response = await fetchImpl(url, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
    signal: request.signal ? AbortSignal.any([timeout, request.signal]) : timeout,
  });

  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`API request failed (${response.status}): ${detail}`);
  }

  let text: string | undefined;
  let usage: TokenUsage | undefined;
  if (request.onPartial && response.body) {
    ({ text, usage } = await readStream(provider, response.body, request.onPartial));
  } else {
    const payload = await response.json();
    text = provider.extractText(payload);
    usage = provider.extractUsage?.(payload);
  }
  if (!text) throw new Error("API returned an empty response");

  const parsed: unknown = JSON.parse(text);
  request.onUsage?.(usage && (usage.inputTokens > 0 || usage.outputTokens > 0) ? usage : estimateUsage(request.prompt, text));
  return parsed;
}
