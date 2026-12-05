import { helpedQuestionsOf } from "../meetingNotes/helpedQuestions.js";
import { readMeetingNote } from "../meetingNotes/meetingNoteReading.js";
import { readFrontMatter, splitFrontMatter } from "../prep/obsidianNotes.js";
import { gitHubPullRequestAddress, workItemAddress } from "../sources/gitHubWorkAddresses.js";
import type { WorkItem } from "./workActivity.js";
import type { WorkThread } from "./workThreads.js";

export interface PastMeeting {
  readonly path: string;
  readonly date: string;
  readonly title: string;
  readonly markdown: string;
}

export interface TalkingPointSource {
  readonly label: string;
  readonly url: string | null;
  readonly notePath: string | null;
}

export type TalkingPointKind = "done" | "open";

export interface TalkingPoint {
  readonly kind: TalkingPointKind;
  readonly text: string;
  readonly source: TalkingPointSource;
  readonly key?: string;
}

export interface TalkingPoints {
  readonly project: string;
  readonly since: string;
  readonly lastMeeting: Pick<PastMeeting, "path" | "date" | "title"> | null;
  readonly points: readonly TalkingPoint[];
  readonly ticked?: readonly TalkingPoint[];
}

export interface TalkingPointsInput {
  readonly project: string;
  readonly repositoryName: string | null;
  readonly repositoryAddress?: string | null;
  readonly meetings: readonly PastMeeting[];
  readonly work: readonly WorkItem[];
  readonly threads: readonly WorkThread[];
  readonly today: string;
}

export const DAYS_WITHOUT_EARLIER_MEETING = 7;
export const MAXIMUM_DONE_POINTS = 12;
export const MAXIMUM_OPEN_POINTS = 12;
export const BE_READY_FOR_PREFIX = "Be ready for: ";

const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000;
const OPEN_ACTION_ITEM_PATTERN = /^\s*[-*+]\s+\[ \]\s+(.+?)\s*$/;

/**
 * Gathers what the person has to say about a project at the next meeting: the commits and pull requests in the
 * project's repository since the last meeting about it (or the last seven days when there was none), and what is
 * still open: that meeting's action items not yet ticked, the questions the person needed help with there, and pull
 * requests still open. The actions come first, as the loop starts from them, then the work, then the rest. Each point
 * says where it came from. Nothing is judged done or not done; the person ticks the actions themselves.
 * @param input The project, its repository, the meeting notes, the recent work and branches, and today's date.
 * @returns The talking points: the open actions, the work done, then the questions and open pull requests.
 */
export function talkingPointsOf(input: TalkingPointsInput): TalkingPoints {
  const lastMeeting = lastMeetingAbout(input.meetings, input.project, input.today);
  const since = sinceDay(lastMeeting, input.today);
  const openThreads = openPullRequestThreads(input.threads, input.repositoryName);
  const openBranches = new Set(openThreads.map((thread) => thread.branch));
  const work = workInRepository(input.work, input.repositoryName).filter(
    (item) => item.date.slice(0, 10) >= since && !(item.kind === "pullRequest" && openBranches.has(item.branch ?? "")),
  );
  const repositoryAddress = input.repositoryAddress ?? null;
  const done = workDonePoints(work, input.threads, repositoryAddress).slice(0, MAXIMUM_DONE_POINTS);
  const actions = lastMeeting === null ? [] : actionItemPoints(lastMeeting);
  const questions = lastMeeting === null ? [] : helpedQuestionPoints(lastMeeting);
  const pullRequests = openThreads.map((thread) => openPullRequestPoint(thread, repositoryAddress));
  const open = [...actions, ...questions, ...pullRequests].slice(0, MAXIMUM_OPEN_POINTS);
  const openActions = open.slice(0, Math.min(actions.length, open.length));
  return {
    project: input.project,
    since,
    lastMeeting:
      lastMeeting === null ? null : { path: lastMeeting.path, date: lastMeeting.date, title: lastMeeting.title },
    points: [...openActions, ...done, ...open.slice(openActions.length)],
  };
}

/**
 * Reads the folders a meeting note was about, from the "focus" list in its front matter.
 * @param markdown The meeting note.
 * @returns The folders, such as ["Work/Steamy"]; none when it has no focus.
 */
