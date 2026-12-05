import { capitalised, namesInText, spokenFormOf } from "./spokenNames.js";

export interface RepositoryNames {
  readonly fullName: string;
  readonly authorNames: readonly string[];
  readonly pullRequestTitles: readonly string[];
  readonly branchNames: readonly string[];
}

const BOT_PATTERN = /\[bot\]|^(dependabot|renovate|github-actions|copilot)/i;
export const DEFAULT_BRANCH_PATTERN = /^(main|master|develop|dev|trunk|staging|production|release)$/i;
const MINIMUM_SPOKEN_BRANCH_WORDS = 2;
const MAXIMUM_SPOKEN_BRANCH_WORDS = 3;

/**
 * Lists the names a team says about a repository, for the speech-to-text to listen for: the repository's name as
 * words ("staging-mind" becomes "Staging Mind"), the people who committed to it recently (bots left out), the names in
 * its recent pull requests' titles ("Move the queue to BullMQ" gives "BullMQ"), and its branches as words
 * ("feature/meeting-notes" becomes "meeting notes"), in that order.
 * @param names What was read from the repository.
 * @returns The terms, most important first, each once.
 */
export function repositoryVocabulary(names: RepositoryNames): readonly string[] {
  const repositoryName = capitalised(spokenFormOf(names.fullName));
  const people = names.authorNames.map((name) => name.trim()).filter((name) => name !== "" && !BOT_PATTERN.test(name));
  const titleNames = [...namesInText(names.pullRequestTitles)]
    .sort((first, second) => second[1] - first[1])
    .map(([name]) => name);
  const branches = names.branchNames
    .filter((branch) => !DEFAULT_BRANCH_PATTERN.test(branch))
    .map(spokenFormOf)
    .filter((words) => {
      const wordCount = words.split(" ").length;
      return words !== "" && wordCount >= MINIMUM_SPOKEN_BRANCH_WORDS && wordCount <= MAXIMUM_SPOKEN_BRANCH_WORDS;
    });
  const seen = new Set<string>();
  return [repositoryName, ...people, ...titleNames, ...branches].filter((term) => {
    const key = term.toLowerCase();
    const isNew = term !== "" && !seen.has(key);
    seen.add(key);
    return isNew;
  });
}
