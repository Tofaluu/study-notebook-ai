export type JsonSchema = Record<string, unknown>;

export interface ImageInput {
  name: string;
  mimeType: string;
  /** Base64 payload, optionally prefixed with a `data:<mime>;base64,` header. */
  data: string;
}

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
}

export interface StructuredRequest {
  prompt: string;
  schema: JsonSchema;
  model: string;
  apiKey: string;
  images: ImageInput[];
  onUsage?: (usage: TokenUsage) => void;
  /** When set, the reply is streamed and this is called with all the JSON text received so far. */
  onPartial?: (json: string) => void;
  signal?: AbortSignal;
}

export interface ProviderRequest {
  url: string;
  headers: Record<string, string>;
  body: unknown;
}

/**
 * Each LLM vendor exposes structured output differently (OpenAI json_schema,
 * Anthropic tool input, Gemini responseSchema). An adapter hides those
 * differences behind one request/response contract.
 */
export interface ProviderAdapter {
  id: "openai" | "anthropic" | "gemini";
  displayName: string;
  /** Request header the browser uses to forward the user's own key. */
  apiKeyHeader: string;
  buildRequest(request: StructuredRequest): ProviderRequest;
  /** Returns the JSON text of the structured response, or undefined if empty. */
  extractText(payload: unknown): string | undefined;
  /** Turns a request into its streaming form. */
  toStreaming(request: ProviderRequest): ProviderRequest;
  /** Returns the JSON text one stream event adds, or undefined when it adds none. Throws on an error event. */
  extractDelta(event: unknown): string | undefined;
  /** Returns prose written outside the structured reply, for models that can ignore the format. */
  extractPlainDelta?(event: unknown): string | undefined;
  /** Extracts input/output token counts from the provider's response payload when present. */
  extractUsage?(payload: unknown): TokenUsage | undefined;
}
