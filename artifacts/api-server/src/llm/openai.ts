import type { ProviderAdapter } from "./types";
import { ProviderError } from "./provider-error";

type OpenAIContentPart =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string } };

interface ChatCompletionChunk {
  error?: { code?: string | null; message?: string };
  choices?: Array<{ delta?: { content?: string | null } }>;
}

interface ChatCompletionResponse {
  choices?: Array<{ message?: { content?: string | null } }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
  };
}

export const openai: ProviderAdapter = {
  id: "openai",
  displayName: "OpenAI",
  apiKeyHeader: "x-openai-api-key",

  buildRequest({ prompt, schema, model, apiKey, images }) {
    const content: OpenAIContentPart[] = [{ type: "text", text: prompt }];
    for (const image of images) {
      content.push({ type: "text", text: "Attached Image: " + image.name });
      content.push({ type: "image_url", image_url: { url: image.data } });
    }

    return {
      url: "https://api.openai.com/v1/chat/completions",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: {
        model,
        messages: [{ role: "user", content }],
        response_format: {
          type: "json_schema",
          json_schema: {
            name: "response",
            strict: true,
            schema: { ...schema, additionalProperties: false },
          },
        },
      },
    };
  },

  extractText(payload) {
    return (payload as ChatCompletionResponse).choices?.[0]?.message?.content ?? undefined;
  },

  toStreaming({ url, headers, body }) {
    return { url, headers, body: { ...(body as object), stream: true, stream_options: { include_usage: true } } };
  },

  extractDelta(event) {
    const chunk = event as ChatCompletionChunk;
    if (chunk.error) throw new ProviderError(chunk.error.code === "rate_limit_exceeded" || chunk.error.code === "insufficient_quota" ? 429 : 500, chunk.error.message ?? "");
    return chunk.choices?.[0]?.delta?.content ?? undefined;
  },

  extractUsage(payload) {
    const usage = (payload as ChatCompletionResponse).usage;
    if (!usage) return undefined;
    return {
      inputTokens: typeof usage.prompt_tokens === "number" ? usage.prompt_tokens : 0,
      outputTokens: typeof usage.completion_tokens === "number" ? usage.completion_tokens : 0,
    };
  },
};
