import { Router, type IRouter, type Request, type Response } from "express";
import {
  ExplainStudyTopicBody,
  ExplainStudyTopicResponse,
  ExplainTechnicalConceptBody,
  ExplainTechnicalConceptResponse,
  QuizConceptBody,
  QuizConceptResponse,
  ExplainSelectedPassageBody,
  ExplainSelectedPassageResponse,
  type LectureSource,
} from "@workspace/api-zod";
import { readPartialString, readQuiz, type StudyStreamEvent } from "@workspace/study-core";
import { DEFAULT_MODEL, estimateUsage, generateStructured, resolveProvider } from "../llm/providers";
import { describeFailure, getErrorMessage, imagesFromSources, normalizeExplanation, readVoiceAction } from "../llm/normalize";
import { buildConceptPrompt, buildConceptQuizPrompt, buildFollowUpPrompt, buildStudyPrompt, buildVoiceActionPrompt } from "../llm/prompts";
import { conceptQuizSchema, selectedPassageSchema, studyExplanationSchema, technicalConceptSchema, voiceActionSchema } from "../llm/schemas";
import { withGroundedCitations } from "../llm/citations";
import type { JsonSchema, ProviderAdapter, TokenUsage } from "../llm/types";
import { gemini } from "../llm/gemini";
import { openai } from "../llm/openai";
import { isSupportedAudioType, transcribeAudio, type TranscribeProviderId } from "../llm/transcribe";
import {
  FREE_QUERY_LIMIT,
  resolveExecutionAccess,
  type ExecutionAccessResult,
} from "../lib/billing";
import { recordAnalyticsEvent } from "../lib/analytics";

const router: IRouter = Router();

function logStudyAccess(
  access: ExecutionAccessResult,
  endpoint: "explain" | "concept" | "quiz" | "followup" | "transcribe",
  model: string,
  provider: string,
): void {
  void recordAnalyticsEvent({
    eventName: "ai_query",
    userId: access.userId ?? null,
    properties: {
      endpoint,
      model,
      provider,
      authMode: access.allowed ? access.mode : "denied",
      ...(access.allowed ? {} : { reason: access.reason }),
    },
  });
}

/** Bring-your-own-key: the browser forwards the user's key for the chosen provider. */
function getApiKey(req: Request, provider: ProviderAdapter): string | undefined {
  return req.get(provider.apiKeyHeader)?.trim() || undefined;
}

function missingKeyMessage(provider: ProviderAdapter, action: string): string {
  return `Your ${provider.displayName} API key is not configured. Sign up via Plan & Usage for 15 free questions on Gemini Flash, or add your own key in API Key Settings to ${action}.`;
}

function describeDenial(
  access: Extract<ExecutionAccessResult, { allowed: false }>,
  provider: ProviderAdapter,
  action: string,
): { status: number; code: string; title: string; error: string } {
  if (access.reason === "pro_model_required") {
    return {
      status: 402,
      code: access.reason,
      title: "Pro Plan or API Key Required",
      error: `This model requires the Pro Plan or your own ${provider.displayName} API key. Upgrade in Plan & Usage, add your key in API Key Settings, or switch to Gemini 3.8 Flash to use your free questions.`,
    };
  }

  if (access.reason === "quota_exceeded") {
    const isPro = access.subscription?.plan === "pro";
    const limit = access.subscription?.queriesLimit ?? FREE_QUERY_LIMIT;
    return {
      status: 402,
      code: access.reason,
      title: isPro ? "Monthly Pro Limit Reached" : "Free Limit Reached",
      error: isPro
        ? `You've used 100% of your included monthly Pro usage for this billing period. View your subscription in Plan & Usage, or add your own ${provider.displayName} API key in API Key Settings for unlimited usage.`
        : `You've used all ${limit} free questions included with your account. Upgrade to Pro in Plan & Usage to unlock all Gemini, OpenAI, and Claude models, or add your own ${provider.displayName} API key in API Key Settings for unlimited usage.`,
    };
  }

  return { status: 401, code: "missing_key", title: "API Key Required", error: missingKeyMessage(provider, action) };
}

interface StudyTask {
  endpoint: "explain" | "concept" | "quiz" | "followup";
  /** Completes "add your own key to ..." when there is no key to use */
  action: string;
  model?: string;
  prompt: string;
  schema: JsonSchema;
  sources: LectureSource[];
  /** Repairs, checks and strictly parses the reply; throws when there is nothing usable in it */
  parse: (raw: unknown) => unknown;
}

const readExplanation = (raw: unknown, sources: LectureSource[]) =>
  withGroundedCitations(normalizeExplanation(raw), sources) as object;

/**
 * Runs one study question for a route. A client that accepts NDJSON gets the title and text as they are written,
 * then the checked result; any other gets the result alone. Hanging up stops the model too.
 */
