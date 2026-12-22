import { describe, expect, it } from "vitest";
import {
  describeFailure,
  formatSources,
  getErrorMessage,
  imagesFromSources,
  normalizeExplanation,
  stripAdditionalProperties,
} from "./normalize";
import { ProviderError, throwIfRefused } from "./provider-error";

describe("formatSources", () => {
  const sources = [
    {
      id: "s1",
      name: "Lecture 1.pdf",
      pages: [
        { pageNumber: 1, text: "Intro" },
        { pageNumber: 2, text: "Details" },
      ],
    },
  ];

  it("tags every page with its source id, name and page number", () => {
    const formatted = formatSources(sources, "");
    expect(formatted).toContain("[SOURCE s1 | Lecture 1.pdf | PAGE 1]\nIntro");
    expect(formatted).toContain("[SOURCE s1 | Lecture 1.pdf | PAGE 2]\nDetails");
  });

  it("sends the page that answers the question when there isn't room for all of them", () => {
    const formatted = formatSources(sources, "details", 45);
    expect(formatted).toContain("PAGE 2]\nDetails");
    expect(formatted).not.toContain("PAGE 1");
    expect(formatted).toContain("Only the pages most relevant");
  });

  it("returns an empty string when there are no sources", () => {
    expect(formatSources([], "")).toBe("");
  });
});

describe("normalizeExplanation", () => {
  it("fills in everything but the answer", () => {
    expect(normalizeExplanation({ answerMarkdown: "A stack is LIFO.", terms: "oops" })).toEqual({
      title: "Study Explanation",
      answerMarkdown: "A stack is LIFO.",
      terms: [],
      sourceRefs: [],
      prerequisiteTerms: [],
    });
  });

  it("recovers content when the model echoes the schema instead of an instance", () => {
    const echoed = {
      type: "object",
      properties: { title: "Recursion", answerMarkdown: "A function calling itself.", terms: [] },
    };
    expect(normalizeExplanation(echoed)).toMatchObject({
      title: "Recursion",
      answerMarkdown: "A function calling itself.",
      terms: [],
    });
  });

  it("drops or fills in a malformed term instead of losing the answer", () => {
    const raw = { answerMarkdown: "Text", terms: [{ term: "stack" }, { term: 7 }, null, "queue", { term: " " }], prerequisiteTerms: ["list", 3, null] };
    expect(normalizeExplanation(raw)).toMatchObject({
      terms: [
        { term: "stack", contextSnippet: "", plainDefinition: "" },
        { term: "queue", contextSnippet: "", plainDefinition: "" },
      ],
      prerequisiteTerms: ["list"],
    });
  });

  it.each([
    ["is missing", { title: "Stacks" }],
    ["is blank", { answerMarkdown: "  " }],
    ["is only a schema", { type: "object", properties: { answerMarkdown: { type: "string", description: "The answer" } } }],
  ])("rejects a reply whose answer %s", (_, raw) => {
    expect(() => normalizeExplanation(raw)).toThrow(SyntaxError);
  });

  it("repairs double-escaped newlines from structured outputs", () => {
    const raw = {
      title: "Understanding JSON",
      answerMarkdown: "Line 1\\n\\nLine 2\\n### Heading\\n1. Item",
      terms: [],
    };
    expect(normalizeExplanation(raw)).toMatchObject({
      title: "Understanding JSON",
      answerMarkdown: "Line 1\n\nLine 2\n### Heading\n1. Item",
    });
  });

  it("passes non-objects through untouched", () => {
    expect(normalizeExplanation(null)).toBeNull();
    expect(normalizeExplanation("text")).toBe("text");
  });
});

describe("stripAdditionalProperties", () => {
  it("removes the keyword at every depth", () => {
    const schema = {
      type: "object",
      additionalProperties: false,
      properties: { list: { type: "array", items: { type: "object", additionalProperties: false } } },
    };
    expect(stripAdditionalProperties(schema)).toEqual({
      type: "object",
      properties: { list: { type: "array", items: { type: "object" } } },
    });
  });
});

describe("imagesFromSources", () => {
  it("keeps only image sources that carry data, defaulting the mime type", () => {
    const images = imagesFromSources([
      { id: "a", name: "notes.pdf", type: "pdf", text: "", pageCount: 1, pages: [] },
      { id: "b", name: "photo", type: "image", base64Data: "QUJD", text: "", pageCount: 1, pages: [] },
      { id: "c", name: "empty", type: "image", text: "", pageCount: 1, pages: [] },
    ]);
    expect(images).toEqual([{ name: "photo", mimeType: "image/jpeg", data: "QUJD" }]);
  });
});

describe("getErrorMessage", () => {
  it.each([
    [new ProviderError(401, "nope"), "invalid or unauthorized"],
    [new ProviderError(400, "API key not valid. Please pass a valid API key."), "invalid or unauthorized"],
    [new ProviderError(429, "slow down"), "rate limit exceeded"],
    [new ProviderError(400, "Your credit balance is too low"), "It said: Your credit balance is too low"],
    ["socket hang up", "communicating with the AI provider: socket hang up"],
    [
      new Error("fetch failed https://example.com?key=AIzaSySecretKeyValue1234567890"),
      "https://example.com?key=[redacted]",
    ],
  ])("maps %s to a readable message", (error, expected) => {
    expect(getErrorMessage(error)).toContain(expected);
  });
});

describe("describeFailure", () => {
  it.each([
    [new ProviderError(429, "Limit 40000, Used 39000, Requested 24030"), "rate_limited"],
    [new ProviderError(500, "Internal error, request id req_84017"), "provider_error"],
    [new ProviderError(503, "Overloaded, retry after 1400ms"), "provider_error"],
    [new ProviderError(400, "max_tokens must be under 4290"), "provider_error"],
  ])("goes by the status, not by digits in the message: %s", (error, code) => {
    expect(describeFailure(error).code).toBe(code);
  });

  it("shows a provider's own sentence, but never a page of HTML or a key", async () => {
    const refuse = (body: string) => throwIfRefused(new Response(body, { status: 400 })).catch((error: unknown) => describeFailure(error).error);
    expect(await refuse(JSON.stringify({ error: { message: "Unknown model" } }))).toContain("Unknown model");
    expect(await refuse("<html>Bad gateway</html>")).not.toContain("html");
    expect(await refuse(JSON.stringify({ error: { message: "Bad key sk-proj-abcdefghijklmnop1234" } }))).not.toContain("abcdefgh");
  });
});
