import { extractSection } from "../prep/obsidianNotes.js";

export const HELPED_QUESTIONS_HEADING = "## Areas you struggled with";
export const NEEDED_HELP_QUESTIONS_HEADING = "## Questions you needed help with";
export const OLDER_HELPED_QUESTIONS_HEADING = "## Questions you asked for prompts on";

export interface QuestionPointer {
  readonly label: string | null;
  readonly text: string;
  readonly source: string | null;
}

export interface HelpedQuestion {
  readonly time: string;
  readonly question: string;
  readonly details: readonly string[];
  readonly flows: readonly string[];
  readonly pointers: readonly QuestionPointer[];
  readonly openedPointers: readonly string[];
  readonly wentDeeper: boolean;
}

export const OPENED_POINTER_DETAIL_PREFIX = "opened:";
export const WENT_DEEPER_DETAIL = "went deeper";

const QUESTION_LINE_PATTERN = /^[-*+]\s+(?:\[(\d{1,2}:\d{2}(?::\d{2})?)\]\s+)?(.+?)\s*$/;
const POINTER_LINE_PATTERN = /^\s+[-*+]\s+(.+?)\s*$/;
const FLOWS_PATTERN = /(?:\s+·)?\s+Flows:\s*(.*)$/;
const PART_SEPARATOR = " · ";
const LONGEST_POINTER_LABEL = 24;

/**
 * Reads the questions the person needed help with from a meeting note: each one's time ("" when the line has none),
 * the question, the details after it (such as "1 pointer", "6 pointers" or "opened: GiftsService.give"), the flows
 * it touched, the pointers under it, the pointers the person opened, and whether they went deeper, as notes written
 * before pointers could be opened say. Notes written
 * before the section was renamed, under "Questions you asked for prompts on" with "Flows: a, b" after the question,
 * are read too.
 * @param body The note's text without its front matter.
 * @returns The questions in the order they were asked; none when the note has no such section.
 */
export function helpedQuestionsOf(body: string): readonly HelpedQuestion[] {
  const section =
    [HELPED_QUESTIONS_HEADING, NEEDED_HELP_QUESTIONS_HEADING, OLDER_HELPED_QUESTIONS_HEADING]
      .map((heading) => extractSection(body, heading))
      .find((found) => found !== null) ?? null;
  if (section === null) {
    return [];
  }
  return section
    .split(/\r?\n/)
    .slice(1)
    .reduce<HelpedQuestion[]>((questions, line) => withLine(questions, line), []);
}

/**
 * Adds one line of the section to the questions read so far: a question line starts a new question, and an indented
 * bullet under one adds a pointer to it. Anything else is skipped.
 * @param questions The questions read so far.
 * @param line The line.
 * @returns The questions with the line added.
 */
function withLine(questions: HelpedQuestion[], line: string): HelpedQuestion[] {
  const questionLine = QUESTION_LINE_PATTERN.exec(line);
  if (questionLine !== null) {
    return [...questions, questionOf(questionLine[1] ?? "", questionLine[2] ?? "")];
  }
  const pointerLine = POINTER_LINE_PATTERN.exec(line);
  const last = questions.at(-1);
  if (pointerLine === null || last === undefined) {
    return questions;
  }
  const pointers = [...last.pointers, pointerOf(pointerLine[1] ?? "")];
  return [...questions.slice(0, -1), { ...last, pointers }];
}

/**
 * Reads one question line after its time: the question, then the details separated by " · ", with any flows at the end.
 * @param time The time it was asked, such as "18:42".
 * @param rest The text after the time.
 * @returns The question, with no pointers yet.
 */
function questionOf(time: string, rest: string): HelpedQuestion {
  const flowsMatch = FLOWS_PATTERN.exec(rest);
  const withoutFlows = flowsMatch === null ? rest : rest.slice(0, flowsMatch.index);
  const flows = (flowsMatch?.[1] ?? "")
    .split(",")
    .map((flow) => flow.trim())
    .filter((flow) => flow !== "");
  const [question = "", ...parts] = withoutFlows.split(PART_SEPARATOR).map((part) => part.trim());
  const details = parts.filter((detail) => detail !== "");
  const openedPointers = details
    .filter((detail) => detail.toLowerCase().startsWith(OPENED_POINTER_DETAIL_PREFIX))
    .map((detail) => detail.slice(OPENED_POINTER_DETAIL_PREFIX.length).trim())
    .filter((name) => name !== "");
  const wentDeeper = details.some((detail) => detail.toLowerCase() === WENT_DEEPER_DETAIL);
  return { time, question, details, flows, pointers: [], openedPointers, wentDeeper };
}

/**
 * Reads one pointer, such as "Lead with: gift button → GiftsModal · GiftsModal.tsx:18": a short label before the
 * first colon, the text, and the source after the last " · ".
 * @param text The pointer's text after its bullet.
 * @returns The pointer.
 */
function pointerOf(text: string): QuestionPointer {
  const sourceAt = text.lastIndexOf(PART_SEPARATOR);
  const source = sourceAt === -1 ? null : text.slice(sourceAt + PART_SEPARATOR.length).trim() || null;
  const withoutSource = sourceAt === -1 ? text : text.slice(0, sourceAt);
  const colonAt = withoutSource.indexOf(": ");
  const hasLabel = colonAt > 0 && colonAt <= LONGEST_POINTER_LABEL;
  return {
    label: hasLabel ? withoutSource.slice(0, colonAt).trim() : null,
    text: (hasLabel ? withoutSource.slice(colonAt + 2) : withoutSource).trim(),
    source,
  };
}
