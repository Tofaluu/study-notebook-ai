// LaTeX commands that start with \n; a letter after them would make it a different word
const LATEX_N_COMMANDS = "abla|atural|cong|e|earrow|eg|eq|ewline|exists|geq|gtr|i|leq|less|mid|olimits|onumber|ot|otin|parallel|subseteq|supseteq|u|warrow";
const ESCAPED_NEWLINE = new RegExp(`\\\\n(?!(?:${LATEX_N_COMMANDS})(?![a-zA-Z]))`, "g");

/** "\\neq" escaped once too few arrives as a line break and "eq". Only endings that are never a word on their own. */
const BROKEN_COMMAND = /(\$[^$\n]*)\n((?:eq|abla|otin|geq|leq|earrow|subseteq|supseteq)(?![a-zA-Z])[^$\n]*\$)/g;

/** Turns a literal "\\n" back into a line break when a model escaped its answer twice, leaving \\nabla and \\neq alone. */
export function repairEscapedNewlines(markdown: string): string {
  markdown = markdown.replace(BROKEN_COMMAND, "$1\\n$2");
  if (markdown.includes("\\n") && !markdown.includes("\n")) return markdown.replace(ESCAPED_NEWLINE, "\n");
  return markdown.replace(/\\n\\n/g, "\n\n");
}
