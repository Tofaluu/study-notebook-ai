import type { LectureSource } from "@workspace/api-zod";
import { groundCitations, type Citation } from "@workspace/study-core";

function isCitation(value: unknown): value is Citation {
  if (typeof value !== "object" || value === null) return false;
  const ref = value as Record<string, unknown>;
  return (
    typeof ref.sourceId === "string" &&
    typeof ref.sourceName === "string" &&
    Number.isInteger(ref.pageNumber) &&
    typeof ref.excerpt === "string"
  );
}

/** Replaces the model's citations with ones checked against the lectures; one malformed citation can't fail the answer. */
export function withGroundedCitations(explanation: unknown, sources: LectureSource[]): unknown {
  if (typeof explanation !== "object" || explanation === null) return explanation;
  const { sourceRefs } = explanation as { sourceRefs?: unknown };
  return {
    ...explanation,
    sourceRefs: groundCitations(Array.isArray(sourceRefs) ? sourceRefs.filter(isCitation) : [], sources),
  };
}
