import type { LectureSource } from "@workspace/api-zod";
import { repairEscapedNewlines, MAX_SOURCE_CHARS, pageHeader, selectPages } from "@workspace/study-core";
import type { ImageInput, JsonSchema } from "./types";

type JsonObject = Record<string, unknown>;

function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function stripDataUrlPrefix(data: string): string {
  return data.includes(",") ? data.split(",")[1] : data;
}

/** Shapes a reply that ignored the requested format and just answered in prose. */
export function wrapPlainAnswer(answerMarkdown: string): string {
  return JSON.stringify({ title: "Response", answerMarkdown, terms: [], sourceRefs: [] });
}

export function stripAdditionalProperties(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(stripAdditionalProperties);
  if (!isObject(schema)) return schema;
  const { additionalProperties: _ignored, ...rest } = schema as JsonSchema;
  return Object.fromEntries(
    Object.entries(rest).map(([key, value]) => [key, stripAdditionalProperties(value)]),
  );
}

/** Keeps the terms that can be linked. A missing definition or snippet only costs a tooltip; one bad term must not cost the answer. */
function readTerms(value: unknown): Array<{ term: string; contextSnippet: string; plainDefinition: string }> {
  const text = (part: unknown) => (typeof part === "string" ? part : "");
  return (Array.isArray(value) ? value : [])
    .map((entry) => (isObject(entry) ? entry : { term: entry }))
    .map(({ term, contextSnippet, plainDefinition }: JsonObject) => ({
      term: text(term).trim(),
      contextSnippet: text(contextSnippet),
      plainDefinition: text(plainDefinition),
    }))
    .filter(({ term }) => term);
}

/**
 * Repairs the most common ways models drift from the requested shape (missing arrays, wrong types, or values nested
 * inside an echo of the JSON schema) so the strict Zod parse that follows succeeds. A reply with no answer in it can't
 * be repaired and is thrown out, so it is never saved as one.
 */
export function normalizeExplanation(raw: unknown): unknown {
  if (!isObject(raw)) return raw;
  const reply = isObject(raw.properties) && raw.type === "object" ? raw.properties : raw;

  if (typeof reply.answerMarkdown !== "string" || !reply.answerMarkdown.trim()) {
    throw new SyntaxError("The reply has no answer in it");
  }
  return {
    ...reply,
    title: typeof reply.title === "string" ? reply.title : "Study Explanation",
    answerMarkdown: repairEscapedNewlines(reply.answerMarkdown),
    terms: readTerms(reply.terms),
    sourceRefs: Array.isArray(reply.sourceRefs) ? reply.sourceRefs : [],
    prerequisiteTerms: readTerms(reply.prerequisiteTerms).map(({ term }) => term),
  };
}

/**
 * Flattens lecture sources into page-tagged blocks so the model can cite `[SOURCE id | name | PAGE n]`. Lectures too
 * long to send whole are cut down to the pages that fit `query` best.
 */
export function formatSources(
  sources: Array<Pick<LectureSource, "id" | "name" | "pages">>,
  query: string,
  maxChars = MAX_SOURCE_CHARS,
  earlier = "",
): string {
  const selected = selectPages(sources, query, maxChars, earlier);
  const text = selected
    .flatMap((source) => source.pages.map((page) => `${pageHeader(source, page.pageNumber)}${page.text}`))
    .join("\n");
  return selected === sources ? text : `(Only the pages most relevant to the question are included.)\n${text}`;
}

export function imagesFromSources(sources: LectureSource[]): ImageInput[] {
  return sources
    .filter((source) => source.type === "image" && source.base64Data)
    .map((source) => ({
      name: source.name,
      mimeType: source.mimeType || "image/jpeg",
      data: source.base64Data as string,
    }));
}

function redactSecrets(text: string): string {
  return text
    .replace(/([?&]key=)[^&\s"']+/gi, "$1[redacted]")
    .replace(/\bAIza[0-9A-Za-z_-]{16,}\b/g, "[redacted]")
    .replace(/\bsk-(?:ant-|proj-)?[0-9A-Za-z_-]{16,}\b/g, "[redacted]")
    .replace(/(Bearer\s+)[A-Za-z0-9._-]+/gi, "$1[redacted]");
}

export type FailureCode = "invalid_key" | "rate_limited" | "bad_reply" | "timed_out" | "provider_error";

/**
 * Sorts a failed request into a status and a message the reader can act on. Everything unexpected is a 500: the
 * client reads 502-504 as the host waking from sleep and would silently send the question again.
 */
export function describeFailure(error: unknown): { status: number; code: FailureCode; error: string } {
  if (error instanceof Error && error.name === "TimeoutError") {
    return { status: 500, code: "timed_out", error: "The model took too long to answer. Try again, or pick a faster model." };
  }
  if (error instanceof SyntaxError || (error instanceof Error && error.name === "ZodError")) {
    return { status: 500, code: "bad_reply", error: "The model’s reply was cut off or malformed. Try again." };
  }
  const message = getErrorMessage(error);
  if (message.startsWith("The provided API key")) return { status: 401, code: "invalid_key", error: message };
  if (message.startsWith("Quota or rate limit")) return { status: 429, code: "rate_limited", error: message };
  return { status: 500, code: "provider_error", error: message };
}

export function getErrorMessage(error: unknown): string {
  const msg = redactSecrets(error instanceof Error ? error.message : String(error));
  if (
    msg.includes("API_KEY_INVALID") ||
    msg.includes("API key not valid") ||
    msg.includes("invalid_api_key") ||
    msg.includes("authentication_error") ||
    msg.includes("PERMISSION_DENIED") ||
    msg.includes("401") ||
    msg.includes("403")
  ) {
    return "The provided API key is invalid or unauthorized. Please verify your API key and update it in API Key Settings.";
  }
  if (msg.includes("400")) {
    return `Bad Request (400) from AI provider: ${msg}`;
  }
  if (msg.includes("429") || msg.includes("RESOURCE_EXHAUSTED")) {
    return "Quota or rate limit exceeded for this API key. Please check your usage limits or try again in a few moments.";
  }
  return `An error occurred while communicating with the AI provider: ${msg}`;
}
