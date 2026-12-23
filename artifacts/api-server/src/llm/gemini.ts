import type { ProviderAdapter } from "./types";
import { stripAdditionalProperties, stripDataUrlPrefix } from "./normalize";

type GeminiPart = { text: string } | { inlineData: { mimeType: string; data: string } };

interface GenerateContentResponse {
  candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }>;
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
    thoughtsTokenCount?: number;
  };
}

export const gemini: ProviderAdapter = {
  id: "gemini",
  displayName: "Google Gemini",
  apiKeyHeader: "x-gemini-api-key",

  buildRequest({ prompt, schema, model, apiKey, images }) {
    const parts: GeminiPart[] = [{ text: prompt }];
    for (const image of images) {
      parts.push({ text: "Attached Image: " + image.name });
      parts.push({ inlineData: { mimeType: image.mimeType, data: stripDataUrlPrefix(image.data) } });
    }

    return {
      url: `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: {
        contents: [{ role: "user", parts }],
        generationConfig: {
          responseMimeType: "application/json",
          // Gemini's responseSchema rejects the additionalProperties keyword
          responseSchema: stripAdditionalProperties(schema),
          // They think hard by default. On 3.8 Flash, low cut the wait by a third and scored the same on 20 book questions
          ...(["gemini-helium", "gemini-4-neon"].includes(model) && { thinkingConfig: { thinkingLevel: "low" } }),
        },
      },
    };
  },

  extractText(payload) {
    const parts = (payload as GenerateContentResponse).candidates?.[0]?.content?.parts ?? [];
    return parts.map((part) => (part.thought ? "" : (part.text ?? ""))).join("") || undefined;
  },

  extractUsage(payload) {
    const meta = (payload as GenerateContentResponse).usageMetadata;
    if (!meta) return undefined;
    return {
      inputTokens: typeof meta.promptTokenCount === "number" ? meta.promptTokenCount : 0,
      // Thinking is billed as output but reported on its own
      outputTokens: (meta.candidatesTokenCount ?? 0) + (meta.thoughtsTokenCount ?? 0),
    };
  },
};
