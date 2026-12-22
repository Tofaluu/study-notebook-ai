import { expect, it } from 'vitest';
import { DEMO_CONCEPTS, DEMO_SOURCE } from './demo';
import { getDemoQuiz } from './demo-quizzes';

it.each(Object.keys(DEMO_CONCEPTS))('the demo can check "%s", with quotes that are really in the lecture', (term) => {
  const questions = getDemoQuiz([DEMO_SOURCE], term)!;
  expect(questions).toHaveLength(3);
  for (const { options, sourceRefs } of questions) {
    expect(new Set(options).size).toBe(4);
    expect(sourceRefs[0].verified).toBe(true);
  }
  // Always the same place would give the answer away
  expect(new Set(questions.map((question) => question.answerIndex)).size).toBe(3);
});