export function meetingFocusFolders(markdown: string): readonly string[] {
  const { properties } = readFrontMatter(splitFrontMatter(markdown).frontMatterText);
  const focus = properties.focus;
  if (focus === undefined) {
    return [];
  }
  return (Array.isArray(focus) ? focus : [focus]).map((folder) => folder.trim()).filter((folder) => folder !== "");
}

/**
 * Says whether a meeting was about a project: one of its folders in focus is named like the project, ignoring case,
 * as a project is named after the last part of its folder.
 * @param markdown The meeting note.
 * @param project The project, such as "Steamy".
 * @returns True when the meeting was about it.
 */
export function isMeetingAbout(markdown: string, project: string): boolean {
  const wanted = project.trim().toLowerCase();
  return meetingFocusFolders(markdown).some(
    (folder) => (folder.split("/").filter(Boolean).at(-1) ?? "").toLowerCase() === wanted,
  );
}

/**
 * Says whether a meeting was about no project: neither a folder in focus nor a project property names one, read the
 * same way as a project's past meetings, so no meeting counts both under a project and under Other.
 * @param markdown The meeting note.
 * @returns True when nothing names a project.
 */
export function isMeetingAboutNoProject(markdown: string): boolean {
  return readMeetingNote("", markdown).projects.length === 0;
}

/**
 * Finds the newest meeting about a project held on or before today; of two on the same day, the later path wins.
 * @param meetings The meeting notes.
 * @param project The project.
 * @param today Today, as "YYYY-MM-DD".
 * @returns The meeting, or null when there was none.
 */
export function lastMeetingAbout(meetings: readonly PastMeeting[], project: string, today: string): PastMeeting | null {
  const about = meetings
    .filter((meeting) => meeting.date <= today && isMeetingAbout(meeting.markdown, project))
    .sort((first, second) => second.date.localeCompare(first.date) || second.path.localeCompare(first.path));
  return about[0] ?? null;
}

/**
 * Says from which day work counts as new: the day of the last meeting, or seven days ago when there was none.
 * @param lastMeeting The last meeting about the project, or null.
 * @param today Today, as "YYYY-MM-DD".
 * @returns The day, as "YYYY-MM-DD".
 */
export function sinceDay(lastMeeting: Pick<PastMeeting, "date"> | null, today: string): string {
  if (lastMeeting !== null) {
    return lastMeeting.date;
  }
  const start = new Date(`${today}T00:00:00Z`).getTime() - DAYS_WITHOUT_EARLIER_MEETING * MILLISECONDS_PER_DAY;
  return new Date(start).toISOString().slice(0, 10);
}

/**
 * Lists the action items of a note not yet ticked: every "- [ ] ..." line, wherever it is in the note.
 * @param markdown The note.
 * @returns The items' text, in the note's order.
 */
export function openActionItems(markdown: string): readonly string[] {
  return splitFrontMatter(markdown)
    .body.split(/\r?\n/)
    .flatMap((line) => {
      const match = OPEN_ACTION_ITEM_PATTERN.exec(line);
      return match === null ? [] : [match[1] ?? ""];
    })
    .filter((item) => item !== "");
}

/**
 * Keeps the commits and pull requests made in a repository, ignoring case.
 * @param work The recent work.
 * @param repositoryName The repository, or null when the project has none.
 * @returns The work; none without a repository.
 */
function workInRepository(work: readonly WorkItem[], repositoryName: string | null): readonly WorkItem[] {
  if (repositoryName === null) {
    return [];
  }
  const wanted = repositoryName.toLowerCase();
  return work.filter((item) => item.kind !== "meeting" && item.source.toLowerCase() === wanted);
}

/**
 * Turns the work into points, newest first: each pull request once, and each commit that isn't on a pull request's
 * branch, since the pull request already stands for it.
 * @param work The commits and pull requests since the last meeting.
 * @param threads The branches of the recent work, which hold the pull requests' addresses.
 * @param repositoryAddress The repository's web address on GitHub, or null when it isn't on GitHub.
 * @returns The points.
 */
