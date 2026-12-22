import type { CompiledNotebook } from './notebook';

/** The whole notebook as one Markdown file. */
export function toMarkdown({ title, updatedAt, chapters, conceptTabs, conceptFollowUpsMap, glossaryTerms, allCitedRefs }: CompiledNotebook): string {
  const lines: string[] = [];
  lines.push(`# ${title}`);
  lines.push(
    `*Compiled Study Notebook · ${new Date(updatedAt).toLocaleDateString()}*\n`
  );

  if (chapters.length > 0) {
    chapters.forEach((ch) => {
      const exp = ch.aiItem.explanation!;
      lines.push(`## ${exp.title}`);
      if (ch.question) {
        const singleLineQ = ch.question.replace(/\s+/g, ' ').trim();
        const shortQ =
          singleLineQ.length > 240 ? `${singleLineQ.slice(0, 240)}…` : singleLineQ;
        lines.push(`> **Prompt:** ${shortQ}\n`);
      }
      lines.push(`${exp.answerMarkdown}\n`);

      if (ch.followUps.length > 0) {
        ch.followUps.forEach((fu) => {
          lines.push(`### ${fu.explanation?.title || fu.question}`);
          lines.push(`> *“${fu.selectedText}”*`);
          lines.push(`> **Q:** ${fu.question}\n`);
          if (fu.explanation) {
            lines.push(`${fu.explanation.answerMarkdown}\n`);
          }
        });
      }
    });
  }

  if (conceptTabs.length > 0) {
    lines.push(`## Concept Pages\n`);
    conceptTabs.forEach((ct) => {
      lines.push(`### ${ct.explanation?.title || ct.term}`);
      if (ct.explanation) {
        if (ct.explanation.prerequisiteTerms?.length) {
          lines.push(
            `*Prerequisites: ${ct.explanation.prerequisiteTerms.join(', ')}*\n`
          );
        }
        lines.push(`${ct.explanation.answerMarkdown}\n`);
      }
      const childFollowUps = conceptFollowUpsMap.get(ct.id) || [];
      childFollowUps.forEach((fu) => {
        lines.push(`#### ${fu.explanation?.title || fu.question}`);
        lines.push(`> *“${fu.selectedText}”*\n`);
        if (fu.explanation) {
          lines.push(`${fu.explanation.answerMarkdown}\n`);
        }
      });
    });
  }

  if (glossaryTerms.length > 0) {
    lines.push(`## Glossary\n`);
    glossaryTerms.forEach((t) => {
      lines.push(`- **${t.term}**: ${t.plainDefinition}`);
    });
    lines.push('');
  }

  if (allCitedRefs.length > 0) {
    lines.push(`## Sources Cited\n`);
    allCitedRefs.forEach((ref) => {
      lines.push(`- **${ref.sourceName}** (p. ${ref.pageNumber}): *“${ref.excerpt}”*`);
    });
  }

  return lines.join('\n');
};