async function answerStudyTask(req: Request, res: Response, task: StudyTask): Promise<void> {
  const model = task.model ?? DEFAULT_MODEL;
  const provider = resolveProvider(model);
  const access = await resolveExecutionAccess({
    req,
    model,
    provider: provider.id,
    userProvidedKey: getApiKey(req, provider),
    hold: true,
  });
  logStudyAccess(access, task.endpoint, model, provider.id);

  if (!access.allowed) {
    const { status, ...denial } = describeDenial(access, provider, task.action);
    res.status(status).json(denial);
    return;
  }

  const hangUp = new AbortController();
  res.on("close", () => {
    if (!res.writableFinished) hangUp.abort();
  });

  const streams = req.get("accept")?.includes("application/x-ndjson") ?? false;
  const send = (event: StudyStreamEvent) => {
    // Headers wait for the first event, so a request that fails outright still gets a real status code
    if (!res.headersSent) {
      res.writeHead(200, {
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        "X-Accel-Buffering": "no",
      });
    }
    res.write(`${JSON.stringify(event)}\n`);
  };

  let received = "";
  let titleSent = false;
  let textSent = 0;
  const forward = (json: string) => {
    received = json;
    const text = readPartialString(json, "answerMarkdown") ?? "";
    // The title is whole once the answer has started
    if (!titleSent && text) {
      const title = readPartialString(json, "title");
      if (title) {
        titleSent = true;
        send({ type: "title", title });
      }
    }
    if (text.length > textSent) {
      send({ type: "text", text: text.slice(textSent) });
      textSent = text.length;
    }
  };

  try {
    let usage: TokenUsage | undefined;
    const raw = await generateStructured({
      prompt: task.prompt,
      schema: task.schema,
      model,
      apiKey: access.apiKey,
      images: imagesFromSources(task.sources),
      signal: hangUp.signal,
      onUsage: (u) => {
        usage = u;
      },
      ...(streams ? { onPartial: forward } : {}),
    });

    // A reply with nothing usable in it throws here, before it can cost a question
    const result = task.parse(raw);
    await access.consumeQuota(usage);
    if (!streams) {
      res.json(result);
      return;
    }
    send({ type: "done", result });
    res.end();
  } catch (error) {
    if (hangUp.signal.aborted) {
      // An answer stopped partway was still written, so it counts; one stopped before it started does not
      if (textSent > 0) await access.consumeQuota(estimateUsage(task.prompt, received));
      return;
    }
    req.log.error({ err: error, endpoint: task.endpoint }, "Study request failed");
    const { status, ...failure } = describeFailure(error);
    if (res.headersSent) {
      send({ type: "error", ...failure });
      res.end();
    } else {
      res.status(status).json(failure);
    }
  } finally {
    access.release();
  }
}

router.post("/study/explain", async (req, res) => {
  const parsed = ExplainStudyTopicBody.safeParse(req.body);
  if (!parsed.success || (!parsed.data.prompt.trim() && parsed.data.sources.length === 0)) {
    res.status(400).json({ error: "Add a question or lecture PDF." });
    return;
  }

  const { prompt, sources, model, history } = parsed.data;
  await answerStudyTask(req, res, {
    endpoint: "explain",
    action: "start using the Study Notebook",
    model,
    prompt: buildStudyPrompt(prompt, sources, history),
    schema: studyExplanationSchema,
    sources,
    parse: (raw) => ExplainStudyTopicResponse.parse({ ...readExplanation(raw, sources), generatedAt: new Date().toISOString() }),
  });
});

router.post("/study/concepts/explain", async (req, res) => {
  const parsed = ExplainTechnicalConceptBody.safeParse(req.body);
  if (!parsed.success || !parsed.data.term.trim()) {
    res.status(400).json({ error: "Choose a technical concept to explain." });
    return;
  }

  const { term, context, sources, model } = parsed.data;
  await answerStudyTask(req, res, {
    endpoint: "concept",
    action: "explain concepts",
    model,
    prompt: buildConceptPrompt(term, context, sources),
    schema: technicalConceptSchema,
    sources,
    parse: (raw) => ExplainTechnicalConceptResponse.parse(readExplanation(raw, sources)),
  });
});

router.post("/study/concepts/quiz", async (req, res) => {
  const parsed = QuizConceptBody.safeParse(req.body);
  if (!parsed.success || !parsed.data.answerMarkdown.trim()) {
    res.status(400).json({ error: "Open a concept page before checking yourself on it." });
    return;
  }

  const { term, answerMarkdown, sources, model } = parsed.data;
  await answerStudyTask(req, res, {
    endpoint: "quiz",
    action: "check yourself",
    model,
    prompt: buildConceptQuizPrompt(term, answerMarkdown, sources),
    schema: conceptQuizSchema,
    sources,
    // No usable question fails the parse, which reads as a bad reply
    parse: (raw) => QuizConceptResponse.parse({ questions: readQuiz(raw).map((question) => withGroundedCitations(question, sources)) }),
  });
});

