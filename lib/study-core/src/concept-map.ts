import type { CheckResult } from "./quiz";
export interface MapPage {
  /** The answer, follow-up or concept page this came from */
  id: string;
  kind: "answer" | "follow-up" | "concept";
  title: string;
  /** What was clicked to open a concept page */
  term?: string;
  text?: string;
  links: Array<{ term: string; definition?: string }>;
  openedFrom?: string;
  /** False for a page that exists but hasn't been opened; its links are known, so they are drawn too */
  opened?: boolean;
  /** How the reader's check of this page went */
  check?: CheckResult;
}

export interface MapNode {
  id: string;
  kind: MapPage["kind"];
  label: string;
  definition?: string;
  opened: boolean;
  check?: CheckResult;
  /** The page to go to, when there is one already */
  pageId?: string;
  /** How many other concepts build on this one, by the arrows on the map */
  supports: number;
  /** The concepts this one builds on, by the same arrows */
  needs: string[];
}

export interface MapEdge {
  from: string;
  to: string;
}

export interface ConceptMap {
  nodes: MapNode[];
  edges: MapEdge[];
}

/** "Rounding errors" and "rounding error" are one concept. */
export function conceptKey(term: string): string {
  return term.trim().toLowerCase().replace(/\s+/g, " ").replace(/([^s])s$/, "$1");
}

