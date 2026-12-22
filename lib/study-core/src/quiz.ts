import { repairEscapedNewlines } from "./streaming";

export interface QuizItem {
  question: string;
  options: string[];
  answerIndex: number;
  explanation: string;
}

/** Puts the right answer at a chosen place among the wrong ones. */
export function placeAnswer(correct: string, wrong: string[], at: number): Pick<QuizItem, "options" | "answerIndex"> {
  const answerIndex = Math.max(0, Math.min(at, wrong.length));
  return { options: [...wrong.slice(0, answerIndex), correct, ...wrong.slice(answerIndex)], answerIndex };
}

/**
 * Reads the questions out of a model's reply. The model names the right answer in words instead of by position, since
 * models miscount and like to put it first; its place is picked here. Questions that can't be answered fairly, such
 * as ones with the right answer listed twice, are dropped.
 */
export function readQuiz(raw: unknown, random: () => number = Math.random): Array<QuizItem & { sourceRefs: unknown }> {
  const list = (raw as { questions?: unknown } | null)?.questions;
  const text = (value: unknown) => (typeof value === "string" ? repairEscapedNewlines(value).trim() : "");

  return (Array.isArray(list) ? list : []).flatMap((entry: Record<string, unknown> | null) => {
    const question = text(entry?.question);
    const correct = text(entry?.correctOption);
    const explanation = text(entry?.explanation);
    const others = Array.isArray(entry?.wrongOptions) ? entry.wrongOptions.map(text).filter(Boolean) : [];
    const seen = new Set([correct.toLowerCase()]);
    const isFair = others.every((option) => !seen.has(option.toLowerCase()) && seen.add(option.toLowerCase()));
    if (!question || !correct || !explanation || others.length < 2 || !isFair) return [];
    const wrong = others.slice(0, 3);
    return [{ question, explanation, sourceRefs: entry?.sourceRefs, ...placeAnswer(correct, wrong, Math.floor(random() * (wrong.length + 1))) }];
  });
}

export type CheckResult = "known" | "review";

/** How a finished check went; undefined until every question is answered. */
export function checkResult(quiz: { questions: QuizItem[]; picks: Array<number | null> } | undefined): CheckResult | undefined {
  if (!quiz || quiz.questions.length === 0 || quiz.questions.some((_, i) => quiz.picks[i] == null)) return undefined;
  return quiz.questions.every((question, i) => quiz.picks[i] === question.answerIndex) ? "known" : "review";
}
