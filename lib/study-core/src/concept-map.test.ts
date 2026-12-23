import { describe, expect, it } from "vitest";
import { buildConceptMap, conceptKey, edgeOfBox, gapsBetween, layoutMap, type MapPage } from "./concept-map";

const pages: MapPage[] = [
  { id: "a1", kind: "answer", title: "Why floats are inexact", links: [{ term: "rounding error", definition: "The gap to the nearest float." }, { term: "Significand" }] },
  { id: "c1", kind: "concept", title: "Significand", term: "significand", text: "## What\n\nThe **significand** holds the digits. More.", links: [{ term: "rounding errors" }, { term: "binary fraction" }] },
  { id: "c2", kind: "concept", title: "Machine epsilon", term: "machine epsilon", links: [{ term: "rounding error" }, { term: "machine epsilon" }] },
  { id: "f1", kind: "follow-up", title: "Q: Why 53 bits?", links: [], openedFrom: "c1" },
];

describe("buildConceptMap", () => {
  const map = buildConceptMap(pages);
  const node = (label: string) => map.nodes.find((n) => conceptKey(n.label) === conceptKey(label))!;

  it("joins the same concept across pages, ignoring case and plurals", () => {
    expect(map.nodes.filter((n) => conceptKey(n.label) === "rounding error")).toHaveLength(1);
    expect(map.nodes.filter((n) => conceptKey(n.label) === "significand")).toHaveLength(1);
  });

  it("knows which concepts have been opened, and what they mean", () => {
    expect(node("significand")).toMatchObject({ opened: true, pageId: "c1", definition: "The significand holds the digits." });
    expect(node("rounding error")).toMatchObject({ opened: false, definition: "The gap to the nearest float." });
    expect(node("rounding error").pageId).toBeUndefined();
  });

  it("hangs a follow-up off the page it came from, and never links a concept to itself", () => {
    expect(map.edges).toContainEqual({ from: "concept:significand", to: "f1" });
    expect(map.edges.every((edge) => edge.from !== edge.to)).toBe(true);
  });
});

const big: MapPage[] = Array.from({ length: 30 }, (_, i) => ({
  id: `c${i}`, kind: "concept", title: `Concept ${i}`, term: `concept ${i}x`, links: [{ term: `concept ${(i * 7) % 30}x` }, { term: `concept ${(i * 3 + 1) % 30}x` }],
}));

describe("layoutMap", () => {
  const map = buildConceptMap(big);
  const sizes = new Map(map.nodes.map((n, i) => [n.id, { width: 90 + (i % 5) * 30, height: 36 }]));

  it("leaves no two concepts overlapping", () => {
    const boxes = [...layoutMap(map, sizes, 700).boxes.values()];
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const [a, b] = [boxes[i], boxes[j]];
        const apart = Math.abs(a.x - b.x) >= (a.width + b.width) / 2 || Math.abs(a.y - b.y) >= (a.height + b.height) / 2;
        expect(apart).toBe(true);
      }
    }
  });

  it("puts questions on top and each concept above the words on its page, even when pages mention each other", () => {
    const loop = buildConceptMap([
      { id: "a", kind: "answer", title: "Q", links: [{ term: "alpha" }, { term: "beta" }, { term: "gamma" }] },
      { id: "1", kind: "concept", title: "alpha", term: "alpha", links: [{ term: "beta" }, { term: "gamma" }] },
      { id: "2", kind: "concept", title: "beta", term: "beta", links: [{ term: "gamma" }] },
      { id: "3", kind: "concept", title: "gamma", term: "gamma", links: [{ term: "beta" }] },
    ]);
    const { boxes, path } = layoutMap(loop, new Map(), 900);
    const y = (id: string) => boxes.get(id)!.y;
    for (const edge of path) expect(y(edge.from)).toBeLessThan(y(edge.to));
    // The question already leads to beta and gamma through alpha
    expect(path.filter((edge) => edge.from === "a")).toEqual([{ from: "a", to: "concept:alpha" }]);
  });

  it("wraps rows that don't fit", () => {
    const { boxes } = layoutMap(map, sizes, 340);
    const xs = [...boxes.values()].map((box) => box.x);
    expect(Math.max(...xs) - Math.min(...xs)).toBeLessThan(700);
  });

  it("gives the same map whatever order the pages were opened in", () => {
    const shuffled = buildConceptMap([...big].reverse());
    const at = (boxes: Map<string, unknown>) => Object.fromEntries([...boxes].sort(([a], [b]) => (a < b ? -1 : 1)));
    expect(at(layoutMap(shuffled, sizes, 700).boxes)).toEqual(at(layoutMap(map, sizes, 700).boxes));
  });
});

it("edgeOfBox stops lines at the border", () => {
  expect(edgeOfBox({ x: 0, y: 0, width: 100, height: 40 }, { x: 200, y: 0 })).toEqual({ x: 50, y: 0 });
});

it("gapsBetween takes a line past every row between two boxes without touching a box", () => {
  for (const width of [340, 700, 1000]) {
    const sizes = new Map(big.map((page) => [`concept:${page.term}`, { width: 110, height: 38 }]));
    const { boxes, path } = layoutMap(buildConceptMap(big), sizes, width);
    let passed = 0;
    for (const edge of path) {
      for (const { x, top, bottom } of gapsBetween(boxes.values(), boxes.get(edge.from)!, boxes.get(edge.to)!)) {
        passed++;
        for (const box of boxes.values()) {
          if (box.y >= top && box.y <= bottom) expect(Math.abs(box.x - x)).toBeGreaterThan(box.width / 2);
        }
      }
    }
    expect(passed).toBeGreaterThan(0);
  }
});
