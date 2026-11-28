import { findHeadings } from "../prep/obsidianNotes.js";

const LIST_ITEM_PATTERN = /^\s*(?:[-*+]|\d+[.)])\s/;

/**
 * Adds text at the end of a heading's section: after its last line that is not blank, before the next heading at the
 * same level or higher. Headings are matched without minding case, extra spaces or "#" marks; the front matter is
 * never searched.
 * @param text The note's text.
 * @param heading The heading, with or without its "#" marks.
 * @param addition The text to add.
 * @returns The new text, or null when the note has no such heading.
 */
export function appendUnderHeading(text: string, heading: string, addition: string): string | null {
  const lines = normalise(text).split("\n");
  const section = findSectionLines(lines, heading);
  if (section === null) {
    return null;
  }
  const sectionLines = lines.slice(section.start, section.end);
  const lastFilled = sectionLines.reduce((last, line, index) => (line.trim() === "" ? last : index), 0);
  const kept = sectionLines.slice(0, lastFilled + 1).join("\n");
  const isOnlyHeading = lastFilled === 0;
  const added = isOnlyHeading ? `${kept}\n${addition.trim()}` : joinBlocks(kept, addition.trim());
  const blankLinesAfter = section.end < lines.length ? [""] : [];
  const newLines = [
    ...lines.slice(0, section.start),
    ...added.split("\n"),
    ...blankLinesAfter,
    ...lines.slice(section.end),
  ];
  const joined = newLines.join("\n");
  return withNewlines(section.end < lines.length ? joined : `${joined.trimEnd()}\n`, text);
}

/**
 * Finds the lines of a heading's section, outside the front matter.
 * @param lines The note's lines.
 * @param heading The heading, with or without its "#" marks.
 * @returns The section's first line (the heading) and the line after its end, or null when there is no such heading.
 */
function findSectionLines(
  lines: readonly string[],
  heading: string,
): { readonly start: number; readonly end: number } | null {
  const bodyStart = bodyStartLine(lines);
  const headings = findHeadings(lines.slice(bodyStart).join("\n"));
  const wanted = comparableHeading(heading);
  const startIndex = headings.findIndex((found) => comparableHeading(found.text) === wanted);
  const start = headings[startIndex];
  if (start === undefined || wanted === "") {
    return null;
  }
  const end = headings.slice(startIndex + 1).find((found) => found.level <= start.level);
  return { start: bodyStart + start.lineIndex, end: end === undefined ? lines.length : bodyStart + end.lineIndex };
}

/**
 * Finds the first line after the front matter.
 * @param lines The note's lines.
 * @returns The index of the body's first line; 0 when there is no front matter.
 */
function bodyStartLine(lines: readonly string[]): number {
  if (lines[0]?.replace(/^\uFEFF/, "").trim() !== "---") {
    return 0;
  }
  const closing = lines.findIndex((line, index) => index > 0 && (line.trim() === "---" || line.trim() === "..."));
  return closing === -1 ? 0 : closing + 1;
}

/**
 * Writes a heading in the form headings are compared in.
 * @param heading The heading, with or without "#" marks.
 * @returns It without "#" marks, in lower case, with single spaces.
 */
function comparableHeading(heading: string): string {
  return heading
    .trim()
    .replace(/^#+\s*/, "")
    .replace(/\s+/g, " ")
    .toLowerCase();
}

/**
 * Joins two blocks of markdown: a list item that follows a list item goes on the next line, and anything else after a
 * blank line, so paragraphs don't run together.
 * @param before The text before, without trailing blank lines.
 * @param addition The text to add.
 * @returns The joined text.
 */
function joinBlocks(before: string, addition: string): string {
  if (before.trim() === "") {
    return addition;
  }
  const lastLine = before.split("\n").at(-1) ?? "";
  const continuesList = LIST_ITEM_PATTERN.test(lastLine) && LIST_ITEM_PATTERN.test(addition);
  return `${before}${continuesList ? "\n" : "\n\n"}${addition}`;
}

/**
 * Turns Windows line endings into plain ones.
 * @param text The text.
 * @returns The text with "\n" line endings.
 */
function normalise(text: string): string {
  return text.replace(/\r\n/g, "\n");
}

/**
 * Puts the original text's line endings back.
 * @param text The new text with "\n" line endings.
 * @param original The text as it was read.
 * @returns The new text with "\r\n" when the original used them.
 */
function withNewlines(text: string, original: string): string {
  return original.includes("\r\n") ? text.replace(/\n/g, "\r\n") : text;
}
