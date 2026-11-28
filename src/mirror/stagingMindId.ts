import { readFrontMatter, splitFrontMatter } from "@stagingmind/domain/prep/obsidianNotes";

export const STAGINGMIND_ID_PROPERTY = "stagingmind_id";
export const STAGINGMIND_COPY_PROPERTY = "stagingmind_copy";
export const COPY_NOTICE = "Copy from Staging Mind. Edits here are replaced.";

const MIRROR_LINE_PATTERN = new RegExp(`^(${STAGINGMIND_ID_PROPERTY}|${STAGINGMIND_COPY_PROPERTY})\\s*:`);

/**
 * Reads the stagingmind_id a mirrored note carries in its front matter: the path of the account file it is a copy of.
 * Only notes that carry one are ever overwritten or removed by the mirror.
 * @param text The note's whole text.
 * @returns The id, or null when the note has none and so isn't Staging Mind's to change.
 */
export function readStagingMindId(text: string): string | null {
  const value = readFrontMatter(splitFrontMatter(text).frontMatterText).properties[STAGINGMIND_ID_PROPERTY];
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

/**
 * Puts the stagingmind_id at the top of a note's front matter, with a stagingmind_copy line saying edits to the copy
 * are replaced, replacing any there, and adds front matter when the note has none. The rest of the note is left
 * exactly as it was.
 * @param text The account file's text.
 * @param stagingMindId The account file's path.
 * @returns The text to write into the vault.
 */
export function withStagingMindId(text: string, stagingMindId: string): string {
  const mirrorLines = [
    `${STAGINGMIND_ID_PROPERTY}: ${JSON.stringify(stagingMindId)}`,
    `${STAGINGMIND_COPY_PROPERTY}: ${JSON.stringify(COPY_NOTICE)}`,
  ];
  const lines = text.replace(/^﻿/, "").split(/\r?\n/);
  const closingIndex =
    lines[0]?.trim() === "---"
      ? lines.findIndex((line, index) => index > 0 && (line.trim() === "---" || line.trim() === "..."))
      : -1;
  if (closingIndex === -1) {
    return `---\n${mirrorLines.join("\n")}\n---\n${text.replace(/^﻿/, "")}`;
  }
  const frontMatterLines = lines.slice(1, closingIndex).filter((line) => !MIRROR_LINE_PATTERN.test(line));
  return ["---", ...mirrorLines, ...frontMatterLines, ...lines.slice(closingIndex)].join("\n");
}
