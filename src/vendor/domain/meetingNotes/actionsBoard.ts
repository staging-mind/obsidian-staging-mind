import type { MeetingNoteContents, NoteAction } from "./meetingNoteReading.js";
import { isOwnedByPerson } from "./actionOwners.js";
import { actionItemOf } from "./shortNote.js";

export const ACTIONS_BOARD_PATH = "Actions.md";
export const NO_PROJECT_LANE = "No project";
export const DONE_LANE = "Done";

export const CARD_PART_SEPARATOR = " · ";
const BOARD_FRONT_MATTER = "---\n\nkanban-plugin: board\n\n---";
const BOARD_SETTINGS = '%% kanban:settings\n```\n{"kanban-plugin":"board"}\n```\n%%';

export type ActionMeeting = Pick<MeetingNoteContents, "path" | "title" | "date" | "time">;

export interface MeetingAction {
  readonly action: NoteAction;
  readonly meeting: ActionMeeting;
}

export interface ProjectActions {
  readonly project: string | null;
  readonly open: readonly MeetingAction[];
  readonly done: readonly MeetingAction[];
}

/**
 * Gathers every action from the meeting notes into one group per project: a meeting's actions go under the first
 * project it was about, and a meeting about none goes under no project. Inside a group the newest meeting comes
 * first, and its actions keep the note's order. The groups with the most open actions come first, then by name, and
 * the group with no project comes last.
 * @param meetings The meeting notes, already without hidden ones.
 * @returns The groups, each split into open and done actions.
 */
export function actionsByProject(meetings: readonly MeetingNoteContents[]): readonly ProjectActions[] {
  const byProject = new Map<string | null, MeetingAction[]>();
  [...meetings].sort(newestFirst).forEach((meeting) => {
    const project = meeting.projects[0] ?? null;
    const actions = meeting.actions.map((action) => ({ action, meeting: meetingOf(meeting) }));
    byProject.set(project, [...(byProject.get(project) ?? []), ...actions]);
  });
  return [...byProject.entries()]
    .filter(([, actions]) => actions.length > 0)
    .map(([project, actions]) => ({
      project,
      open: actions.filter((item) => !item.action.isDone),
      done: actions.filter((item) => item.action.isDone),
    }))
    .sort(groupOrder);
}

/**
 * Counts the open actions across every group.
 * @param groups The groups.
 * @returns How many are open.
 */
export function openActionCount(groups: readonly ProjectActions[]): number {
  return groups.reduce((total, group) => total + group.open.length, 0);
}

/**
 * Writes the actions board Staging Mind keeps in its own folder, in the format of Obsidian's Kanban plugin: one lane
 * per project with open actions, the lane with no project after them, then a Done lane with every ticked action and
 * its project. Each card is the action, who owns it when the note says, and a link to its meeting's write-up. Read
 * without the plugin, it is a tidy checklist.
 * @param groups The actions by project.
 * @returns The board's text, ending with a new line.
 */
export function actionsBoardMarkdown(groups: readonly ProjectActions[]): string {
  const openLanes = groups
    .filter((group) => group.open.length > 0)
    .map((group) =>
      lane(
        laneName(group.project),
        group.open.map((item) => card(item, null)),
      ),
    );
  const doneCards = groups.flatMap((group) => group.done.map((item) => card(item, laneName(group.project))));
  return `${[BOARD_FRONT_MATTER, ...openLanes, lane(DONE_LANE, doneCards), BOARD_SETTINGS].join("\n\n")}\n`;
}

/**
 * Names a project's lane.
 * @param project The project, or null for none.
 * @returns The lane's name.
 */
function laneName(project: string | null): string {
  return project ?? NO_PROJECT_LANE;
}

/**
 * Writes one lane: its heading, then its cards.
 * @param name The lane's name.
 * @param cards The card lines.
 * @returns The lane's text.
 */
function lane(name: string, cards: readonly string[]): string {
  return [`## ${name}`, "", ...cards].join("\n");
}

/**
 * Writes one card: the box, the action, its owner when known, its project when the lane doesn't say it, and the link
 * to its write-up.
 * @param item The action and its meeting.
 * @param project The project to name, or null when the lane is the project.
 * @returns The card's line.
 */
