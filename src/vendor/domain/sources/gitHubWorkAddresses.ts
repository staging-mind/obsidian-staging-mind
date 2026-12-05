import type { WorkItem } from "../cues/workActivity.js";

export const GITHUB_WEB_ADDRESS = "https://github.com";

const REMOTE_PATTERNS: readonly RegExp[] = [
  /^(?:https?|git):\/\/(?:[^@/]+@)?(?:www\.)?github\.com(?::\d+)?\/([^/]+)\/([^/]+?)(?:\.git)?\/?$/i,
  /^ssh:\/\/(?:[^@/]+@)?github\.com(?::\d+)?\/([^/]+)\/([^/]+?)(?:\.git)?\/?$/i,
  /^(?:[^@/]+@)?github\.com:([^/]+)\/([^/]+?)(?:\.git)?\/?$/i,
];

/**
 * Gives the web address of a repository on GitHub from its full name.
 * @param fullName The repository, such as "jamie/steamy".
 * @returns For example "https://github.com/jamie/steamy".
 */
export function gitHubRepositoryAddress(fullName: string): string {
  return `${GITHUB_WEB_ADDRESS}/${fullName}`;
}

/**
 * Reads the web address of a repository on GitHub from a git remote's address, written over HTTPS or SSH, such as
 * "https://github.com/jamie/steamy.git" or "git@github.com:jamie/steamy.git". A remote anywhere else has none.
 * @param remoteAddress The remote's address, as git keeps it.
 * @returns For example "https://github.com/jamie/steamy", or null when the remote isn't on GitHub.
 */
export function gitHubAddressOfRemote(remoteAddress: string): string | null {
  const trimmed = remoteAddress.trim();
  for (const pattern of REMOTE_PATTERNS) {
    const match = pattern.exec(trimmed);
    const owner = match?.[1];
    const name = match?.[2];
    if (owner !== undefined && name !== undefined && owner !== "" && name !== "") {
      return gitHubRepositoryAddress(`${owner}/${name}`);
    }
  }
  return null;
}

/**
 * Gives the web address of a commit on GitHub.
 * @param repositoryAddress The repository's web address.
 * @param commitId The commit's hash.
 * @returns For example "https://github.com/jamie/steamy/commit/a1b2c3".
 */
export function gitHubCommitAddress(repositoryAddress: string, commitId: string): string {
  return `${repositoryAddress}/commit/${commitId}`;
}

/**
 * Gives the web address of a pull request on GitHub.
 * @param repositoryAddress The repository's web address.
 * @param number The pull request's number.
 * @returns For example "https://github.com/jamie/steamy/pull/12".
 */
export function gitHubPullRequestAddress(repositoryAddress: string, number: number): string {
  return `${repositoryAddress}/pull/${number}`;
}

/**
 * Gives the web address of a branch on GitHub.
 * @param repositoryAddress The repository's web address.
 * @param branch The branch, such as "feature/profile-page".
 * @returns For example "https://github.com/jamie/steamy/tree/feature/profile-page".
 */
export function gitHubBranchAddress(repositoryAddress: string, branch: string): string {
  return `${repositoryAddress}/tree/${encodeURI(branch)}`;
}

/**
 * Gives the web address of a commit or pull request on GitHub: the one it was read with, or one made from its
 * repository's address and its hash or number.
 * @param item The commit or pull request.
 * @param repositoryAddress The repository's web address, or null when it isn't on GitHub.
 * @returns The address, or null when it has none.
 */
export function workItemAddress(
  item: Pick<WorkItem, "kind" | "url" | "commitId" | "pullRequestNumber">,
  repositoryAddress: string | null,
): string | null {
  if (item.url !== undefined) {
    return item.url;
  }
  if (repositoryAddress === null) {
    return null;
  }
  if (item.kind === "commit" && item.commitId !== undefined) {
    return gitHubCommitAddress(repositoryAddress, item.commitId);
  }
  if (item.kind === "pullRequest" && item.pullRequestNumber !== undefined) {
    return gitHubPullRequestAddress(repositoryAddress, item.pullRequestNumber);
  }
  return null;
}
