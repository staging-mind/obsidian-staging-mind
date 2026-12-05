import type { HeardAction, HeardDecision, ReportedAction } from "../meetingNotesContracts.js";
import { isOwnedByPerson } from "./actionOwners.js";
import { lastMeetingAbout, type PastMeeting } from "../cues/talkingPoints.js";
import { extractSection, splitFrontMatter } from "../prep/obsidianNotes.js";
import type { MeetingJot } from "./meetingTranscript.js";
import { formatClock } from "./transcriptText.js";

export const DECISIONS_HEADING = "Decisions";
export const ACTIONS_HEADING = "Actions";
export const OLDER_ACTIONS_HEADING = "Action items";
export const LAST_MEETING_ACTIONS_HEADING = "Last meeting's actions";
export const JOTS_HEADING = "Your jots";
export const TRANSCRIPT_HEADING = "Transcript";
export const NOTHING_WRITTEN = "None.";
export const TRANSCRIPT_NOT_KEPT = "The transcript wasn't kept.";
export const ACTION_PART_SEPARATOR = " — ";
export const OWNER_LABEL = "owner:";
export const DONE_MEANS_LABEL = "done means:";
export const RAISED_MARK = "raised";
export const NOT_RAISED_MARK = "not raised";

const CLOCK = String.raw`(?:\d{1,2}:)?\d{1,2}:\d{2}`;
const TRAILING_MOMENT_PATTERN = new RegExp(String.raw`\s*\[(${CLOCK})\]\s*$`);
const TASK_PATTERN = /^\s*[-*+]\s+\[([ xX])\]\s+(.*?)\s*$/;
const REPORTED_PATTERN = /Reported on (\d+) of (\d+) actions?/i;
const SECONDS_PER_MINUTE = 60;

export interface NoteActionItem {
  readonly action: string;
  readonly owner: string | null;
  readonly doneMeans: string | null;
  readonly heardAt: string | null;
  readonly isDone: boolean;
}

export interface PreviousMeetingActions {
  readonly path: string;
  readonly date: string;
  readonly title: string;
  readonly actions: readonly string[];
}

export interface ReportedCount {
  readonly reported: number;
  readonly total: number;
}

export interface ShortNoteParts {
  readonly decisions: readonly HeardDecision[];
  readonly actions: readonly HeardAction[];
  readonly struggledSection: string;
  readonly previousMeeting: PreviousMeetingActions | null;
  readonly previousMeetingLink: string | null;
  readonly reportedActions: readonly ReportedAction[];
  readonly jots: readonly MeetingJot[];
  readonly transcriptLink: string | null;
}

/**
 * Turns a time from the transcript, such as "12:04" or "1:02:09", into seconds from the meeting's start.
 * @param clock The time.
 * @returns The seconds, or 0 when the text isn't a time.
 */
export function clockSeconds(clock: string): number {
  const parts = clock.trim().split(":").map(Number);
  if (parts.length < 2 || parts.length > 3 || parts.some((part) => !Number.isInteger(part) || part < 0)) {
    return 0;
  }
  return parts.reduce((total, part) => total * SECONDS_PER_MINUTE + part, 0);
}

/**
 * Writes the six short parts of a meeting note, in order: the decisions and the actions (written by the model, each
 * ending with the moment of the transcript it came from, such as "[12:04]"), the areas the person struggled with,
 * how many of the last meeting's actions were reported on, the person's own jots word for word, and the link to the
 * transcript. A part with nothing in it is left out, apart from the decisions, the actions and the transcript, which
 * always say so.
 * @param parts What goes in each part.
 * @returns The parts as markdown, separated by blank lines.
 */
export function shortNoteSections(parts: ShortNoteParts): string {
  return [
    decisionsSection(parts.decisions),
    actionsSection(parts.actions),
    parts.struggledSection.trim(),
    lastMeetingActionsSection(parts.previousMeeting, parts.previousMeetingLink, parts.reportedActions),
    jotsSection(parts.jots),
    transcriptSection(parts.transcriptLink),
  ]
    .filter((section) => section !== "")
    .join("\n\n");
}

/**
 * Puts the short note's parts into the start the model wrote: after its front matter and summary, before any section
 * of its own such as "## Related".
 * @param lead The model's markdown: front matter, summary and any sections of its own.
 * @param sections The short note's parts, from shortNoteSections.
 * @returns The whole note, ending with a new line.
 */