/** The first plain sentence of an answer, for concepts that came without a definition. */
function firstSentence(markdown = ""): string | undefined {
  const paragraph = markdown.split(/\n\s*\n/).find((block) => /^[\p{L}*_"“]/u.test(block) && !block.includes("$"));
  const plain = paragraph?.replace(/[*_`]/g, "").replace(/\s+/g, " ").trim();
  return plain?.match(/^.*?[.!?](?=\s|$)/)?.[0] ?? plain;
}

/** Joins a notebook's pages into one graph: answers point to the concepts they use, concepts to what they build on. */
export function buildConceptMap(pages: MapPage[]): ConceptMap {
  const nodes = new Map<string, MapNode>();
  const edges = new Map<string, MapEdge>();
  const nodeIdOf = (page: MapPage) => (page.kind === "concept" ? `concept:${conceptKey(page.term ?? page.title)}` : page.id);

  for (const page of pages) {
    const id = nodeIdOf(page);
    const opened = page.opened ?? true;
    const existing = nodes.get(id);
    if (existing?.opened) continue;
    nodes.set(id, {
      id,
      kind: page.kind,
      label: page.kind === "concept" ? (page.term ?? page.title) : page.title,
      definition: page.kind === "concept" ? firstSentence(page.text) : undefined,
      opened,
      check: page.check,
      pageId: opened ? page.id : undefined,
      supports: 0,
      needs: [],
    });
  }

  const connect = (from: string, to: string) => {
    if (from !== to && nodes.has(from) && nodes.has(to)) edges.set(`${from}>${to}`, { from, to });
  };

  for (const page of pages) {
    for (const link of page.links) {
      const id = `concept:${conceptKey(link.term)}`;
      const node = nodes.get(id);
      if (!node) {
        nodes.set(id, { id, kind: "concept", label: link.term, definition: link.definition, opened: false, supports: 0, needs: [] });
      } else if (link.definition) {
        // A definition written for the purpose beats a sentence lifted from the page
        node.definition = link.definition;
      }
      connect(nodeIdOf(page), id);
    }
  }

  // A page nothing links to, such as a follow-up, hangs off the page it was opened from
  for (const page of pages) {
    const id = nodeIdOf(page);
    if (page.kind === "answer" || [...edges.values()].some((edge) => edge.to === id)) continue;
    const parent = pages.find((candidate) => candidate.id === page.openedFrom);
    if (parent) connect(nodeIdOf(parent), id);
  }

  const map = { nodes: [...nodes.values()], edges: [...edges.values()] };
  for (const { from, to } of withoutShortcuts(learningOrder(map).forward)) {
    nodes.get(from)!.needs.push(to);
    nodes.get(to)!.supports += 1;
  }
  return map;
}

/** The concepts a page uses. */
export function conceptsOn(map: ConceptMap, pageId: string): MapNode[] {
  const used = new Set(map.edges.filter((edge) => edge.from === pageId).map((edge) => edge.to));
  return map.nodes.filter((node) => node.kind === "concept" && used.has(node.id));
}

export interface Suggestion {
  node: MapNode;
  /** The concept that was checked and not known, when this is something it builds on */
  missed?: MapNode;
}

/**
 * What to do next: go over a concept that was checked and not known, then open a new one, then check one already read.
 * Within each, the concept most others build on comes first, since it makes the rest easier. When a missed concept
 * builds on something that is itself missed or unread, that comes first: it may be why.
 */
export function suggestNext(map: ConceptMap, among = map.nodes): Suggestion | undefined {
  const turn = (node: MapNode) => (node.check === "review" ? 0 : !node.opened ? 1 : 2);
  const inTurn = (nodes: MapNode[]) =>
    nodes
      .filter((node) => node.kind === "concept" && node.check !== "known")
      .sort((a, b) => turn(a) - turn(b) || b.supports - a.supports);

  const [first] = inTurn(among);
  if (!first) return undefined;
  let node = first;
  if (first.check === "review") {
    const byId = new Map(map.nodes.map((each) => [each.id, each]));
    const gapUnder = (above: MapNode) => inTurn(above.needs.map((id) => byId.get(id)!)).find((need) => turn(need) < 2);
    for (let below = gapUnder(node); below; below = below.check === "review" ? gapUnder(below) : undefined) node = below;
  }
  return node === first ? { node } : { node, missed: first };
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface MapLayout {
  boxes: Map<string, Box>;
  /** The links worth drawing all the time. The rest are implied by these, or run against the learning order. */
  path: MapEdge[];
}

const GAP_X = 28;
const ROW_GAP = 58;
const WRAPPED_ROW_GAP = 18;

/**
 * Sorts concepts so each comes before what it builds on. Models often say two ideas need each other, so there may be
 * no perfect order: ideas that lean on others go first, ideas others lean on go last, and links that still point
 * backwards are left out.
 */
function learningOrder(map: ConceptMap): { layerOf: Map<string, number>; forward: MapEdge[] } {
  const isConcept = new Set(map.nodes.filter((node) => node.kind === "concept").map((node) => node.id));
  const between = map.edges.filter((edge) => isConcept.has(edge.from) && isConcept.has(edge.to));
  const leaning = new Map<string, number>([...isConcept].map((id) => [id, 0]));
  for (const { from, to } of between) {
    leaning.set(from, leaning.get(from)! - 1);
    leaning.set(to, leaning.get(to)! + 1);
  }
  // Ties go by name, so opening a page never rearranges the map
  const order = [...isConcept].sort((a, b) => leaning.get(a)! - leaning.get(b)! || (a < b ? -1 : 1));
  const rank = new Map(order.map((id, i) => [id, i]));
  const forward = between.filter((edge) => rank.get(edge.from)! < rank.get(edge.to)!);

  // Row 0 is for questions; a concept sits one row below the lowest thing that needs it
  const layerOf = new Map(map.nodes.map((node) => [node.id, isConcept.has(node.id) ? 1 : 0]));
  for (const id of order) {
    for (const edge of forward) {
      if (edge.from === id) layerOf.set(edge.to, Math.max(layerOf.get(edge.to)!, layerOf.get(id)! + 1));
    }
  }
  return { layerOf, forward };
}

/** Drops a link when a longer way round already makes the same point. */
function withoutShortcuts(edges: MapEdge[]): MapEdge[] {
  const next = new Map<string, string[]>();
  for (const { from, to } of edges) next.set(from, [...(next.get(from) ?? []), to]);
  const reaches = (from: string, to: string, seen = new Set<string>()): boolean =>
    (next.get(from) ?? []).some((id) => {
      if (id === to) return true;
      if (seen.has(id)) return false;
      seen.add(id);
      return reaches(id, to, seen);
    });
  return edges.filter(({ from, to }) => !(next.get(from) ?? []).some((id) => id !== to && reaches(id, to)));
}

/**
 * Lays the map out as a path to read: questions on top, foundations at the bottom. Rows wider than `maxWidth` wrap.
 * The same notebook always gives the same map.
 */
export function layoutMap(
  map: ConceptMap,
  sizes: Map<string, { width: number; height: number }>,
  maxWidth: number,
): MapLayout {
  const { layerOf, forward } = learningOrder(map);
  const kindOf = new Map(map.nodes.map((node) => [node.id, node.kind]));
  const fromQuestions = map.edges.filter((edge) => kindOf.get(edge.from) !== "concept" && kindOf.get(edge.to) === "concept");
  const path = withoutShortcuts([...fromQuestions, ...forward]);

  const rows: string[][] = [];
  for (const node of map.nodes) (rows[layerOf.get(node.id)!] ??= []).push(node.id);

  const boxes = new Map<string, Box>(
    map.nodes.map((node) => [node.id, { x: 0, y: 0, ...(sizes.get(node.id) ?? { width: 120, height: 36 }) }]),
  );
  const rowWidth = (row: string[]) => row.reduce((sum, id) => sum + boxes.get(id)!.width, GAP_X * (row.length - 1));

  let y = 0;
  for (const row of rows.filter(Boolean)) {
    // Each concept wants to sit under whatever leads to it
    const wanted = new Map(row.map((id) => {
      const parents = path.filter((edge) => edge.to === id).map((edge) => boxes.get(edge.from)!.x);
      return [id, parents.length > 0 ? parents.reduce((a, b) => a + b, 0) / parents.length : 0];
    }));
    const byName = (a: string, b: string) => (kindOf.get(a) === "concept" ? (a < b ? -1 : 1) : 0);
    const sorted = [...row].sort((a, b) => Math.round(wanted.get(a)! - wanted.get(b)!) || byName(a, b));
    const lines = Math.max(1, Math.ceil(rowWidth(sorted) / maxWidth));
    const perLine = Math.ceil(sorted.length / lines);

    for (let start = 0; start < sorted.length; start += perLine) {
      const line = sorted.slice(start, start + perLine);
      const height = Math.max(...line.map((id) => boxes.get(id)!.height));
      let x = 0;
      let drift = 0;
      for (const id of line) {
        const box = boxes.get(id)!;
        box.x = x + box.width / 2;
        box.y = y + height / 2;
        x += box.width + GAP_X;
        drift += (wanted.get(id)! - box.x) / line.length;
      }
      for (const id of line) boxes.get(id)!.x += drift;
      y += height + (start + perLine < sorted.length ? WRAPPED_ROW_GAP : ROW_GAP);
    }
  }
  return { boxes, path };
}

/** The straight up-and-down stretches a line takes to get down past the rows between two boxes without touching them. */
export function gapsBetween(boxes: Iterable<Box>, from: Box, to: Box): Array<{ x: number; top: number; bottom: number }> {
  const start = from.y + from.height / 2;
  const end = to.y - to.height / 2;
  const rows = new Map<number, Box[]>();
  for (const box of boxes) {
    if (box.y - box.height / 2 > start && box.y + box.height / 2 < end) rows.set(box.y, [...(rows.get(box.y) ?? []), box]);
  }

  let x = from.x;
  let y = start;
  return [...rows.entries()].sort(([a], [b]) => a - b).map(([rowY, row]) => {
    row.sort((a, b) => a.x - b.x);
    const left = (box: Box) => box.x - box.width / 2;
    const right = (box: Box) => box.x + box.width / 2;
    const openings = row.slice(1).map((box, i) => (right(row[i]) + left(box)) / 2);
    const clear = GAP_X / 2;
    // Outside the row there is all the room there is, so the line can keep to its own way there
    const wanted = x + ((to.x - x) * (rowY - y)) / (end - y);
    openings.push(Math.min(wanted, left(row[0]) - clear), Math.max(wanted, right(row[row.length - 1]) + clear));
    x = openings.reduce((best, at) => (Math.abs(at - wanted) < Math.abs(best - wanted) ? at : best));
    const reach = Math.max(...row.map((box) => box.height)) / 2;
    y = rowY + reach;
    return { x, top: rowY - reach, bottom: y };
  });
}

/** Where a line from the middle of a box towards a point leaves the box. */
export function edgeOfBox(box: Box, towards: { x: number; y: number }, padding = 0): { x: number; y: number } {
  const x = towards.x - box.x;
  const y = towards.y - box.y;
  const scale = Math.min(
    (box.width / 2 + padding) / (Math.abs(x) || 0.001),
    (box.height / 2 + padding) / (Math.abs(y) || 0.001),
    1,
  );
  return { x: box.x + x * scale, y: box.y + y * scale };
}
