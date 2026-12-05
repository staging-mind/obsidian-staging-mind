import { extractSection, findInlineTags, readFrontMatter, splitFrontMatter, tidyTag } from "../prep/obsidianNotes.js";
import { type HelpedQuestion, helpedQuestionsOf } from "./helpedQuestions.js";

export interface FrontMatterEntry {
  readonly key: string;
  readonly value: string;
}

export interface NoteAction {
  readonly lineIndex: number;
  readonly text: string;
  readonly isDone: boolean;
}

export interface QuestionCounts {
  readonly heard: number;
  readonly prompted: number;
}

export interface MeetingNoteContents {
  readonly path: string;
  readonly title: string;
  readonly date: string;
  readonly time: string | null;
  readonly length: string | null;
  readonly people: readonly string[];
  readonly projects: readonly string[];
  readonly tags: readonly string[];
  readonly frontMatter: readonly FrontMatterEntry[];
  readonly summary: string;
  readonly actions: readonly NoteAction[];
  readonly questions: readonly HelpedQuestion[];
  readonly decisions: readonly string[];
  readonly questionCounts: QuestionCounts | null;
}

export const TASK_LINE_PATTERN = /^(\s*[-*+]\s+\[)([ xX])(\]\s+)(.*?)\s*$/;

const DATED_FILE_NAME_PATTERN = /^(\d{4}-\d{2}-\d{2}) (.+)\.md$/i;
const DECISIONS_HEADING = "Decisions";
const NOTHING_WRITTEN = /^none\.?$/i;
const TIME_KEYS = ["time", "start", "started"] as const;
const LENGTH_KEYS = ["length", "duration"] as const;
const PEOPLE_KEYS = ["attendees", "people"] as const;

/**
 * Reads a meeting note Staging Mind wrote, for History: its title and date (from the file's name, or the front
 * matter), when it started and how long it ran when the front matter says, who was there, the projects in focus,
 * the front matter as key and value, the summary paragraph, the tasks with the line each sits on, the questions the
 * person needed help with, the decisions, and how many questions were heard and prompted.
 * @param path The note's path inside Staging Mind's folder, such as "Meetings/2026-11-12 Sprint review.md".
 * @param markdown The whole note.
 * @returns What the note says.
 */
export function readMeetingNote(path: string, markdown: string): MeetingNoteContents {
  const { frontMatterText, body } = splitFrontMatter(markdown);
  const { properties, tags } = readFrontMatter(frontMatterText);
  const fileName = DATED_FILE_NAME_PATTERN.exec(path.split("/").at(-1) ?? "");
  const bodyStart = markdown.split(/\r?\n/).length - body.split(/\r?\n/).length;
  return {
    path,
    title: fileName?.[2] ?? withoutExtension(path.split("/").at(-1) ?? path),
    date: firstValue(properties, ["date"])?.slice(0, 10) ?? fileName?.[1] ?? "",
    time: firstValue(properties, TIME_KEYS),
    length: firstValue(properties, LENGTH_KEYS),
    people: listValue(properties, PEOPLE_KEYS),
    projects: projectsOf(properties),
    tags: [...new Set([...tags, ...findInlineTags(body).map(tidyTag)])],
    frontMatter: Object.entries(properties).map(([key, value]) => ({
      key,
      value: typeof value === "string" ? value : value.join(", "),
    })),
    summary: summaryOf(body),
    actions: actionsOf(body, bodyStart),
    questions: helpedQuestionsOf(body),
    decisions: decisionsOf(body),
    questionCounts: questionCountsOf(properties),
  };
}

/**
 * Says whether a note carries a tag that keeps it out of sight: "personal" or the person's own hidden tag.
 * @param contents The note.
 * @param hiddenTag The person's hidden tag, or "" for none.
 * @returns True when it must never be shown.
 */
export function isHiddenNote(contents: Pick<MeetingNoteContents, "tags">, hiddenTag: string): boolean {
  const hidden = new Set(["personal", tidyTag(hiddenTag)].filter((tag) => tag !== ""));
  return contents.tags.some((tag) => hidden.has(tag));
}

/**
 * Finds the first property among several names that has a single value, such as "time" or "start".
 * @param properties The front matter.
 * @param keys The names, in the order they are preferred.
 * @returns The value, trimmed, or null when none is there.
 */
function firstValue(
  properties: Readonly<Record<string, string | readonly string[]>>,
  keys: readonly string[],
): string | null {
  for (const key of keys) {
    const value = properties[key];
    const text = typeof value === "string" ? value.trim() : (value?.[0]?.trim() ?? "");
    if (text !== "") {
      return text;
    }
  }
  return null;
}

