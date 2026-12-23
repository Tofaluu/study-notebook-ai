# Study Notebook AI

[![CI](https://github.com/Tofaluu/study-notebook-ai/actions/workflows/ci.yml/badge.svg)](https://github.com/Tofaluu/study-notebook-ai/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**Every explanation uses three more words you don't know. This notebook lets you click them.**

Ask about anything you're studying. Key terms in the answer are underlined, and each one opens its own beginner-friendly page beside the one you were reading. Those pages have clickable terms too, so you can go as deep as you need, then step back to the exact spot you left. A concept map shows what you've explored.

Studying from lecture PDFs? Add them, and each quote is checked against the lecture and opens on the page it came from.

**[Try the live app →](https://study.thomasliu.dev)** No sign-up or API key needed; a sample notebook loads on your first visit.

![Opening a term, following the words on its page, viewing the concept map, and checking a quote on its lecture page](docs/demo.gif)

<table>
  <tr>
    <td width="50%"><img src="docs/screenshot-map.png" alt="The concept map: a question on top and the words from its answer below, with two already opened" /></td>
    <td width="50%"><img src="docs/screenshot-citation.png" alt="A citation opened beside the answer, with the quote highlighted on its lecture page" /></td>
  </tr>
  <tr>
    <td align="center"><sub>The concept map shows the words you have explored</sub></td>
    <td align="center"><sub>Every quote is checked, and opens on its page</sub></td>
  </tr>
</table>

## Features

- **Look a word up without losing your place.** Click an underlined word for its meaning in one sentence. Still lost? Its page opens beside the one you were reading, with your sentence marked, and you can keep going down from there. A trail shows how you got there, and Back returns you to the exact spot. Highlight any passage, math included, to ask about just that part.
- **A concept map.** The words from your questions and pages: which you have opened, which you know, and which need another look. It shows what is related, not what to learn first.
- **Check yourself.** Each concept page ends with three questions. Every answer links to the lecture page behind it, and the result goes on the map.
- **Citations you can see.** Click one to open that page of the PDF, figures and all, with the quote marked. A quote that isn't in the lecture is labelled.
- **A study guide at the end.** **Read Notebook** turns a session into one document with a glossary and sources, and exports it as Markdown or a typeset PDF.

Also: OpenAI, Anthropic or Gemini models, with your own key if you like (kept in your browser, never stored on the server); notebooks that work as a guest and sync when you sign in; voice questions; dark mode and custom colors; a full phone layout.

## Does the grounding work?

Tested on a real 244-page textbook with [40 questions](artifacts/concept-graph/eval/questions.json) committed before the first run:

| | Before | Now |
|---|---|---|
| The pages that answer the question reach the model, sending 38% of the book | 40% (first pages only) | **100%** |
| The same, mid-chat, after an answer on another topic | 48% (whole chat as the search) | **98%** |
| Quotes with one word changed are flagged | | **253 of 253**, with no real sentence rejected |
| Code and maths with one operator or decimal point changed is flagged | Missed (only letters and digits were compared) | **1,303 of 1,305**, but 19 real lines are too short to confirm |

The second row was a real bug: long answers drowned out the new question. [The full results](docs/evaluation.md) include smaller limits, where it misses more (83% when sending 13% of the book).

This does not measure how good the written explanations are. That needs paid model calls and people to judge them, and hasn't been done.

## Architecture

```mermaid
flowchart LR
    subgraph Browser["Browser (React + Vite)"]
        PDF["pdf.js<br/>page-by-page extraction"]
        UI["Notebook UI<br/>tabs · terms · follow-ups"]
        Hooks["API client<br/>(types from OpenAPI)"]
        IDB[("IndexedDB<br/>guest notebooks")]
    end

    subgraph API["API (Express 5)"]
        Zod["Zod request/response<br/>validation"]
        Adapters["Provider adapters"]
    end

    Spec["openapi.yaml"] -. Orval codegen .-> Hooks
    Spec -. Orval codegen .-> Zod
    PDF --> UI --> Hooks -- "JSON + user's key header" --> Zod --> Adapters
    Adapters --> OpenAI["OpenAI<br/>json_schema"]
    Adapters --> Anthropic["Anthropic<br/>tool input_schema"]
    Adapters --> Gemini["Gemini<br/>responseSchema"]
    UI <--> IDB
    UI <--> Supabase[("Supabase<br/>Auth + Postgres sync")]
```

### Design decisions

- **The page is the unit of citation.** Text is extracted per page in the browser and sent as `[SOURCE id | name | PAGE n]` blocks within a 180k-character budget, and every citation in the reply is checked against that text: sources and pages that don't exist are dropped, a real quote filed under the wrong page is moved to the right one, and a quote found nowhere is labelled as inexact.
- **Whole answers, not streamed ones.** Each reply is JSON holding the explanation, its key terms and its citations. An answer appears once all of it has been repaired, checked and validated, so terms are clickable and quotes are checked from the first moment you see it. The cost is a longer wait. Stopping an answer cancels the provider request too.
- **A map you can read.** Pages mention each other, so the links contain loops, and the map doesn't claim an order to learn things in. [`concept-map.ts`](lib/study-core/src/concept-map.ts) sorts words into rows by how often other pages mention them, sets aside links that point back up, and hides links a longer path already implies. The layout has no randomness, so the map stays put as you open pages.
- **Long courses still fit.** When lectures are too long to send whole, [`relevance.ts`](lib/study-core/src/relevance.ts) ranks every page against the question (BM25) and sends the best ones in lecture order, so a fact on the last page of the last PDF is as reachable as one on the first. It is plain word matching: no embeddings or vector database to run, at the cost of missing pages that use entirely different words ([measured here](docs/evaluation.md)).

More in [docs/design-decisions.md](docs/design-decisions.md): one OpenAPI spec for both sides, an adapter per AI provider, repairing model replies, errors that are never saved as answers, and how saves work across tabs and accounts.

## Tech stack

| Layer | Tools |
|---|---|
| Frontend | React 19, TypeScript, Vite, Tailwind CSS 4, Radix UI, TanStack Query, react-markdown + KaTeX, pdf.js |
| Backend | Node.js 24, Express 5, Zod |
| API contract | OpenAPI 3 + Orval (generated client types and Zod schemas) |
| Data | IndexedDB (guest), Supabase Auth + Postgres (signed-in sync) |
| AI providers | OpenAI, Anthropic, Google Gemini |
| Testing & CI | Vitest, Playwright, GitHub Actions |
| Tooling | pnpm workspaces monorepo |

## Project structure

```
artifacts/
  api-server/        Express API: routes, provider adapters, prompts, tests
  concept-graph/     React app: notebook UI, demo notebook, unit and Playwright e2e tests, eval
lib/
  api-spec/          openapi.yaml + Orval config (source of truth)
  api-zod/           generated Zod schemas used by the server
  api-client-react/  generated client types, plus the fetch layer (keys, auth, cold starts)
  study-core/        citation checking, reply repair and the concept map, page ranking and quizzes; plain, tested functions
```

## Running locally

Requires Node.js 24 and pnpm.

```bash
pnpm install

# Supabase publishable keys for the frontend
cat > artifacts/concept-graph/.env.local <<EOF
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_ANON_KEY=your-publishable-key
EOF

pnpm run dev           # API on :3000, web app on :5173 (proxies /api)
```

Open http://localhost:5173. The demo notebook works immediately; add an OpenAI, Anthropic, or Gemini key under **Settings → API Keys** to ask your own questions.

That is enough to use the app as a guest. For accounts and synced notebooks, run the files in [`supabase/migrations`](supabase/migrations) in order on your own Supabase project, and give the API `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`.

## Testing

```bash
pnpm run typecheck     # all packages
pnpm run test          # Vitest: citations, concept map, page ranking, quizzes, cloud saves, provider adapters, API routes, billing, exports
pnpm run test:e2e      # Playwright: demo, asking, retry and stop, PDF upload, follow-ups, map, quizzes, phone layout
```

`pnpm run eval` measures the grounding. It downloads the textbook on its first run and needs no API key. `pnpm run eval:answers` asks real models the same questions and saves the answers for grading; it prints the cost and stops unless you add `--yes`.

Regenerate the client hooks and server schemas after editing the spec:

```bash
pnpm --filter @workspace/api-spec run codegen
```

## License

[MIT](LICENSE)
