import { tidyVaultPath, withoutMarkdownExtension } from "../prep/obsidianNotes.js";
import { appendUnderHeading } from "./markdownSections.js";

export const MEETINGS_FOLDER_NAME = "Meetings";
export const TRANSCRIPTS_FOLDER_NAME = "Transcripts";
export const RELATED_HEADING = "Related";
export const UNTITLED_MEETING_TITLE = "Meeting";
export const MAXIMUM_FILE_NAME_CHARACTERS = 150;

const FORBIDDEN_NAME_CHARACTERS = /[\\/:*?"<>|#^[\]]/g;
const COLLISION_LIMIT = 1000;

export interface MeetingTranscriptFile {
  readonly title: string;
  readonly day: string;
  readonly startTime: string;
  readonly endTime: string;
  readonly speakerNames: readonly string[];
  readonly transcriptText: string;
  readonly meetingNoteLink: string | null;
}

/**
 * Makes a title safe to use as a note's file name in Obsidian: the characters Obsidian does not allow in names
 * (\ / : * ? " < > | # ^ [ ]) are removed, spaces are tidied, leading dots are dropped so the file is not hidden, and
 * very long titles are shortened.
 * @param title The title.
 * @param fallback The name to use when nothing is left; "Meeting" by default.
 * @returns The file name, without ".md".
 */
export function safeFileName(title: string, fallback: string = UNTITLED_MEETING_TITLE): string {
  const cleaned = title
    .replace(FORBIDDEN_NAME_CHARACTERS, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+/, "")
    .trim()
    .slice(0, MAXIMUM_FILE_NAME_CHARACTERS)
    .trim();
  return cleaned === "" ? fallback : cleaned;
}

/**
 * Finds a path that is not taken yet, adding " (2)", " (3)" and so on before ".md", so nothing is ever overwritten.
 * Paths are compared without minding case, as Windows and macOS do.
 * @param desiredPath The path wanted, ending in ".md".
 * @param isTaken Says whether a path is already used.
 * @returns The desired path, or the first free numbered one.
 * @throws Error when a thousand names are taken.
 */
export async function availablePath(desiredPath: string, isTaken: (path: string) => Promise<boolean>): Promise<string> {
  const base = withoutMarkdownExtension(desiredPath);
  for (let number = 1; number <= COLLISION_LIMIT; number += 1) {
    const candidate = number === 1 ? `${base}.md` : `${base} (${number}).md`;
    if (!(await isTaken(candidate))) {
      return candidate;
    }
  }
  throw new Error(`Every name like ${desiredPath} is taken.`);
}

/**
 * Builds the path a meeting note would like: "<folder>/<day> <title>.md".
 * @param folder The meetings folder.
 * @param day The meeting's day as "YYYY-MM-DD".
 * @param title The meeting's title.
 * @returns The path inside the vault, before checking it is free.
 */
export function meetingNotePath(folder: string, day: string, title: string): string {
  return tidyVaultPath(`${folder}/${day} ${safeFileName(title)}.md`);
}

/**
 * Builds the path a meeting's transcript would like: "<folder>/Transcripts/<day> <title> transcript.md".
 * @param folder The meetings folder.
 * @param day The meeting's day as "YYYY-MM-DD".
 * @param title The meeting's title.
 * @returns The path inside the vault, before checking it is free.
 */
export function transcriptNotePath(folder: string, day: string, title: string): string {
  return tidyVaultPath(`${folder}/${TRANSCRIPTS_FOLDER_NAME}/${day} ${safeFileName(title)} transcript.md`);
}

/**
 * Writes a wiki link to a note by its path, which always resolves even when two notes share a name, showing the
 * note's name.
 * @param path The note's path inside the vault.
 * @returns For example "[[Meetings/2026-11-06 Standup|2026-11-06 Standup]]".
 */
export function wikiLinkTo(path: string): string {
  const withoutExtension = withoutMarkdownExtension(path);
  const name = withoutExtension.split("/").at(-1) ?? withoutExtension;
  return withoutExtension === name ? `[[${name}]]` : `[[${withoutExtension}|${name}]]`;
}

/**
 * Adds a link to the transcript to the meeting note, under "## Related" when the note has that heading, or in a new
 * "## Transcript" section at the end otherwise.
 * @param markdown The meeting note.
 * @param transcriptLink The link to the transcript, written for where the files are.
 * @returns The meeting note with the link.
 */
export function withTranscriptLink(markdown: string, transcriptLink: string): string {
  const line = `- Transcript: ${transcriptLink}`;
  const underRelated = appendUnderHeading(markdown, RELATED_HEADING, line);
  return underRelated ?? `${markdown.trimEnd()}\n\n## Transcript\n${transcriptLink}\n`;
}

/**
 * Writes the transcript file: front matter, a title, when it happened, who spoke, a link to the meeting note when
 * there is one, then the whole transcript.
 * @param transcript The meeting's details and transcript text.
 * @returns The transcript note's markdown.
 */
export function transcriptMarkdown(transcript: MeetingTranscriptFile): string {
  const speakers = transcript.speakerNames.map((name) => JSON.stringify(name)).join(", ");
  return [
    "---",
    "type: meeting-transcript",
    `date: ${transcript.day}`,
    `speakers: [${speakers}]`,
    "---",
    `# ${transcript.title} transcript`,
    "",
    `${transcript.day}, ${transcript.startTime} to ${transcript.endTime}.`,
    ...(transcript.meetingNoteLink === null ? [] : [`Meeting note: ${transcript.meetingNoteLink}`]),
    "",
    transcript.transcriptText.trim(),
    "",
  ].join("\n");
}

/**
 * Writes a day as "YYYY-MM-DD" in the person's own time zone.
 * @param date The moment.
 * @returns The local day.
 */
export function localDay(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/**
 * Writes a time as "HH:MM" in the person's own time zone.
 * @param date The moment.
 * @returns The local time.
 */
export function localTime(date: Date): string {
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}
