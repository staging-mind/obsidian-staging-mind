const CAPITALISED_WORD_PATTERN = /^\p{Lu}[\p{Ll}\p{N}]+$/u;
const WORD_PATTERN = /^[("'“‘]*([\p{L}\p{N}'’]+)([^\p{L}\p{N}]*)$/u;
const SENTENCE_END_PATTERN = /[.!?:]/;
const LIST_MARKER_PATTERN = /^([-*+]|\d+[.)])$/;
const COINED_WORD_PATTERN = /(?<![\p{L}\p{N}])\p{Lu}\p{Ll}+(?:\p{Lu}\p{Ll}*)+(?![\p{L}\p{N}])/gu;
const LINES_TO_SKIP = /^\s*(#|```|\||>|<)/;
const NOISE_PATTERN = /`[^`]*`|https?:\/\/\S+|\[\[|\]\]|\*\*|__|\[|\]\([^)]*\)/g;
const MAXIMUM_NAME_WORDS = 3;

const OPENING_WORDS = new Set(
  (
    "A An The This That These Those When While If And But Or So Then Next Also Our We I It Its In On At For To From " +
    "With By As Of Is Are Was Were Be Do Does Did Has Have Had Not No Yes My Your Their His Her Each Every All Some " +
    "Any After Before Since Until Because Why What Which Who How Where Here There Now Today Tomorrow Yesterday Please " +
    "Add Adds Added Fix Fixes Fixed Use Uses Make Makes Show Shows Move Moves Remove Removes Update Updates Let New " +
    "See Continue Note Notes Read Check Ask Keep Try Start Stop Open Close Set Get Send Sends Allow Support Improve " +
    "Refactor Rename Bump Merge Revert Build Write Run Handle Clean Tidy Change Changes Turn Bring " +
    "Monday Tuesday Wednesday Thursday Friday Saturday Sunday January February March April May June July August " +
    "September October November December"
  ).split(" "),
);

interface CapitalisedRun {
  readonly words: readonly string[];
  readonly opensSentence: boolean;
}

/**
 * Counts the names written in some text: a run of up to three capitalised words ("Staging Mind", "Priya Shah"), or
 * one inside a sentence ("asked Priya"), counted as a whole so "Mind" alone is not counted from "Staging Mind", and
 * words joined with capitals ("StagingMind", "BullMQ"). Longer runs, which are titles, are skipped, as are headings,
 * tables, quotes, code and links' addresses. Everyday words that open a sentence, days and months are left off the
 * front of a run.
 * @param texts The texts, such as notes' bodies or pull request titles.
 * @returns How many times each name is written.
 */
export function namesInText(texts: readonly string[]): ReadonlyMap<string, number> {
  const counts = new Map<string, number>();
  const count = (name: string) => counts.set(name, (counts.get(name) ?? 0) + 1);
  for (const line of texts.flatMap((text) => text.split(/\r?\n/))) {
    if (LINES_TO_SKIP.test(line)) {
      continue;
    }
    const prose = line.replace(NOISE_PATTERN, " ");
    capitalisedRuns(prose)
      .map(nameOfRun)
      .filter((name) => name !== "")
      .forEach(count);
    (prose.match(COINED_WORD_PATTERN) ?? []).forEach(count);
  }
  return counts;
}

/**
 * Splits a line into its runs of capitalised words. A run ends at a word that is not capitalised or at punctuation,
 * and remembers whether it opens a sentence or a list item.
 * @param prose The line, with code and links already blanked.
 * @returns The runs, in order.
 */
function capitalisedRuns(prose: string): readonly CapitalisedRun[] {
  const runs: CapitalisedRun[] = [];
  let current: string[] = [];
  let opensSentence = true;
  let isSentenceStart = true;
  for (const token of prose.split(/\s+/).filter((part) => part !== "")) {
    const [, wordAsWritten = "", trailing = ""] = WORD_PATTERN.exec(token) ?? [];
    const word = wordAsWritten.replace(/['’]s$/u, "");
    const isCapitalised = CAPITALISED_WORD_PATTERN.test(word);
    if (isCapitalised) {
      opensSentence = current.length === 0 ? isSentenceStart : opensSentence;
      current.push(word);
    }
    if (!isCapitalised || trailing !== "") {
      runs.push({ words: current, opensSentence });
      current = [];
    }
    isSentenceStart =
      LIST_MARKER_PATTERN.test(token) || (isSentenceStart && word === "") || SENTENCE_END_PATTERN.test(trailing);
  }
  runs.push({ words: current, opensSentence });
  return runs.filter((run) => run.words.length > 0);
}

/**
 * Reads the name in a run of capitalised words, after taking everyday opening words off its front: "The Admin App"
 * gives "Admin App". A single word that opens a sentence is not a name, nor is a run longer than three words.
 * @param run The run.
 * @returns The name, or an empty string.
 */
function nameOfRun(run: CapitalisedRun): string {
  const start = run.words.findIndex((word) => !OPENING_WORDS.has(word));
  const words = start === -1 ? [] : run.words.slice(start);
  const isAtSentenceStart = run.opensSentence && start === 0;
  if (words.length === 0 || words.length > MAXIMUM_NAME_WORDS || (words.length === 1 && isAtSentenceStart)) {
    return "";
  }
  return OPENING_WORDS.has(words[words.length - 1] ?? "") ? "" : words.join(" ");
}

/**
 * Turns a code name such as a repository or a branch into the words people say: "staging-mind" and "stagingMind"
 * become "staging mind", and a branch's kind ("feature/", "fix/") and ticket numbers are dropped.
 * @param codeName The name as written in code.
 * @returns The words in lower case; empty when nothing sayable is left.
 */
export function spokenFormOf(codeName: string): string {
  const lastPart = codeName.split("/").pop() ?? "";
  return lastPart
    .replace(/(\p{Ll})(\p{Lu})/gu, "$1 $2")
    .replace(/[-_.]+/g, " ")
    .replace(/\b[A-Za-z]+ ?\d+\b|\b\d+\b/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/**
 * Writes a code name the way a name is written, with capitals: "staging mind" becomes "Staging Mind".
 * @param words The words in lower case.
 * @returns The words with capitals.
 */
export function capitalised(words: string): string {
  return words.replace(/(^|\s)\p{Ll}/gu, (letter) => letter.toUpperCase());
}
