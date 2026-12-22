import { describe, expect, it } from "vitest";
import { checkResult, placeAnswer, readQuiz } from "./quiz";

const reply = (over: object = {}) => ({
  question: "What is a stack?",
  correctOption: "Last in, first out",
  wrongOptions: ["First in, first out", "Sorted", "Random"],
  explanation: "The newest item leaves first.",
  ...over,
});

describe("readQuiz", () => {
  it("keeps track of the right answer wherever it lands", () => {
    for (const roll of [0, 0.3, 0.6, 0.99]) {
      const [item] = readQuiz({ questions: [reply()] }, () => roll);
      expect(item.options).toHaveLength(4);
      expect(item.options[item.answerIndex]).toBe("Last in, first out");
    }
  });

  it.each([
    ["the right answer listed twice", { wrongOptions: ["last in, first out", "Sorted", "Random"] }],
    ["two equal wrong answers", { wrongOptions: ["Sorted", "Sorted", "Random"] }],
    ["too few choices", { wrongOptions: ["Sorted"] }],
    ["no explanation", { explanation: "" }],
    ["no question", { question: 7 }],
  ])("drops a question with %s", (_, over) => {
    expect(readQuiz({ questions: [reply(over), reply()] })).toHaveLength(1);
  });

  it("survives replies that are not a quiz", () => {
    for (const raw of [null, "text", {}, { questions: "none" }, { questions: [null] }]) expect(readQuiz(raw)).toEqual([]);
  });
});

it("checkResult waits for every answer, then needs all of them right", () => {
  const questions = [0, 1].map((at) => ({ question: "", explanation: "", ...placeAnswer("yes", ["no", "maybe"], at) }));
  expect(checkResult(undefined)).toBeUndefined();
  expect(checkResult({ questions, picks: [0, null] })).toBeUndefined();
  expect(checkResult({ questions, picks: [0, 1] })).toBe("known");
  expect(checkResult({ questions, picks: [0, 2] })).toBe("review");
});