router.post("/study/follow-ups/explain", async (req, res) => {
  const parsed = ExplainSelectedPassageBody.safeParse(req.body);
  if (!parsed.success || !parsed.data.selectedText.trim() || !parsed.data.question.trim()) {
    res.status(400).json({ error: "Select a passage and ask a question about it." });
    return;
  }

  const { selectedText, question, answerContext, sources, model } = parsed.data;
  await answerStudyTask(req, res, {
    endpoint: "followup",
    action: "ask follow-up questions",
    model,
    prompt: buildFollowUpPrompt(selectedText, question, answerContext, sources),
    schema: selectedPassageSchema,
    sources,
    parse: (raw) => ExplainSelectedPassageResponse.parse(readExplanation(raw, sources)),
  });
});

router.post("/study/voice/action", async (req, res) => {
  const transcript = typeof req.body?.transcript === "string" ? req.body.transcript.trim() : "";
  if (!transcript) {
    res.json({ action: "dictate", text: "" });
    return;
  }

  const requestedModel = typeof req.body?.model === "string" ? req.body.model : undefined;
  // Choose the fastest, lowest-cost micro-tier model for voice command classification
  let fastModel = "gemini-3.1-flash-lite";
  if (requestedModel?.startsWith("gpt-")) {
    fastModel = "gpt-6-luna"; // fastest OpenAI tier
  } else if (requestedModel?.startsWith("claude-")) {
    fastModel = "claude-haiku-4-5"; // fastest Anthropic tier
  }

  const provider = resolveProvider(fastModel);
  const access = await resolveExecutionAccess({
    req,
    model: fastModel,
    provider: provider.id,
    userProvidedKey: getApiKey(req, provider),
  });

  if (!access.allowed) {
    // If no key or quota is available, fall back smoothly to plain dictation
    res.json({ action: "dictate", text: transcript });
    return;
  }

  try {
    let usage: TokenUsage | undefined;
    const raw = await generateStructured({
      prompt: buildVoiceActionPrompt(transcript),
      schema: voiceActionSchema,
      model: fastModel,
      apiKey: access.apiKey,
      images: [],
      onUsage: (u) => {
        usage = u;
      },
    });

    await access.consumeQuota(usage);
    res.json(readVoiceAction(raw, transcript));
  } catch (error) {
    req.log.warn({ err: error }, "Voice action classification failed; falling back to dictation");
    res.json({ action: "dictate", text: transcript });
  }
});

// A minute of 16 kHz speech is about 2 MB as base64; this leaves room without letting a body run to the JSON limit
const MAX_AUDIO_CHARS = 6_000_000;

const TRANSCRIBERS: Record<TranscribeProviderId, ProviderAdapter> = { gemini, openai };

/**
 * Turns a short recording into text, for browsers whose own speech recognition is unavailable (Chrome on iOS).
 * Uses the key of the selected model's provider when it can transcribe, otherwise whichever of Gemini or OpenAI
 * the user has saved.
 */
router.post("/study/voice/transcribe", async (req, res) => {
  const audio = typeof req.body?.audio === "string" ? req.body.audio : "";
  const mimeType = typeof req.body?.mimeType === "string" ? req.body.mimeType : "audio/wav";
  const requestedModel = typeof req.body?.model === "string" ? req.body.model : "";

  if (!audio) {
    res.status(400).json({ error: "No audio was sent." });
    return;
  }
  if (audio.length > MAX_AUDIO_CHARS) {
    res.json({ text: "", error: "That recording is too long. Try a shorter question." });
    return;
  }
  if (!isSupportedAudioType(mimeType)) {
    res.status(400).json({ error: "Unsupported audio format." });
    return;
  }

  const order: TranscribeProviderId[] = requestedModel.startsWith("gpt-") ? ["openai", "gemini"] : ["gemini", "openai"];
  let selectedProvider: TranscribeProviderId | undefined;
  let selectedAccess: Extract<ExecutionAccessResult, { allowed: true }> | undefined;

  for (const id of order) {
    const access = await resolveExecutionAccess({
      req,
      model: id === "openai" ? "gpt-6-luna" : "gemini-3.8-flash",
      provider: id,
      userProvidedKey: getApiKey(req, TRANSCRIBERS[id]),
    });
    if (access.allowed) {
      selectedProvider = id;
      selectedAccess = access;
      break;
    }
  }

  if (!selectedProvider || !selectedAccess) {
    void recordAnalyticsEvent({
      eventName: "ai_query",
      properties: {
        endpoint: "transcribe",
        model: requestedModel || "gemini-3.8-flash",
        provider: order[0],
        authMode: "denied",
        reason: "missing_key",
      },
    });
    res.json({
      text: "",
      error: "Voice input in this browser needs a Google Gemini or OpenAI API key. Please add one in API Key Settings.",
    });
    return;
  }

  logStudyAccess(
    selectedAccess,
    "transcribe",
    selectedProvider === "openai" ? "gpt-6-luna" : "gemini-3.8-flash",
    selectedProvider,
  );

  try {
    const text = await transcribeAudio({
      provider: selectedProvider,
      apiKey: selectedAccess.apiKey,
      audio,
      mimeType,
    });
    await selectedAccess.consumeQuota();
    res.json({ text });
  } catch (error) {
    req.log.warn({ err: error }, "Voice transcription failed");
    res.json({ text: "", error: getErrorMessage(error) });
  }
});

export default router;
