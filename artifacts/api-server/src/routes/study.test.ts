import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import app from "../app";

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

afterEach(() => {
  vi.restoreAllMocks();
});

/** Lets requests to the local test server through and answers provider calls with `payload`. */
function mockProvider(payload: unknown, status = 200) {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = String(input);
    if (url.startsWith(baseUrl)) return realFetch(input, init);
    return status === 200 ? Response.json(payload) : new Response(JSON.stringify(payload), { status });
  });
}

type ExplanationBody = { error?: string; code?: string; title: string; answerMarkdown: string; terms?: unknown[]; generatedAt?: string };

function post(path: string, body: unknown, headers: Record<string, string> = {}) {
  return realFetch(`${baseUrl}/api${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

describe("GET /api/healthz", () => {
  it("reports ok", async () => {
    const response = await realFetch(`${baseUrl}/api/healthz`);
    expect(await response.json()).toEqual({ status: "ok" });
  });
});

describe("POST /api/study/explain", () => {
  it("rejects a request with neither a prompt nor sources", async () => {
    const response = await post("/study/explain", { prompt: "  ", sources: [] });
    expect(response.status).toBe(400);
  });

  it("asks for a key for the selected provider when none is sent", async () => {
    const response = await post("/study/explain", { prompt: "What is a stack?", sources: [], model: "claude-sonnet-5-5" });
    const body = (await response.json()) as ExplanationBody;
    expect(body.title).toBe("API Key Required");
    expect(response.status).toBe(401);
    expect(body.error).toContain("Anthropic API key is not configured");
  });

  it("checks citations against the lecture and ignores malformed ones", async () => {
    const excerpt = "A stack is last in, first out.";
    mockProvider({
      choices: [
        {
          message: {
            content: JSON.stringify({
              title: "Stacks",
              answerMarkdown: "A stack is LIFO.",
              terms: [],
              sourceRefs: [
                { sourceId: "lec", sourceName: "Lecture.pdf", pageNumber: 7, excerpt },
                { sourceId: "ghost", sourceName: "Ghost.pdf", pageNumber: 1, excerpt },
                { sourceId: "lec" },
              ],
            }),
          },
        },
      ],
    });
    const response = await post(
      "/study/explain",
      {
        prompt: "What is a stack?",
        model: "gpt-6-luna",
        sources: [{ id: "lec", name: "Lecture.pdf", text: "", pageCount: 2, pages: [{ pageNumber: 1, text: "Intro" }, { pageNumber: 2, text: excerpt }] }],
      },
      { "x-openai-api-key": "test-key" },
    );
    const body = (await response.json()) as { sourceRefs: unknown[] };
    expect(body.sourceRefs).toEqual([{ sourceId: "lec", sourceName: "Lecture.pdf", pageNumber: 2, excerpt, verified: true }]);
  });

  it("returns a validated explanation from the provider", async () => {
    const providerFetch = mockProvider({
      choices: [
        {
          message: {
            content: JSON.stringify({
              title: "Stacks",
              answerMarkdown: "A stack is LIFO.",
              terms: [{ term: "LIFO", contextSnippet: "A stack is LIFO.", plainDefinition: "Last in, first out." }],
              sourceRefs: [],
            }),
          },
        },
      ],
    });

    const response = await post(
      "/study/explain",
      { prompt: "What is a stack?", sources: [], model: "gpt-6-luna" },
      { "x-openai-api-key": "sk-test" },
    );
    const body = (await response.json()) as ExplanationBody;

    expect(response.status).toBe(200);
    expect(body).toMatchObject({ title: "Stacks", terms: [{ term: "LIFO" }] });
    expect(typeof body.generatedAt).toBe("string");
    expect(providerFetch).toHaveBeenCalledWith(
      "https://api.openai.com/v1/chat/completions",
      expect.objectContaining({ headers: expect.objectContaining({ Authorization: "Bearer sk-test" }) }),
    );
  });

  it("reports a bad key as a 401 the reader can act on, never as an answer", async () => {
    mockProvider({ error: "invalid" }, 401);
    const response = await post(
      "/study/explain",
      { prompt: "What is a stack?", sources: [] },
      { "x-gemini-api-key": "bad" },
    );
    const body = (await response.json()) as ExplanationBody;
    expect(response.status).toBe(401);
    expect(body).toEqual({ code: "invalid_key", error: expect.stringContaining("invalid or unauthorized") });
  });

  it("reports a reply that isn't JSON as malformed", async () => {
    mockProvider({ candidates: [{ content: { parts: [{ text: '{"title":"Cut o' }] } }] });
    const response = await post("/study/explain", { prompt: "Hi", sources: [] }, { "x-gemini-api-key": "key" });
    expect(response.status).toBe(500);
    expect(await response.json()).toMatchObject({ code: "bad_reply" });
  });
});

describe("streaming", () => {
  const reply = JSON.stringify({ title: "Stacks", answerMarkdown: "Last in,\nfirst out: $\\neq$ FIFO.", terms: [], sourceRefs: [] });
  const half = Math.floor(reply.length / 2);
  const sse = (...events: unknown[]) => events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join("");

  /** Answers provider calls with an event stream, cut into 7-byte chunks. */
  function mockStream(body: string) {
    const bytes = new TextEncoder().encode(body);
    return vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      if (String(input).startsWith(baseUrl)) return realFetch(input, init);
      let at = 0;
      return new Response(
        new ReadableStream({
          pull(controller) {
            if (at >= bytes.length) return controller.close();
            controller.enqueue(bytes.slice(at, (at += 7)));
          },
        }),
      );
    });
  }

  async function ask(model: string, key: string) {
    const response = await post(
      "/study/explain",
      { prompt: "What is a stack?", sources: [], model },
      { accept: "application/x-ndjson", [key]: "key" },
    );
    const events = (await response.text()).trim().split("\n").map((line) => JSON.parse(line) as Record<string, unknown>);
    return { response, events };
  }

  const providers: Array<[string, string, string, string]> = [
    ["OpenAI", "gpt-6-luna", "x-openai-api-key", sse({ choices: [{ delta: { content: reply.slice(0, half) } }] }, { choices: [{ delta: { content: reply.slice(half) } }] }) + "data: [DONE]\n\n"],
    ["Anthropic", "claude-sonnet-5-5", "x-anthropic-api-key", sse(
      { type: "message_start", message: { usage: { input_tokens: 9, output_tokens: 1 } } },
      { type: "content_block_delta", delta: { type: "input_json_delta", partial_json: reply.slice(0, half) } },
      { type: "content_block_delta", delta: { type: "input_json_delta", partial_json: reply.slice(half) } },
      { type: "message_delta", usage: { output_tokens: 40 } },
    )],
    ["Gemini", "gemini-3.8-flash", "x-gemini-api-key", sse({ candidates: [{ content: { parts: [{ text: reply.slice(0, half) }] } }] }, { candidates: [{ content: { parts: [{ text: reply.slice(half) }] } }] })],
  ];

  it.each(providers)("streams %s's text, then the checked result", async (_name, model, key, body) => {
    mockStream(body);
    const { response, events } = await ask(model, key);
    expect(response.headers.get("content-type")).toContain("application/x-ndjson");
    expect(events[0]).toEqual({ type: "title", title: "Stacks" });
    const text = events.filter((event) => event.type === "text").map((event) => event.text).join("");
    expect(text).toBe("Last in,\nfirst out: $\\neq$ FIFO.");
    expect(events.at(-1)).toMatchObject({ type: "done", result: { title: "Stacks", answerMarkdown: text, sourceRefs: [] } });
  });

  it("keeps an answer Claude wrote as prose instead of calling the tool", async () => {
    mockStream(sse({ type: "content_block_delta", delta: { type: "text_delta", text: "Hi! What are you studying?" } }));
    const { events } = await ask("claude-sonnet-5-5", "x-anthropic-api-key");
    expect(events).toEqual([{ type: "done", result: expect.objectContaining({ answerMarkdown: "Hi! What are you studying?" }) }]);
  });

  it("ends with an error event when the reply is cut off partway", async () => {
    mockStream(sse({ candidates: [{ content: { parts: [{ text: reply.slice(0, half) }] } }] }));
    const { events } = await ask("gemini-3.8-flash", "x-gemini-api-key");
    expect(events.at(-1)).toMatchObject({ type: "error", code: "bad_reply" });
  });

  it("keeps a real status code when the provider refuses before writing", async () => {
    mockProvider({ error: "slow down" }, 429);
    const { response, events } = await ask("gemini-3.8-flash", "x-gemini-api-key");
    expect(response.status).toBe(429);
    expect(events[0]).toMatchObject({ code: "rate_limited" });
  });

  it("stops the provider when the reader hangs up", async () => {
    let providerSignal: AbortSignal | null | undefined;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      if (String(input).startsWith(baseUrl)) return realFetch(input, init);
      providerSignal = init?.signal;
      return new Promise((_, reject) => providerSignal!.addEventListener("abort", () => reject(new Error("aborted"))));
    });
    const reader = new AbortController();
    const pending = realFetch(`${baseUrl}/api/study/explain`, {
      method: "POST",
      headers: { "Content-Type": "application/json", accept: "application/x-ndjson", "x-gemini-api-key": "key" },
      body: JSON.stringify({ prompt: "Hi", sources: [] }),
      signal: reader.signal,
    });
    await vi.waitFor(() => expect(providerSignal).toBeDefined());
    reader.abort();
    await expect(pending).rejects.toThrow();
    await vi.waitFor(() => expect(providerSignal!.aborted).toBe(true));
  });
});

describe("POST /api/study/concepts/explain", () => {
  it("normalizes a partial model response", async () => {
    mockProvider({ candidates: [{ content: { parts: [{ text: JSON.stringify({ title: "LIFO", answerMarkdown: "Last in." }) }] } }] });
    const response = await post(
      "/study/concepts/explain",
      { term: "LIFO", context: "A stack is LIFO.", sources: [], model: "gemini-3.8-flash" },
      { "x-gemini-api-key": "key" },
    );
    expect(await response.json()).toEqual({ title: "LIFO", answerMarkdown: "Last in.", prerequisiteTerms: [], sourceRefs: [] });
  });
});

describe("POST /api/study/concepts/quiz", () => {
  const ask = () =>
    post(
      "/study/concepts/quiz",
      { term: "Stack", answerMarkdown: "A stack is LIFO.", model: "gemini-3.8-flash", sources: [lecture] },
      { "x-gemini-api-key": "key" },
    );
  const lecture = { id: "s1", name: "L1.pdf", type: "pdf", text: "", pageCount: 1, pages: [{ pageNumber: 1, text: "A stack is last in, first out." }] };
  const good = {
    question: "Which item leaves first?",
    correctOption: "The newest",
    wrongOptions: ["The oldest", "The largest", "Any"],
    explanation: "Last in, first out.",
    sourceRefs: [{ sourceId: "s1", sourceName: "L1.pdf", pageNumber: 9, excerpt: "last in, first out" }],
  };
  const replyWith = (questions: unknown[]) =>
    mockProvider({ candidates: [{ content: { parts: [{ text: JSON.stringify({ questions }) }] } }] });

  it("keeps the usable questions and checks their citations", async () => {
    replyWith([good, { ...good, wrongOptions: ["The newest"] }]);
    const { questions } = (await (await ask()).json()) as { questions: Array<{ options: string[]; answerIndex: number; sourceRefs: unknown[] }> };
    expect(questions).toHaveLength(1);
    expect(questions[0].options[questions[0].answerIndex]).toBe("The newest");
    expect(questions[0].sourceRefs).toEqual([expect.objectContaining({ pageNumber: 1, verified: true })]);
  });

  it("is an error when no question is usable", async () => {
    replyWith([]);
    const response = await ask();
    expect(response.status).toBe(500);
    expect(await response.json()).toMatchObject({ code: "bad_reply" });
  });
});

describe("POST /api/study/follow-ups/explain", () => {
  it("requires both a selection and a question", async () => {
    const response = await post("/study/follow-ups/explain", { selectedText: "x", question: " ", sources: [] });
    expect(response.status).toBe(400);
  });
});

describe("POST /api/study/voice/transcribe", () => {
  const audio = Buffer.from("RIFF....WAVE").toString("base64");

  it("rejects a request with no audio", async () => {
    const response = await post("/study/voice/transcribe", { mimeType: "audio/wav" });
    expect(response.status).toBe(400);
  });

  it("rejects audio formats it can't pass on", async () => {
    const response = await post("/study/voice/transcribe", { audio, mimeType: "text/plain" }, { "x-gemini-api-key": "key" });
    expect(response.status).toBe(400);
  });

  it("asks for a Gemini or OpenAI key when there is none", async () => {
    const response = await post("/study/voice/transcribe", { audio, mimeType: "audio/wav", model: "claude-sonnet-5-5" });
    const body = (await response.json()) as { text: string; error?: string };
    expect(body.text).toBe("");
    expect(body.error).toContain("API Key Settings");
  });

  it("transcribes with Gemini", async () => {
    const providerFetch = mockProvider({ candidates: [{ content: { parts: [{ text: " why is zero point one inexact " }] } }] });
    const response = await post(
      "/study/voice/transcribe",
      { audio, mimeType: "audio/wav", model: "gemini-3.8-flash" },
      { "x-gemini-api-key": "key" },
    );
    expect(await response.json()).toEqual({ text: "why is zero point one inexact" });
    const geminiCall = providerFetch.mock.calls.find(([url]) => String(url).includes("generativelanguage"));
    expect(String(geminiCall?.[0])).not.toContain("key=");
    expect((geminiCall?.[1]?.headers as Record<string, string>)["x-goog-api-key"]).toBe("key");
    expect(JSON.parse(String(geminiCall?.[1]?.body)).contents[0].parts[1].inlineData).toEqual({ mimeType: "audio/wav", data: audio });
  });

  it("uses OpenAI when the chosen model is OpenAI's", async () => {
    const providerFetch = mockProvider({ text: "open a new tab for heaps" });
    const response = await post(
      "/study/voice/transcribe",
      { audio, mimeType: "audio/wav", model: "gpt-6-luna" },
      { "x-openai-api-key": "sk-test", "x-gemini-api-key": "g-key" },
    );
    expect(await response.json()).toEqual({ text: "open a new tab for heaps" });
    const call = providerFetch.mock.calls.find(([url]) => String(url).includes("api.openai.com"));
    expect(String(call?.[0])).toBe("https://api.openai.com/v1/audio/transcriptions");
    expect((call?.[1]?.body as FormData).get("model")).toBe("gpt-transcribe");
  });

  it("falls back to the other provider when only that key is saved", async () => {
    mockProvider({ candidates: [{ content: { parts: [{ text: "hello" }] } }] });
    const response = await post(
      "/study/voice/transcribe",
      { audio, mimeType: "audio/wav", model: "gpt-6-luna" },
      { "x-gemini-api-key": "g-key" },
    );
    expect(await response.json()).toEqual({ text: "hello" });
  });

  it("turns provider failures into a readable error", async () => {
    mockProvider({ error: "invalid" }, 401);
    const response = await post("/study/voice/transcribe", { audio, mimeType: "audio/wav" }, { "x-gemini-api-key": "bad" });
    const body = (await response.json()) as { text: string; error?: string };
    expect(response.status).toBe(200);
    expect(body.text).toBe("");
    expect(body.error).toContain("invalid or unauthorized");
  });
});

describe("POST /api/study/voice/action", () => {
  it("sends OpenAI a schema it accepts and returns the chosen action", async () => {
    const providerFetch = mockProvider({
      choices: [{ message: { content: JSON.stringify({ action: "new_concept_tab", term: "Underlying model", title: "", text: "" }) } }],
    });
    const response = await post(
      "/study/voice/action",
      { transcript: "open in a new tab explaining what an underlying model means", model: "gpt-6.1-sol" },
      { "x-openai-api-key": "sk-test" },
    );
    expect(await response.json()).toEqual({ action: "new_concept_tab", term: "Underlying model", title: "", text: "" });

    const call = providerFetch.mock.calls.find(([url]) => String(url).includes("api.openai.com"));
    const schema = JSON.parse(String(call?.[1]?.body)).response_format.json_schema.schema;
    // Strict mode rejects the request unless every property is required
    expect(schema.required).toEqual(expect.arrayContaining(Object.keys(schema.properties)));
  });

  it("treats an action it doesn't know as dictation", async () => {
    mockProvider({ choices: [{ message: { content: JSON.stringify({ action: "delete_everything", term: { a: 1 } }) } }] });
    const response = await post("/study/voice/action", { transcript: "what is a stack", model: "gpt-6-luna" }, { "x-openai-api-key": "sk-test" });
    expect(await response.json()).toEqual({ action: "dictate", text: "what is a stack" });
  });

  it("falls back to asking the question when the provider call fails", async () => {
    mockProvider({ error: "bad" }, 400);
    const response = await post(
      "/study/voice/action",
      { transcript: "what is a stack", model: "gpt-6-luna" },
      { "x-openai-api-key": "sk-test" },
    );
    expect(await response.json()).toEqual({ action: "dictate", text: "what is a stack" });
  });
});
