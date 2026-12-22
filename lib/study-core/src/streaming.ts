/**
 * Reads one string field out of JSON that is still arriving. Returns what has come so far, without a half-received
 * escape at the end, or undefined when the field hasn't started.
 */
export function readPartialString(json: string, key: string): string | undefined {
  const opening = new RegExp(`"${key}"\\s*:\\s*"`).exec(json);
  if (!opening) return undefined;

  const start = opening.index + opening[0].length;
  let end = start;
  while (end < json.length && json[end] !== '"') {
    if (json[end] !== "\\") {
      end += 1;
      continue;
    }
    const length = json[end + 1] === "u" ? 6 : 2;
    if (end + length > json.length) break;
    end += length;
  }

  try {
    return JSON.parse(`"${json.slice(start, end).replace(/[\n\r\t]/g, (c) => JSON.stringify(c).slice(1, -1))}"`) as string;
  } catch {
    return undefined;
  }
}

/** Holds back a formula or code span that hasn't closed yet, so raw LaTeX never flashes up while an answer streams. */
export function trimUnfinishedMarkdown(markdown: string): string {
  const fences = markdown.match(/^```/gm)?.length ?? 0;
  if (fences % 2 === 1) return markdown;

  const blocks = markdown.split("$$");
  if (blocks.length % 2 === 0) return blocks.slice(0, -1).join("$$").trimEnd();

  const lineStart = markdown.lastIndexOf("\n") + 1;
  const line = markdown.slice(lineStart);
  for (const mark of ["$", "`"]) {
    if ((line.split(mark).length - 1) % 2 === 1) return markdown.slice(0, lineStart + line.lastIndexOf(mark));
  }
  // Bold can be read before it ends, so it is closed early rather than held back. Maths and code may hold a real **
  const prose = line.replace(/\$[^$]*\$|`[^`]*`/g, (span) => "_".repeat(span.length));
  if ((prose.split("**").length - 1) % 2 === 0) return markdown.replace(/(?<!\*)\*$/, "");
  const bold = markdown.slice(lineStart + prose.lastIndexOf("**") + 2).replace(/\*$/, "").trimEnd();
  const before = markdown.slice(0, lineStart + prose.lastIndexOf("**"));
  return bold ? `${before}**${bold}**` : before;
}

/** What the API sends while it writes an answer, one JSON object per line. */
export type StudyStreamEvent<T = unknown> =
  | { type: "title"; title: string }
  | { type: "text"; text: string }
  | { type: "done"; result: T }
  | { type: "error"; error: string; code: string };

/** Splits a stream of bytes into lines, whatever way the network cut it up. */
export async function* readLines(body: AsyncIterable<Uint8Array>): AsyncGenerator<string> {
  const decoder = new TextDecoder();
  let buffer = "";
  for await (const chunk of body) {
    buffer += decoder.decode(chunk, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? "";
    yield* lines;
  }
  buffer += decoder.decode();
  if (buffer) yield buffer;
}

// LaTeX commands that start with \n; a letter after them would make it a different word
const LATEX_N_COMMANDS = "abla|atural|cong|e|earrow|eg|eq|ewline|exists|geq|gtr|i|leq|less|mid|olimits|onumber|ot|otin|parallel|subseteq|supseteq|u|warrow";
const ESCAPED_NEWLINE = new RegExp(`\\\\n(?!(?:${LATEX_N_COMMANDS})(?![a-zA-Z]))`, "g");

/** Turns a literal "\\n" back into a line break when a model escaped its answer twice, leaving \\nabla and \\neq alone. */
export function repairEscapedNewlines(markdown: string): string {
  if (markdown.includes("\\n") && !markdown.includes("\n")) return markdown.replace(ESCAPED_NEWLINE, "\n");
  return markdown.replace(/\\n\\n/g, "\n\n");
}
