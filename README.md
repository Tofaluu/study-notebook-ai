# Study Notebook AI

[![CI](https://github.com/Tofaluu/study-notebook-ai/actions/workflows/ci.yml/badge.svg)](https://github.com/Tofaluu/study-notebook-ai/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**Lectures explain one word with three more you don't know. This notebook lets you click them.**

Ask about your lecture PDFs and every technical term in the answer opens its own short page, written for beginners and linked to the ideas *it* depends on. A map shows how everything connects, what you have checked you know, and what to learn next. Chat tools answer the question you asked; this one helps you find the ones you didn't know to ask. Each quote is checked against the lecture and opens on the page it came from.

**[Try the live app →](https://study.thomasliu.dev)** No sign-up or API key needed; a sample notebook loads on your first visit.

![Opening a term, following its prerequisites, viewing the concept map, and checking a quote on its lecture page](docs/demo.gif)

<table>
  <tr>
    <td width="50%"><img src="docs/screenshot-map.png" alt="The concept map: a question on top, the concepts it rests on below, with two already opened" /></td>
    <td width="50%"><img src="docs/screenshot-citation.png" alt="A citation opened beside the answer, with the quote highlighted on its lecture page" /></td>
  </tr>
  <tr>
    <td align="center"><sub>The concept map shows what to learn next</sub></td>
    <td align="center"><sub>Every quote is checked, and opens on its page</sub></td>
  </tr>
</table>

## Features

- **Clickable concepts.** Click an underlined term for its own page, then keep going down through its prerequisites. Highlight any passage, math included, to ask about just that part.
- **A concept map.** Your questions sit on top and the foundations at the bottom, with what you know, what needs another look, and what to do next.
- **Check yourself.** Each concept page ends with three questions. Every answer links to the lecture page behind it, and the result goes on the map.
- **Citations you can see.** Click one to open that page of the PDF, figures and all, with the quote marked. A quote that isn't in the lecture is labelled.
- **A study guide at the end.** **Read Notebook** turns a session into one document with a glossary and sources, and exports it as Markdown or a typeset PDF.

Also: OpenAI, Anthropic or Gemini models, with your own key if you like (kept in your browser, never stored on the server); notebooks that work as a guest and sync when you sign in; voice questions; dark mode and custom colors; a full phone layout.

## Does the grounding work?

`pnpm run eval` measures the two parts that decide what the model sees and what you are told about its quotes, using a real 244-page textbook ([*Think Python*](https://greenteapress.com/wp/think-python-2e/), 470,000 characters). The [40 questions](artifacts/concept-graph/eval/questions.json) were written from the table of contents and committed before the first run.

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

This does not measure how good the written explanations are. That needs paid model calls and people to judge them, and hasn't been done.

## Architecture

```mermaid
flowchart LR
    subgraph Browser["Browser (React + Vite)"]
        PDF["pdf.js<br/>page-by-page extraction"]
        UI["Notebook UI<br/>tabs · terms · follow-ups"]
        Hooks["Stream client<br/>(types from OpenAPI)"]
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

- **One OpenAPI spec is the source of truth.** [`lib/api-spec/openapi.yaml`](lib/api-spec/openapi.yaml) generates both the types and endpoints the frontend uses and the Zod schemas the server validates with, so client and server can't drift apart.
- **A provider adapter per vendor.** Each vendor enforces structured output differently: OpenAI uses `json_schema` with `strict: true`, Anthropic uses a tool whose `input_schema` is the response schema (with a fallback when the model answers in plain text), and Gemini uses a `responseSchema` (which rejects `additionalProperties`, so it is stripped). Each adapter in [`artifacts/api-server/src/llm`](artifacts/api-server/src/llm) implements the same `buildRequest` / `extractText` interface, so adding a provider doesn't touch the routes.
- **Streaming structured output.** Each provider streams JSON in its own event format. The adapters reduce all three to one growing string, the server reads the unfinished `answerMarkdown` field out of it and forwards the text as NDJSON, and the finished object is still repaired, checked and validated before it is saved. Stopping an answer cancels the provider request too.
- **Failures are never answers.** A refused or failed question returns a real status and a code (`missing_key`, `rate_limited`, `bad_reply`…). The question stays in the notebook with a way to fix it, even after a reload.
- **Repair, then validate.** Models occasionally drift from the requested shape, for example by returning a string instead of an array or echoing the schema itself. [`normalizeExplanation`](artifacts/api-server/src/llm/normalize.ts) repairs the known failure modes before a strict Zod parse.
- **The page is the unit of citation.** Text is extracted per page in the browser and sent as `[SOURCE id | name | PAGE n]` blocks within a 180k-character budget, and every citation in the reply is checked against that text: sources and pages that don't exist are dropped, a real quote filed under the wrong page is moved to the right one, and a quote found nowhere is labelled as inexact.
- **Long courses still fit.** When lectures are too long to send whole, [`relevance.ts`](lib/study-core/src/relevance.ts) ranks every page against the question (BM25) and sends the best ones in lecture order, so a fact on the last page of the last PDF is as reachable as one on the first. It is plain word matching: no embeddings or vector database to run, at the cost of missing pages that use entirely different words ([measured above](#does-the-grounding-work)).
- **Edits aren't lost.** Cloud saves run one at a time, and a notebook counts as saved only once the database accepts it. Failed saves are retried with the newest version, and guest notebooks stay on the device until the account has them.
- **A map you can read.** Models happily say that two ideas each depend on the other, so the prerequisite links contain loops and no strict order exists. [`concept-map.ts`](lib/study-core/src/concept-map.ts) ranks concepts by how much others lean on them, sets aside links that point backwards, and hides links a longer path already implies. The layout has no randomness, so the map stays put as you open pages.
- **A demo that costs nothing to run.** The first-visit notebook ships with pre-generated answers and a closed set of linked concept pages, served from the client without calling any model.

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
  study-core/        citation checking, stream parsing and the concept map, page ranking and quizzes; plain, tested functions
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

## Testing

```bash
pnpm run typecheck     # all packages
pnpm run test          # Vitest: citations, streaming, concept map, page ranking, quizzes, cloud saves, provider adapters, API routes, billing, exports
pnpm run test:e2e      # Playwright: demo, asking, retry and stop, PDF upload, follow-ups, map, quizzes, phone layout
```

`pnpm run eval` downloads the textbook on its first run and needs no API key.

Regenerate the client hooks and server schemas after editing the spec:

```bash
pnpm --filter @workspace/api-spec run codegen
```

## License

[MIT](LICENSE)
