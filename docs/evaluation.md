# Evaluation

`pnpm run eval` measures the two parts that decide what the model sees and what you are told about its quotes, using a real 244-page textbook ([*Think Python*](https://greenteapress.com/wp/think-python-2e/), 470,000 characters). The [40 questions](../artifacts/concept-graph/eval/questions.json) were written from the table of contents and committed before the first run.

| Every page of the section that answers the question was sent | First pages only | Ranked pages |
|---|---|---|
| 180,000 characters, the app's limit (38% of the book) | 40% | **100%** |
| 60,000 characters (13%) | 0% | 83% |
| 20,000 characters (4%) | 0% | 68% |

Most misses at 60,000 characters still send part of the section. The one complete miss shows where word matching gives out: "make the plus sign work on my own objects" never finds the pages on *operator overloading*.

Real questions come mid-chat, so each one was also asked right after an answer about a different section:

| At the app's limit | Whole chat as the search | Question first, earlier questions weighed less |
|---|---|---|
| A question on a new topic | 48% | **98%** |
| "Can you give me an example?" | – | **95%** (40% without the earlier question) |

The first column is how the app used to work. Long answers drowned out the new question, and measuring it is what fixed it.

| Citation check, 256 sentences from the book | |
|---|---|
| Real quotes accepted | 256 of 256 |
| Wrong page number corrected | 256 of 256 |
| Quotes with one word changed, flagged | 253 of 253 |
| Quotes starting partway into a word ("able" from "unable"), flagged | 116 of 116 |

The same for every line of code or maths in the book:

| Citation check, 1,305 lines | |
|---|---|
| Real lines accepted | 1,286 of 1,305 |
| Lines with one operator or decimal point changed, flagged | 1,303 of 1,305 |

The rejected lines, such as `t = [1, 2, 3]`, are too short to prove where they came from. The two that got through are not mistakes: changing `<` to `>` in `if word < 'banana'` gives a line that is also on that page.

These checks show a quote is really in the lecture. They can't show that it supports what the answer says.

This does not measure how good the written explanations are. That needs paid model calls and people to judge them, and hasn't been done. `pnpm run eval:answers` is ready to do the paid part: it reports how many replies are usable, how many quotes are in the book, whether the right section is cited, speed and cost, and saves the answers to grade.