function card(item: MeetingAction, project: string | null): string {
  const { owner } = actionItemOf(item.action.text, item.action.isDone);
  const parts = [
    cardActionText(item.action),
    ...(owner === null ? [] : [oneLine(owner)]),
    ...(project === null ? [] : [project]),
    `[[${noteName(item.meeting.path)}]]`,
  ];
  return `- [${item.action.isDone ? "x" : " "}] ${parts.join(CARD_PART_SEPARATOR)}`;
}

/**
 * Gives the words a card on the board starts with for an action: the action itself, without its owner, what done
 * means or the moment it was heard, on one line.
 * @param action The action as read from its write-up.
 * @returns The words.
 */
export function cardActionText(action: Pick<NoteAction, "text" | "isDone">): string {
  const { action: words } = actionItemOf(action.text, action.isDone);
  return oneLine(words === "" ? action.text : words);
}

/**
 * Gives a note's name as Obsidian links to it: its file name without the folder or ".md".
 * @param path The note's path.
 * @returns The name.
 */
export function noteName(path: string): string {
  return (path.split("/").at(-1) ?? path).replace(/\.md$/i, "");
}

/**
 * Keeps text on one line, so a card never breaks the board.
 * @param text The text.
 * @returns The text with line breaks as spaces.
 */
function oneLine(text: string): string {
  return text.replace(/\s*\r?\n\s*/g, " ").trim();
}

/**
 * Keeps only what an action needs to say about its meeting.
 * @param meeting The meeting note.
 * @returns Its path, title, date and time.
 */
function meetingOf(meeting: MeetingNoteContents): ActionMeeting {
  return { path: meeting.path, title: meeting.title, date: meeting.date, time: meeting.time };
}

/**
 * Orders meetings newest first, by day and then time.
 * @param first One meeting.
 * @param second Another.
 * @returns The sort order.
 */
function newestFirst(first: ActionMeeting, second: ActionMeeting): number {
  return `${second.date}${second.time ?? ""}`.localeCompare(`${first.date}${first.time ?? ""}`);
}

/**
 * Orders groups: most open actions first, then by name, with no project last.
 * @param first One group.
 * @param second Another.
 * @returns The sort order.
 */
function groupOrder(first: ProjectActions, second: ProjectActions): number {
  if ((first.project === null) !== (second.project === null)) {
    return first.project === null ? 1 : -1;
  }
  const byOpen = second.open.length - first.open.length;
  return byOpen !== 0 ? byOpen : (first.project ?? "").localeCompare(second.project ?? "");
}

/**
 * Keeps only the person's own actions in each meeting: those owned by them, by no one, or by a speaker the meeting
 * couldn't name. Actions owned by someone else stay in the write-up, but not on the Actions page or the board.
 * @param meetings The meeting notes.
 * @param firstName The person's first name, or "".
 * @returns The same notes with only the person's actions.
 */
export function withOnlyPersonsActions(
  meetings: readonly MeetingNoteContents[],
  firstName: string,
): readonly MeetingNoteContents[] {
  return meetings.map((meeting) => ({
    ...meeting,
    actions: meeting.actions.filter((action) => isPersonsAction(action, firstName)),
  }));
}

/**
 * Counts the open actions across the meetings that belong to someone else.
 * @param meetings The meeting notes.
 * @param firstName The person's first name, or "".
 * @returns How many open actions are other people's.
 */
export function othersOpenActionCount(meetings: readonly MeetingNoteContents[], firstName: string): number {
  return meetings
    .flatMap((meeting) => meeting.actions)
    .filter((action) => !action.isDone && !isPersonsAction(action, firstName)).length;
}

/**
 * Says whether one action of a meeting note is the person's.
 * @param action The action as the note has it.
 * @param firstName The person's first name, or "".
 * @returns True when it is theirs or can't be told apart from theirs.
 */
function isPersonsAction(action: NoteAction, firstName: string): boolean {
  return isOwnedByPerson(actionItemOf(action.text, action.isDone).owner, firstName);
}
