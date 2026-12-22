import { describe, expect, it } from "vitest";
import { readLines, readPartialString, repairEscapedNewlines, trimUnfinishedMarkdown } from "./streaming";

describe("readPartialString", () => {
  it("reads every prefix of a response without throwing, and only ever grows", () => {
    const answer = 'Line one\n\n$\\nabla f$ is "steep" \u2260 0 \\ done';
    const json = JSON.stringify({ title: "Gradients", answerMarkdown: answer, terms: [] });
    let previous = "";
    for (let i = 0; i <= json.length; i++) {
      const partial = readPartialString(json.slice(0, i), "answerMarkdown") ?? "";
      expect(partial.startsWith(previous)).toBe(true);
      expect(answer.startsWith(partial)).toBe(true);
      previous = partial;
    }
    expect(previous).toBe(answer);
  });

  it("waits for a whole unicode escape", () => {
    expect(readPartialString('{"title":"a\\u22', "title")).toBe("a");
    expect(readPartialString('{"title":"a\\u2260', "title")).toBe("a≠");
  });

  it("returns undefined before the field starts", () => {
    expect(readPartialString('{"tit', "title")).toBeUndefined();
  });
});

describe("trimUnfinishedMarkdown", () => {
  it.each([
    ["The gap is $\\varepsilon", "The gap is "],
    ["Before\n\n$$\nx = 1", "Before"],
    ["Use `Number.EPS", "Use "],
    ["Done: $x$ and `y`.", "Done: $x$ and `y`."],
    ["$$\nx\n$$\n\nAfter", "$$\nx\n$$\n\nAfter"],
    ["agree on **sequen", "agree on **sequen**"],
    ["agree on **", "agree on "],
    ["agree on **sequence*", "agree on **sequence**"],
    ["**Done** and `a ** b`", "**Done** and `a ** b`"],
  ])("%j becomes %j", (input, output) => expect(trimUnfinishedMarkdown(input)).toBe(output));
});

describe("readLines", () => {
  it("joins lines and characters split across chunks", async () => {
    const bytes = new TextEncoder().encode('{"a":"≠"}\n{"b":2}');
    async function* chunks() {
      for (const byte of bytes) yield Uint8Array.of(byte);
    }
    const lines: string[] = [];
    for await (const line of readLines(chunks())) lines.push(line);
    expect(lines).toEqual(['{"a":"≠"}', '{"b":2}']);
  });
});

describe("repairEscapedNewlines", () => {
  it("restores line breaks without breaking LaTeX that starts with \\n", () => {
    expect(repairEscapedNewlines(String.raw`Slope\n\n$\nabla f \neq 0$, $\nu$\nNext`)).toBe("Slope\n\n$\\nabla f \\neq 0$, $\\nu$\nNext");
  });
});