/**
 * Reads the first of several list properties that is there, such as "attendees".
 * @param properties The front matter.
 * @param keys The names, in the order they are preferred.
 * @returns The items, without empty ones.
 */
function listValue(
  properties: Readonly<Record<string, string | readonly string[]>>,
  keys: readonly string[],
): readonly string[] {
  const key = keys.find((candidate) => properties[candidate] !== undefined);
  const value = key === undefined ? undefined : properties[key];
  const items = typeof value === "string" ? value.split(",") : (value ?? []);
  return items.map((item) => item.replace(/^\[\[|\]\]$/g, "").trim()).filter((item) => item !== "");
}

/**
 * Names the projects a meeting was about: the last part of each folder in focus, or the "project" property.
 * @param properties The front matter.
 * @returns The projects' names, each once.
 */
function projectsOf(properties: Readonly<Record<string, string | readonly string[]>>): readonly string[] {
  const focus = listValue(properties, ["focus"]).map((folder) => folder.split("/").filter(Boolean).at(-1) ?? "");
  const named = focus.length > 0 ? focus : listValue(properties, ["project", "projects"]);
  return [...new Set(named.filter((name) => name !== ""))];
}

/**
 * Takes the summary: the first paragraph before the first "##" heading that is not a title, a list or a quote.
 * @param body The note without its front matter.
 * @returns The paragraph on one line, or "" when there is none.
 */
function summaryOf(body: string): string {
  const beforeSections = body.split(/\r?\n(?=##\s)/)[0] ?? "";
  if (/^##\s/.test(beforeSections)) {
    return "";
  }
  const paragraphs = beforeSections.split(/\r?\n\s*\r?\n/).map((paragraph) => paragraph.trim());
  const summary = paragraphs.find((paragraph) => paragraph !== "" && !/^(#|[-*+]\s|>|\d+[.)]\s)/.test(paragraph));
  return (summary ?? "").replace(/\s*\r?\n\s*/g, " ");
}

/**
 * Lists the note's tasks, "- [ ] ..." and "- [x] ...", with the line of the whole note each sits on.
 * @param body The note without its front matter.
 * @param bodyStart The line of the whole note the body starts on.
 * @returns The tasks in order.
 */
function actionsOf(body: string, bodyStart: number): readonly NoteAction[] {
  return body.split(/\r?\n/).flatMap((line, index) => {
    const task = TASK_LINE_PATTERN.exec(line);
    return task === null ? [] : [{ lineIndex: bodyStart + index, text: task[4] ?? "", isDone: task[2] !== " " }];
  });
}

/**
 * Lists the decisions: the bullets under "## Decisions", leaving out "None.".
 * @param body The note without its front matter.
 * @returns The decisions; none when the note has no such section.
 */
function decisionsOf(body: string): readonly string[] {
  const section = extractSection(body, DECISIONS_HEADING);
  if (section === null) {
    return [];
  }
  return section
    .split(/\r?\n/)
    .slice(1)
    .flatMap((line) => {
      const bullet = /^[-*+]\s+(.+?)\s*$/.exec(line);
      const text = bullet?.[1] ?? "";
      return text === "" || NOTHING_WRITTEN.test(text) ? [] : [text];
    });
}

/**
 * Reads how many questions were heard in the meeting and how many the person asked prompts for, from
 * "questions_heard" and "questions_prompted".
 * @param properties The front matter.
 * @returns Both counts, or null when either is missing, not a whole number, or prompted is more than heard.
 */
function questionCountsOf(properties: Readonly<Record<string, string | readonly string[]>>): QuestionCounts | null {
  const heard = wholeNumber(firstValue(properties, ["questions_heard"]));
  const prompted = wholeNumber(firstValue(properties, ["questions_prompted"]));
  if (heard === null || prompted === null || heard === 0 || prompted > heard) {
    return null;
  }
  return { heard, prompted };
}

/**
 * Reads a whole number written in the front matter.
 * @param text The value, or null.
 * @returns The number, or null when it isn't one.
 */
function wholeNumber(text: string | null): number | null {
  return text !== null && /^\d+$/.test(text) ? Number(text) : null;
}

/**
 * Takes ".md" off a file's name.
 * @param fileName The name.
 * @returns The name without ".md".
 */
function withoutExtension(fileName: string): string {
  return fileName.replace(/\.md$/i, "");
}
