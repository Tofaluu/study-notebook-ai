# Design decisions

The four that shape the product most are in the [README](../README.md#design-decisions). These are the rest.

## One OpenAPI spec is the source of truth

[`lib/api-spec/openapi.yaml`](../lib/api-spec/openapi.yaml) generates both the types and endpoints the frontend uses and the Zod schemas the server validates with, so client and server can't drift apart.

## A provider adapter per vendor

Each vendor enforces structured output differently: OpenAI uses `json_schema` with `strict: true`, Anthropic uses a tool whose `input_schema` is the response schema (with a fallback when the model answers in plain text), and Gemini uses a `responseSchema` (which rejects `additionalProperties`, so it is stripped). Each adapter in [`artifacts/api-server/src/llm`](../artifacts/api-server/src/llm) implements the same `buildRequest` / `extractText` interface, so adding a provider doesn't touch the routes.

## Failures are never answers

A refused or failed question returns a real status and a code (`missing_key`, `rate_limited`, `bad_reply`…). The question stays in the notebook with a way to fix it, even after a reload.

## Repair, then validate

Models occasionally drift from the requested shape, for example by returning a string instead of an array or echoing the schema itself. [`normalizeExplanation`](../artifacts/api-server/src/llm/normalize.ts) repairs the known failure modes before a strict Zod parse.

## Edits aren't lost

Cloud saves run one at a time, and a notebook counts as saved only once the database accepts it. Failed saves are retried with the newest version, and guest notebooks stay on the device until the account has them.

Each browser tab writes only the notebooks it changed and tells the others, so two tabs can't overwrite each other's work. Two devices editing the same notebook at the same time is not handled: the later save wins.

## A demo that costs nothing to run

The first-visit notebook ships with pre-generated answers and a closed set of linked concept pages, served from the client without calling any model.
