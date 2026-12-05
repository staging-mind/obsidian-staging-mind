import { TASK_LINE_PATTERN, type NoteAction } from "./meetingNoteReading.js";

const TASK_BOX_PATTERN = /^(\s*[-*+]\s+\[)([ xX])(\])/;

/**
 * Ticks or unticks one task in a note as it is now, changing only that task's box. The task is looked for on the line
 * it was read from; when the note has changed since, as when it was edited in Obsidian, the one task with the same
 * text is used instead. Line endings are kept as they were.
 * @param markdown The note as it is now, read again just before writing.
 * @param action The task as it was read.
 * @param isDone True to tick it, false to untick it.
 * @returns The note with that box changed, or null when the task can't be found once, so nothing is written.
 */
export function withActionTicked(markdown: string, action: NoteAction, isDone: boolean): string | null {
  const lines = markdown.split("\n");
  const lineIndex = isTaskWithText(lines[action.lineIndex], action.text)
    ? action.lineIndex
    : onlyIndex(lines.flatMap((line, index) => (isTaskWithText(line, action.text) ? [index] : [])));
  if (lineIndex === null) {
    return null;
  }
  const line = lines[lineIndex] ?? "";
  const ticked = line.replace(TASK_BOX_PATTERN, `$1${isDone ? "x" : " "}$3`);
  return [...lines.slice(0, lineIndex), ticked, ...lines.slice(lineIndex + 1)].join("\n");
}

/**
 * Says whether a line is a task with the given text.
 * @param line The line, which may end with "\r".
 * @param text The task's text.
 * @returns True when it is that task.
 */
function isTaskWithText(line: string | undefined, text: string): boolean {
  const task = TASK_LINE_PATTERN.exec((line ?? "").replace(/\r$/, ""));
  return task !== null && (task[4] ?? "") === text;
}

/**
 * Gives the one index in a list, when there is exactly one.
 * @param indexes The indexes.
 * @returns The index, or null for none or several.
 */
function onlyIndex(indexes: readonly number[]): number | null {
  return indexes.length === 1 ? (indexes[0] ?? null) : null;
}