export function withShortNote(lead: string, sections: string): string {
  const normalised = lead.replace(/\r\n/g, "\n").trimEnd();
  const { body } = splitFrontMatter(normalised);
  const frontMatter = normalised.slice(0, normalised.length - body.length);
  const bodyLines = body.split("\n");
  const firstSection = bodyLines.findIndex((line) => /^##\s/.test(line));
  const summary = (firstSection === -1 ? bodyLines : bodyLines.slice(0, firstSection)).join("\n").trim();
  const ownSections = firstSection === -1 ? "" : bodyLines.slice(firstSection).join("\n").trim();
  const parts = [summary, sections.trim(), ownSections].filter((part) => part !== "");
  return `${frontMatter}${parts.join("\n\n")}\n`;
}

/**
 * Writes one action as a task the next practice can read back: "- [ ] <action> — owner: <name> — done means: <...>
 * [12:04]".
 * @param action The action.
 * @returns The task line.
 */
export function actionLine(action: HeardAction): string {
  const parts = [
    actionPart(action.action),
    `${OWNER_LABEL} ${actionPart(action.owner)}`,
    `${DONE_MEANS_LABEL} ${actionPart(action.doneMeans)}`,
  ];
  return `- [ ] ${parts.join(ACTION_PART_SEPARATOR)} [${action.heardAt.trim()}]`;
}

/**
 * Reads the actions of a meeting note: the tasks under "## Actions", each with its owner, what done means and the
 * moment it was heard when the line says, and whether it is ticked. A note written before actions had owners is read
 * from its "## Action items" tasks, with the whole line as the action.
 * @param markdown The whole note.
 * @returns The actions in order; none when the note has neither section.
 */
export function meetingActionsOf(markdown: string): readonly NoteActionItem[] {
  const { body } = splitFrontMatter(markdown);
  const section = extractSection(body, ACTIONS_HEADING) ?? extractSection(body, OLDER_ACTIONS_HEADING);
  if (section === null) {
    return [];
  }
  return section
    .split(/\r?\n/)
    .slice(1)
    .flatMap((line) => {
      const task = TASK_PATTERN.exec(line);
      return task === null ? [] : [actionItemOf(task[2] ?? "", task[1] !== " ")];
    })
    .filter((item) => item.action !== "");
}

/**
 * Describes an action in one line for the write-up to listen for, such as "Ship the retry queue (owner: You; done
 * means: merged to main)".
 * @param item The action.
 * @returns The description.
 */
export function describedAction(item: NoteActionItem): string {
  const details = [
    ...(item.owner === null ? [] : [`${OWNER_LABEL} ${item.owner}`]),
    ...(item.doneMeans === null ? [] : [`${DONE_MEANS_LABEL} ${item.doneMeans}`]),
  ];
  return details.length === 0 ? item.action : `${item.action} (${details.join("; ")})`;
}

/**
 * Finds the person's own actions set at the last meeting about any of the projects in focus, so this meeting can say
 * which of them were reported on. Actions owned by someone else by name are left out. Of several projects, the newest
 * meeting wins.
 * @param meetings The meeting notes kept with the account.
 * @param projects The projects in focus.
 * @param today Today, as "YYYY-MM-DD".
 * @param firstName The person's first name, or "" when it isn't known.
 * @returns That meeting and its actions, or null when there was no such meeting or it set no actions.
 */
export function previousMeetingActions(
  meetings: readonly PastMeeting[],
  projects: readonly string[],
  today: string,
  firstName: string = "",
): PreviousMeetingActions | null {
  const newest = projects
    .map((project) => lastMeetingAbout(meetings, project, today))
    .filter((meeting): meeting is PastMeeting => meeting !== null)
    .sort((first, second) => second.date.localeCompare(first.date) || second.path.localeCompare(first.path))[0];
  if (newest === undefined) {
    return null;
  }
  const actions = meetingActionsOf(newest.markdown)
    .filter((item) => isOwnedByPerson(item.owner, firstName))
    .map(describedAction);
  return actions.length === 0 ? null : { path: newest.path, date: newest.date, title: newest.title, actions };
}

/**
 * Reads how many of the last meeting's actions a meeting note says were reported on.
 * @param markdown The whole note.
 * @returns The count, or null when the note doesn't say.
 */
export function reportedCountOf(markdown: string): ReportedCount | null {
  const section = extractSection(splitFrontMatter(markdown).body, LAST_MEETING_ACTIONS_HEADING);
  const match = section === null ? null : REPORTED_PATTERN.exec(section);
  return match === null ? null : { reported: Number(match[1]), total: Number(match[2]) };
}

/**
 * Writes "Reported on N of M actions".
 * @param count The count.
 * @returns The sentence, without a full stop.
 */
export function reportedWording(count: ReportedCount): string {
  return `Reported on ${count.reported} of ${count.total} ${count.total === 1 ? "action" : "actions"}`;
}

/**
 * Writes the decisions section, each decision ending with its moment.
 * @param decisions The decisions.
 * @returns The section.
 */
function decisionsSection(decisions: readonly HeardDecision[]): string {
  const lines = decisions.map((decision) => `- ${oneLine(decision.text)} [${decision.heardAt.trim()}]`);
  return [`## ${DECISIONS_HEADING}`, ...(lines.length === 0 ? [NOTHING_WRITTEN] : lines)].join("\n");
}

/**
 * Writes the actions section, as tasks.
 * @param actions The actions.
 * @returns The section.
 */
function actionsSection(actions: readonly HeardAction[]): string {
  const lines = actions.map(actionLine);
  return [`## ${ACTIONS_HEADING}`, ...(lines.length === 0 ? [NOTHING_WRITTEN] : lines)].join("\n");
}

/**
 * Writes the section on the last meeting's actions: "Reported on N of M actions" with a link to that meeting, then
 * each action marked raised, with the moment it was heard, or not raised. They are plain bullets, not tasks, so they
 * are never mistaken for this meeting's own actions.
 * @param previous The last meeting about the project and its actions, or null.
 * @param link The link to that meeting's note, or null.
 * @param reported The actions heard being reported on, by their number in the list.
 * @returns The section, or "" when there was no earlier meeting with actions.
 */
function lastMeetingActionsSection(
  previous: PreviousMeetingActions | null,
  link: string | null,
  reported: readonly ReportedAction[],
): string {
  if (previous === null || previous.actions.length === 0) {
    return "";
  }
  const heardAt = new Map(reported.map((each) => [each.number, each.heardAt.trim()] as const));
  const lines = previous.actions.map((action, index) => {
    const moment = heardAt.get(index + 1);
    const mark = moment === undefined ? NOT_RAISED_MARK : `${RAISED_MARK} [${moment}]`;
    return `- ${oneLine(action)}${ACTION_PART_SEPARATOR}${mark}`;
  });
  const count = { reported: lines.filter((_, index) => heardAt.has(index + 1)).length, total: lines.length };
  const from = link ?? `${previous.date} ${previous.title}`;
  return [`## ${LAST_MEETING_ACTIONS_HEADING}`, `${reportedWording(count)} from ${from}.`, "", ...lines].join("\n");
}

/**
 * Writes the person's jots word for word, each with the moment it was typed.
 * @param jots The jots, in the order typed.
 * @returns The section, or "" when there are none.
 */
function jotsSection(jots: readonly MeetingJot[]): string {
  if (jots.length === 0) {
    return "";
  }
  return [`## ${JOTS_HEADING}`, ...jots.map((jot) => `- [${formatClock(jot.atSeconds)}] ${oneLine(jot.text)}`)].join(
    "\n",
  );
}

/**
 * Writes the transcript section: the link to it, or that it wasn't kept.
 * @param link The link, or null.
 * @returns The section.
 */
function transcriptSection(link: string | null): string {
  return `## ${TRANSCRIPT_HEADING}\n${link ?? TRANSCRIPT_NOT_KEPT}`;
}

/**
 * Reads one action task's text: its moment at the end, then its parts separated by " — ".
 * @param text The task's text after its box.
 * @param isDone Whether the box is ticked.
 * @returns The action.
 */
export function actionItemOf(text: string, isDone: boolean): NoteActionItem {
  const moment = TRAILING_MOMENT_PATTERN.exec(text);
  const withoutMoment = moment === null ? text : text.slice(0, moment.index);
  const [action = "", ...details] = withoutMoment.split(ACTION_PART_SEPARATOR).map((part) => part.trim());
  return {
    action,
    owner: labelled(details, OWNER_LABEL),
    doneMeans: labelled(details, DONE_MEANS_LABEL),
    heardAt: moment?.[1] ?? null,
    isDone,
  };
}

/**
 * Finds a labelled part of an action, such as "owner: Priya".
 * @param details The parts after the action.
 * @param label The label, with its colon.
 * @returns The part's value, or null when there is none.
 */
function labelled(details: readonly string[], label: string): string | null {
  const found = details.find((detail) => detail.toLowerCase().startsWith(label));
  const value = found?.slice(label.length).trim() ?? "";
  return value === "" ? null : value;
}

/**
 * Writes one part of an action on one line, with any " — " inside it softened to " - " so the parts read back apart.
 * @param text The part.
 * @returns The part, ready for the task line.
 */
function actionPart(text: string): string {
  return oneLine(text).split(ACTION_PART_SEPARATOR.trim()).join("-");
}

/**
 * Puts a text on one line, with single spaces.
 * @param text The text.
 * @returns The text on one line, trimmed.
 */
function oneLine(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}