function workDonePoints(
  work: readonly WorkItem[],
  threads: readonly WorkThread[],
  repositoryAddress: string | null,
): readonly TalkingPoint[] {
  const pullRequests = work.filter((item) => item.kind === "pullRequest");
  const coveredBranches = new Set(pullRequests.flatMap((item) => (item.branch === undefined ? [] : [item.branch])));
  const commits = work.filter(
    (item) => item.kind === "commit" && (item.branch === undefined || !coveredBranches.has(item.branch)),
  );
  return [...pullRequests, ...commits]
    .filter((item, index, all) => all.findIndex((other) => other.title === item.title) === index)
    .sort((first, second) => second.date.localeCompare(first.date))
    .map((item) => workPoint(item, threads, repositoryAddress));
}

/**
 * Turns one commit or pull request into a point that cites it, linked to it on GitHub when it is there.
 * @param item The commit or pull request.
 * @param threads The branches of the recent work, which hold the pull requests' addresses.
 * @param repositoryAddress The repository's web address on GitHub, or null when it isn't on GitHub.
 * @returns The point, such as "PR #12 Throttle gifts in chat" from "pull request in jamie/steamy, 2026-11-07".
 */
function workPoint(item: WorkItem, threads: readonly WorkThread[], repositoryAddress: string | null): TalkingPoint {
  const day = item.date.slice(0, 10);
  const url = workItemAddress(item, repositoryAddress);
  if (item.kind !== "pullRequest") {
    const label = `commit in ${item.source}, ${day}`;
    return { kind: "done", text: item.title, source: { label, url, notePath: null } };
  }
  const thread = threads.find((candidate) => candidate.repository === item.source && candidate.branch === item.branch);
  const source = {
    label: `pull request in ${item.source}, ${day}`,
    url: thread?.pullRequest?.url ?? url,
    notePath: null,
  };
  return { kind: "done", text: `PR ${item.title}`, source };
}

/**
 * Turns a meeting's unticked action items into points, each citing the meeting note.
 * @param meeting The meeting.
 * @returns The points.
 */
function actionItemPoints(meeting: PastMeeting): readonly TalkingPoint[] {
  const source = { label: `${meeting.date} ${meeting.title}`, url: null, notePath: meeting.path };
  return openActionItems(meeting.markdown).map((text): TalkingPoint => ({ kind: "open", text, source }));
}

/**
 * Turns the questions the person needed help with at a meeting into points to be ready for next time, each citing
 * the meeting note, so the next meeting starts from what caught them out.
 * @param meeting The meeting.
 * @returns The points, such as "Be ready for: How is a gift saved?", one per question asked, in the order asked.
 */
function helpedQuestionPoints(meeting: PastMeeting): readonly TalkingPoint[] {
  const source = { label: `${meeting.date} ${meeting.title}`, url: null, notePath: meeting.path };
  const questions = helpedQuestionsOf(splitFrontMatter(meeting.markdown).body).map((asked) => asked.question.trim());
  return [...new Set(questions)]
    .filter((question) => question !== "")
    .map((question): TalkingPoint => ({ kind: "open", text: `${BE_READY_FOR_PREFIX}${question}`, source }));
}

/**
 * Finds the branches of a repository whose pull request is still open.
 * @param threads The branches of the recent work.
 * @param repositoryName The repository, or null.
 * @returns The branches; none without a repository.
 */
function openPullRequestThreads(threads: readonly WorkThread[], repositoryName: string | null): readonly WorkThread[] {
  const wanted = repositoryName?.toLowerCase() ?? null;
  return threads.filter((thread) => thread.repository.toLowerCase() === wanted && thread.pullRequest?.state === "open");
}

/**
 * Turns a branch with an open pull request into a point, linking the pull request on GitHub when it is there.
 * @param thread The branch.
 * @param repositoryAddress The repository's web address on GitHub, or null when it isn't on GitHub.
 * @returns The point, such as "PR #14 Retry payments is still open".
 */
function openPullRequestPoint(thread: WorkThread, repositoryAddress: string | null): TalkingPoint {
  const number = thread.pullRequest?.number ?? 0;
  const title = thread.pullRequest?.title ?? thread.spokenName;
  const madeAddress = repositoryAddress === null ? null : gitHubPullRequestAddress(repositoryAddress, number);
  const source = {
    label: `pull request in ${thread.repository}`,
    url: thread.pullRequest?.url ?? madeAddress,
    notePath: null,
  };
  return { kind: "open", text: `PR #${number} ${title} is still open`, source };
}
