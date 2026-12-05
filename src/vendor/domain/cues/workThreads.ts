import { DEFAULT_BRANCH_PATTERN } from "../meetingNotes/repositoryVocabulary.js";
import { spokenFormOf } from "../meetingNotes/spokenNames.js";
import { ACTIVITY_DAYS, type WorkItem } from "./workActivity.js";

export type ThreadPullRequestState = "open" | "closed" | "merged";

export interface ThreadCommit {
  readonly summary: string;
  readonly date: string;
  readonly url: string | null;
  readonly id?: string;
}

export interface ThreadPullRequest {
  readonly number: number;
  readonly title: string;
  readonly body: string;
  readonly state: ThreadPullRequestState;
  readonly url: string | null;
  readonly updated: string;
}

export interface BranchWork {
  readonly repository: string;
  readonly branch: string;
  readonly head: string;
  readonly commits: readonly ThreadCommit[];
  readonly changedFiles: readonly string[];
  readonly pullRequest: ThreadPullRequest | null;
  readonly isMine: boolean;
}

export interface WorkThread extends BranchWork {
  readonly spokenName: string;
  readonly lastActivity: string;
}

export const MAXIMUM_ACTIVE_THREADS = 8;
export const MAXIMUM_THREAD_COMMITS = 40;
export const MAXIMUM_THREAD_FILES = 60;

const MILLISECONDS_PER_DAY = 86_400_000;

/**
 * Picks the branches the week's work happened on: each branch other than the main ones (main, develop and the like)
 * with a commit or a pull request update in the last two weeks, mine first, then the most recently worked on, at most
 * eight for each repository so a busy one never hides another's, each branch once even when its repository was
 * opened twice. Each gets the words it is said as, such as "profile page" for "feature/profile-page".
 * @param branches The branches read from the repositories, with their own commits, files and pull request.
 * @param now The time now.
 * @returns The work threads.
 */
export function activeThreads(branches: readonly BranchWork[], now: Date): readonly WorkThread[] {
  const since = new Date(now.getTime() - ACTIVITY_DAYS * MILLISECONDS_PER_DAY).toISOString();
  return branches
    .filter((branch) => !DEFAULT_BRANCH_PATTERN.test(branch.branch.split("/").pop() ?? branch.branch))
    .map((branch): WorkThread => ({
      ...branch,
      spokenName: spokenFormOf(branch.branch),
      lastActivity: lastActivityOf(branch),
    }))
    .filter((thread) => thread.spokenName !== "" && thread.lastActivity >= since)
    .sort(
      (first, second) =>
        Number(second.isMine) - Number(first.isMine) || second.lastActivity.localeCompare(first.lastActivity),
    )
    .filter(
      (thread, index, threads) =>
        threads.findIndex((other) => branchTopicKey(other) === branchTopicKey(thread)) === index,
    )
    .filter(
      (thread, index, threads) =>
        threads.slice(0, index).filter((other) => other.repository === thread.repository).length <
        MAXIMUM_ACTIVE_THREADS,
    );
}

/**
 * Turns a branch's work into pieces of recent work, each marked with its branch, so the notes it mentions can be
 * found: its pull request, then its commits.
 * @param thread The work thread.
 * @returns The pieces of work.
 */
export function threadWorkItems(thread: WorkThread): readonly WorkItem[] {
  const pullRequest: readonly WorkItem[] =
    thread.pullRequest === null
      ? []
      : [
          {
            kind: "pullRequest",
            source: thread.repository,
            title: `#${thread.pullRequest.number} ${thread.pullRequest.title}`,
            text: `${thread.spokenName}\n${thread.pullRequest.body}`,
            date: thread.pullRequest.updated,
            branch: thread.branch,
            pullRequestNumber: thread.pullRequest.number,
            ...(thread.pullRequest.url === null ? {} : { url: thread.pullRequest.url }),
          },
        ];
  const commits = thread.commits.map((commit): WorkItem => ({
    kind: "commit",
    source: thread.repository,
    title: commit.summary,
    text: thread.spokenName,
    date: commit.date,
    branch: thread.branch,
    ...(commit.id === undefined ? {} : { commitId: commit.id }),
    ...(commit.url === null ? {} : { url: commit.url }),
  }));
  return [...pullRequest, ...commits];
}

/**
 * Finds when a branch was last worked on: its newest commit or its pull request's last update.
 * @param branch The branch.
 * @returns The moment, as an ISO date; "" when it has neither.
 */
function lastActivityOf(branch: BranchWork): string {
  return [...branch.commits.map((commit) => commit.date), branch.pullRequest?.updated ?? ""].reduce(
    (latest, date) => (date > latest ? date : latest),
    "",
  );
}

/**
 * Gives the key a branch is known by in place of a hub note, in its topic and on screen.
 * @param thread The branch.
 * @returns "branch:" with the repository and branch, such as "branch:jamie/steamy-api:feature/profile-page".
 */
export function branchTopicKey(thread: Pick<WorkThread, "repository" | "branch">): string {
  return `branch:${thread.repository}:${thread.branch}`;
}
