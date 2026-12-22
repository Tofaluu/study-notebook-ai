/**
 * Asks real models the textbook questions and measures what comes back. This costs money, so it prints an estimate and
 * stops unless it is given --yes.
 *
 *   GEMINI_API_KEY=... pnpm run eval:answers --yes            10 questions, every provider that has a key
 *   GEMINI_API_KEY=... pnpm run eval:answers --yes --count 40
 *
 * The answers are saved (--out, or eval/answers.json) so a person can grade them. Nothing here judges how good they are.
 */
import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { ExplainStudyTopicResponse } from "../../../lib/api-zod/src";
import { MAX_SOURCE_CHARS } from "@workspace/study-core";
import { calculateTokenCostMicros, MODEL_TOKEN_RATES_USD_PER_1M } from "../../api-server/src/lib/billing/plans";
import { withGroundedCitations } from "../../api-server/src/llm/citations";
import { normalizeExplanation } from "../../api-server/src/llm/normalize";
import { buildStudyPrompt } from "../../api-server/src/llm/prompts";
import { generateStructured } from "../../api-server/src/llm/providers";
import { studyExplanationSchema } from "../../api-server/src/llm/schemas";
import type { TokenUsage } from "../../api-server/src/llm/types";
import { book, pagesFor } from "./book";
import set from "./questions.json";

const args = process.argv;
const option = (name: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);

const models = [
  { model: "gemini-3.8-flash", key: process.env.GEMINI_API_KEY },
  { model: "gpt-6-luna", key: process.env.OPENAI_API_KEY },
  { model: "claude-haiku-4-5", key: process.env.ANTHROPIC_API_KEY },
].filter((entry): entry is { model: string; key: string } => !!entry.key);
const count = Math.min(set.questions.length, Number(option("--count")) || 10);
// Spread over the book rather than the first chapters
const questions = Array.from({ length: count }, (_, i) => set.questions[Math.floor((i * set.questions.length) / count)]);

const percent = (part: number, whole: number) => (whole === 0 ? "-" : `${Math.round((part / whole) * 100)}%`);
const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;
const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

const source = { ...book, type: "pdf" as const, text: "", pageCount: book.pages.length };
const saved: object[] = [];

async function evaluate(model: string, apiKey: string) {
  let usable = 0, quotes = 0, real = 0, rightSection = 0, cost = 0;
  const firstWords: number[] = [];
  const whole: number[] = [];

  for (const question of questions) {
    const started = performance.now();
    let first = 0;
    let usage: TokenUsage | undefined;
    try {
      const raw = await generateStructured({
        prompt: buildStudyPrompt(question.ask, [source]),
        schema: studyExplanationSchema,
        model,
        apiKey,
        images: [],
        signal: AbortSignal.timeout(120_000),
        onUsage: (reported) => (usage = reported),
        onPartial: () => (first ||= performance.now() - started),
      });
      const checked = withGroundedCitations(normalizeExplanation(raw), [source]) as object;
      const { title, answerMarkdown, terms, sourceRefs } = ExplainStudyTopicResponse.parse({ ...checked, generatedAt: new Date().toISOString() });
      const right = pagesFor(question.pages);
      usable++;
      quotes += sourceRefs.length;
      real += sourceRefs.filter((ref) => ref.verified).length;
      if (sourceRefs.some((ref) => ref.verified && right.includes(ref.pageNumber))) rightSection++;
      firstWords.push(first);
      whole.push(performance.now() - started);
      saved.push({ model, ...question, title, answerMarkdown, terms: terms.map(({ term }) => term), sourceRefs });
    } catch (error) {
      saved.push({ model, ...question, failed: String(error) });
    }
    if (usage) cost += calculateTokenCostMicros(model, usage);
  }

  return {
    model,
    usable: percent(usable, count),
    "quotes found in the book": percent(real, quotes),
    "cites the right section": percent(rightSection, count),
    "first words": seconds(median(firstWords)),
    "whole answer": seconds(median(whole)),
    "cost each": `$${(cost / 1e6 / count).toFixed(4)}`,
  };
}

async function main() {
  if (models.length === 0) return console.log("Set GEMINI_API_KEY, OPENAI_API_KEY or ANTHROPIC_API_KEY first.");

  const estimate = models.reduce((sum, { model }) => {
    const rate = MODEL_TOKEN_RATES_USD_PER_1M[model];
    return sum + (count * ((MAX_SOURCE_CHARS / 4) * rate.input + 1500 * rate.output)) / 1e6;
  }, 0);
  console.log(`${count} questions to ${models.map(({ model }) => model).join(", ")}: about $${estimate.toFixed(2)}.`);
  if (!args.includes("--yes")) return console.log("Add --yes to run it.");

  console.table(await Promise.all(models.map(({ model, key }) => evaluate(model, key))));
  const out = option("--out") ?? fileURLToPath(new URL("answers.json", import.meta.url));
  await writeFile(out, JSON.stringify(saved, null, 2));
  console.log(`Answers saved to ${out} for grading by hand.`);
}

await main();
