// LaTeX commands that start with \n; a letter after them would make it a different word
const LATEX_N_COMMANDS = "abla|atural|cong|e|earrow|eg|eq|ewline|exists|geq|gtr|i|leq|less|mid|olimits|onumber|ot|otin|parallel|subseteq|supseteq|u|warrow";
const ESCAPED_NEWLINE = new RegExp(`\\\\n(?!(?:${LATEX_N_COMMANDS})(?![a-zA-Z]))`, "g");

/** Turns a literal "\\n" back into a line break when a model escaped its answer twice, leaving \\nabla and \\neq alone. */
export function repairEscapedNewlines(markdown: string): string {
  if (markdown.includes("\\n") && !markdown.includes("\n")) return markdown.replace(ESCAPED_NEWLINE, "\n");
  return markdown.replace(/\\n\\n/g, "\n\n");
}
