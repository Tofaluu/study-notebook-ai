import type { LectureSource, QuizQuestion } from '@workspace/api-client-react';
import { conceptKey, placeAnswer } from '@workspace/study-core';
import { cite, DEMO_SOURCE_ID } from './demo';

// Written by hand, so the demo can be checked without a key.
const ask = (at: number, question: string, correct: string, wrong: string[], explanation: string, page: number, quote: string): QuizQuestion => ({
  question,
  explanation,
  sourceRefs: [cite(page, quote)],
  ...placeAnswer(correct, wrong, at),
});

const LAYOUT = 'IEEE 754 double precision stores 1 sign bit, 11 exponent bits and 52 fraction bits';
const IMPLICIT = 'giving a 53-bit significand once the implicit leading 1 is counted.';
const EXPANSION = 'Many decimal fractions such as 0.1 have infinite binary expansions';
const NEAREST = 'Every real number x in range is rounded to the nearest double';
const EPSILON = 'is the gap between 1 and the next larger double.';
const ROUNDOFF = 'The unit roundoff u = ε_mach / 2 bounds the relative error of a single rounding.';
const CANCEL = 'Subtracting nearly equal numbers cancels their leading digits and leaves mostly rounding error.';

const QUIZZES: Record<string, QuizQuestion[]> = {
  'ieee 754': [
    ask(2, 'How are the 64 bits of a double divided?', '1 sign, 11 exponent, 52 fraction', ['1 sign, 8 exponent, 55 fraction', '2 sign, 10 exponent, 52 fraction', '1 sign, 15 exponent, 48 fraction'], 'One bit gives the sign, 11 scale the number, and 52 hold its digits.', 1, LAYOUT),
    ask(0, 'Two different computers both print 0.30000000000000004 for 0.1 + 0.2. Why do they agree?', 'The standard fixes how numbers are stored and rounded', ['Both CPUs have the same hardware bug', 'The error is random but small', 'Both convert the numbers to decimal first'], 'The same format and the same rounding rule give the same result everywhere.', 2, NEAREST),
    ask(3, 'What does the exponent field do?', 'It scales the number by a power of 2', ['It counts the decimal places', 'It stores the sign', 'It holds the rounding error'], 'The digits live in the fraction. The exponent only moves the binary point.', 1, LAYOUT),
  ],
  significand: [
    ask(1, 'A double stores 52 fraction bits. Why does it have 53 bits of precision?', 'The leading 1 is always there, so it isn’t stored', ['The sign bit is counted too', 'One bit is borrowed from the exponent', 'It rounds up to an odd number'], 'Every normalized number starts with 1, so that bit comes for free.', 1, IMPLICIT),
    ask(3, 'In binary, $12 = 1.1_2 \\times 2^3$. What is its significand?', '$1.5$', ['$12$', '$3$', '$8$'], '$1.1_2$ is $1 + \\tfrac{1}{2} = 1.5$. The $3$ is the exponent.', 1, 'A normalized floating-point number has the form'),
    ask(0, 'What happens to a number that needs more than 53 significant bits?', 'It is rounded to the nearest double', ['The program stops with an error', 'It is stored in two doubles', 'It becomes zero'], 'There is no room for the extra bits, so the closest double is stored instead.', 2, NEAREST),
  ],
  'binary fraction': [
    ask(1, 'Which of these can a double store exactly?', '0.375', ['0.1', '0.2', '0.3'], '$0.375 = \\tfrac{3}{8}$, and 8 is a power of 2. The others have a factor of 5 in the denominator.', 2, EXPANSION),
    ask(2, 'What is $0.101_2$ in decimal?', '$0.625$', ['$0.101$', '$0.5$', '$1.25$'], 'The places are worth $\\tfrac{1}{2}$, $\\tfrac{1}{4}$ and $\\tfrac{1}{8}$, so this is $0.5 + 0.125$.', 1, 'A normalized floating-point number has the form'),
    ask(0, 'Why does $\\tfrac{1}{10}$ repeat forever in binary?', 'Its denominator has a factor of 5', ['It is smaller than $\\tfrac{1}{2}$', '10 is an even number', 'Doubles only have 64 bits'], 'Only denominators that are powers of 2 end in binary, and $10 = 2 \\times 5$.', 2, EXPANSION),
  ],
  'rounding error': [
    ask(3, 'What is a rounding error?', 'The gap between a real number and the value stored for it', ['A mistake in the program’s code', 'The gap between 1 and the next double', 'A number too large to store'], 'Doubles are a finite set of points, so most real numbers are moved to the nearest one.', 2, NEAREST),
    ask(0, 'In $\\mathrm{fl}(x) = x(1 + \\delta)$, what is $\\delta$?', 'The relative error of the rounding', ['The number of bits lost', 'The stored value', 'The exponent'], '$\\delta$ says how far off the stored value is, as a fraction of $x$.', 2, 'fl(x) = x(1 + δ) with |δ| ≤ u.'),
    ask(1, 'How large can the relative error of one rounding be?', 'Half of machine epsilon', ['Machine epsilon squared', 'Exactly 1%', 'There is no limit'], 'The nearest double is at most half a gap away.', 3, ROUNDOFF),
  ],
  'machine epsilon': [
    ask(1, 'What does machine epsilon measure?', 'The gap between 1 and the next larger double', ['The smallest positive double', 'The largest double', 'The error of every calculation'], 'Far smaller numbers can be stored. Epsilon is about the spacing next to 1.', 3, EPSILON),
    ask(3, 'Why is it $2^{-52}$ for doubles?', 'The last of the 52 fraction bits is worth that much', ['There are 52 exponent values', 'It was measured on old hardware', 'Decimals have 52 digits'], 'Flipping the last fraction bit of 1 is the smallest step up you can take.', 1, LAYOUT),
    ask(2, 'What does $1 + 2^{-53}$ give in a double?', '$1$', ['$1 + 2^{-52}$', '$2^{-53}$', 'An error'], 'It lands halfway between two doubles, and the tie rounds back to 1.', 3, EPSILON),
  ],
  'relative error': [
    ask(0, 'The true value is 200 and you measured 198. What is the relative error?', '1%', ['2', '2%', '99%'], 'The error is 2, and $2 / 200 = 0.01$.', 4, 'a relative error of about 11%'),
    ask(2, 'Why describe floating-point accuracy with relative error?', 'The gaps between doubles grow with the numbers', ['It is always zero', 'It is faster to compute', 'Absolute error can be negative'], 'Large numbers are rounded by larger amounts, but by about the same fraction.', 3, ROUNDOFF),
    ask(3, 'A result has a relative error near $10^{-16}$. About how many digits are right?', '16', ['1', '10', '160'], 'Each factor of 10 in the relative error is about one digit.', 3, ROUNDOFF),
  ],
  'catastrophic cancellation': [
    ask(2, 'When does it happen?', 'When you subtract two nearly equal numbers', ['When you add two large numbers', 'When you divide by 2', 'When a number is stored twice'], 'The leading digits cancel, and what is left is mostly error.', 4, CANCEL),
    ask(1, 'Why does the relative error jump?', 'The result is tiny but the error stays the same size', ['The subtraction adds a large new error', 'The exponent overflows', 'The inputs are converted to integers'], 'The same small error is now compared with a much smaller number.', 4, CANCEL),
    ask(0, 'How can you compute $1 - \\cos x$ accurately for small $x$?', 'Use $2\\sin^2(x/2)$ instead', ['Round $\\cos x$ first', 'Compute it twice and average', 'Use a larger $x$'], 'It is the same value with no subtraction of nearly equal numbers.', 4, CANCEL),
  ],
};

export function getDemoQuiz(sources: LectureSource[], term: string): QuizQuestion[] | undefined {
  if (!sources.some((source) => source.id === DEMO_SOURCE_ID)) return undefined;
  return QUIZZES[conceptKey(term)];
}
