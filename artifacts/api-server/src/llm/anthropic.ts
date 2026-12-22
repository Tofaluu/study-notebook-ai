import type { ProviderAdapter } from "./types";
import { ProviderError } from "./provider-error";
import { stripDataUrlPrefix, wrapPlainAnswer } from "./normalize";

const SYSTEM_PROMPT =
  "You must use the provided tool to output your response. IMPORTANT: Never generate XML or HTML tags inside the JSON strings. The 'terms' must be placed inside the proper JSON array, NOT hallucinated as XML tags inside the answerMarkdown string.";

type AnthropicContentPart =
  | { type: "text"; text: string }
  | { type: "image"; source: { type: "base64"; media_type: string; data: string } };

interface StreamEvent {
  type?: string;
  error?: { type?: string; message?: string };
  delta?: { type?: string; partial_json?: string; text?: string };
}

interface MessagesResponse {
  error?: { type?: string; message?: string };
  content?: Array<{ type: string; text?: string; input?: unknown }>;
  usage?: {
    input_tokens?: number;
    output_tokens?: number;
  };
}

// Inside a stream Anthropic names the problem instead of giving a status
const STATUS_OF: Record<string, number> = { authentication_error: 401, permission_error: 403, rate_limit_error: 429, invalid_request_error: 400 };
const toProviderError = (error?: { type?: string; message?: string }) => new ProviderError(STATUS_OF[error?.type ?? ""] ?? 500, error?.message ?? "");

export const anthropic: ProviderAdapter = {
  id: "anthropic",
  displayName: "Anthropic",
  apiKeyHeader: "x-anthropic-api-key",

  buildRequest({ prompt, schema, model, apiKey, images }) {
    const content: AnthropicContentPart[] = [{ type: "text", text: prompt }];
    for (const image of images) {
      content.push({ type: "text", text: "Attached Image: " + image.name });
      content.push({
        type: "image",
        source: { type: "base64", media_type: image.mimeType, data: stripDataUrlPrefix(image.data) },
      });
    }

    return {
      url: "https://api.anthropic.com/v1/messages",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: {
        model,
        max_tokens: 4096,
        system: SYSTEM_PROMPT,
        messages: [{ role: "user", content }],
        // Anthropic has no JSON-schema response mode, so the schema is enforced
        // as the input of a single tool the model is asked to call.
        tools: [
          {
            name: "output_response",
            description: "Output the structured response",
            input_schema: schema,
          },
        ],
        tool_choice: { type: "auto" },
      },
    };
  },

  extractText(payload) {
    const response = payload as MessagesResponse;
    if (response.error) {
      throw toProviderError(response.error);
    }

    const toolCall = response.content?.find((block) => block.type === "tool_use");
    if (toolCall) return JSON.stringify(toolCall.input);

    // If the model ignored the tool and answered conversationally, wrap the text gracefully
    const textBlock = response.content?.find((block) => block.type === "text");
    if (textBlock?.text) {
      return wrapPlainAnswer(textBlock.text);
    }

    throw new Error("API returned an empty response. Payload was: " + JSON.stringify(payload));
  },

  toStreaming({ url, headers, body }) {
    // Without eager streaming the API holds each field back until it is complete, so the answer would land in one piece
    const { tools, ...rest } = body as { tools: object[] };
    return { url, headers, body: { ...rest, tools: tools.map((tool) => ({ ...tool, eager_input_streaming: true })), stream: true } };
  },

  extractDelta(event) {
    const { type, error, delta } = event as StreamEvent;
    if (type === "error") throw toProviderError(error);
    return delta?.type === "input_json_delta" ? delta.partial_json : undefined;
  },

  extractPlainDelta(event) {
    const { delta } = event as StreamEvent;
    return delta?.type === "text_delta" ? delta.text : undefined;
  },

  extractUsage(payload) {
    // A stream reports input tokens on its first event, nested under "message", and output tokens on its last
    const { usage: ownUsage, message } = payload as MessagesResponse & { message?: MessagesResponse };
    const usage = ownUsage ?? message?.usage;
    if (!usage) return undefined;
    return {
      inputTokens: typeof usage.input_tokens === "number" ? usage.input_tokens : 0,
      outputTokens: typeof usage.output_tokens === "number" ? usage.output_tokens : 0,
    };
  },
};
