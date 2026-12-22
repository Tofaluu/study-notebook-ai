import { describe, expect, it } from "vitest";
import { selectPages, sourceLength } from "./relevance";

const filler = "The course continues with general remarks and administrative notes for students. ".repeat(10);
const lecture = (id: string, special: Record<number, string>) => ({
  id,
  name: `${id}.pdf`,
  pages: Array.from({ length: 40 }, (_, i) => ({ pageNumber: i + 1, text: `${special[i + 1] ?? ""} ${filler}` })),
});
const sources = [lecture("one", { 5: "Stacks are last in, first out." }), lecture("two", { 38: "Dijkstra finds shortest paths using a priority queue." })];
const picked = (result: typeof sources) => result.flatMap((s) => s.pages.map((p) => `${s.id}:${p.pageNumber}`));

describe("selectPages", () => {
  it("leaves lectures alone when they fit", () => {
    expect(selectPages(sources, "Dijkstra", 10_000_000)).toBe(sources);
  });

  it("finds the right page near the end of the last lecture, with its neighbours", () => {
    const pages = picked(selectPages(sources, "How does Dijkstra find the shortest path?", 4000));
    expect(pages).toEqual(expect.arrayContaining(["two:37", "two:38", "two:39"]));
  });

  it("stays within the limit and keeps lecture order", () => {
    const result = selectPages(sources, "stack or priority queues", 9000);
    expect(sourceLength(result)).toBeLessThanOrEqual(9000);
    expect(result.map((s) => s.id)).toEqual(["one", "two"]);
    for (const s of result) expect(s.pages.map((p) => p.pageNumber)).toEqual(s.pages.map((p) => p.pageNumber).sort((a, b) => a - b));
  });

  it("stays on the topic of earlier questions for a vague follow-up, and leaves it for a new one", () => {
    const earlier = "How does Dijkstra find the shortest path?";
    expect(picked(selectPages(sources, "Can you give me an example?", 4000, earlier))).toContain("two:38");
    expect(picked(selectPages(sources, "What are stacks?", 4000, earlier))).toContain("one:5");
  });

  it("starts from the beginning when nothing matches", () => {
    expect(picked(selectPages(sources, "zebra", 2000))[0]).toBe("one:1");
  });
});
