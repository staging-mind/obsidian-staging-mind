import { MAXIMUM_CARD_TEXT_CHARACTERS, type ShownNote } from "../meetingNotesContracts.js";
import { extractSection, findHeadings, withoutMarkdownExtension } from "../prep/obsidianNotes.js";
import { SecretFilter } from "../prep/SecretFilter.js";
import type { VaultIndex, VaultNote } from "../prep/VaultIndex.js";

export const NOTE_CARD_SOURCES = ["words", "model", "search"] as const;

export type NoteCardSource = (typeof NOTE_CARD_SOURCES)[number];

export interface NoteCard {
  readonly id: string;
  readonly path: string;
  readonly title: string;
  readonly heading: string | null;
  readonly reason: string;
  readonly text: string;
  readonly source: NoteCardSource;
  readonly quote: string | null;
}

export const MAXIMUM_SEARCH_CARDS = 8;
export const MINIMUM_SEARCH_WORD_LENGTH = 2;

const SECTION_HEADING_LEVEL = 2;
const CUT_MARK = "…";
const TITLE_MATCH_WEIGHT = 3;

const secretFilter = new SecretFilter();

/**
 * Builds the card for a note the recall agent chose to show: the note's title, the heading when there is one, the
 * agent's reason, and the text of that section (or the note's opening), cut to a length that fits on a card. The
 * agent's quote is kept only when it is really in the note, so the reader can highlight it.
 * @param vaultIndex The vault's notes.
 * @param shownNote The note's path, the heading and quote the agent pointed at, if any, and why it matters now.
 * @returns The card, or null when the note is not in the index (it may be hidden, or the agent may have made it up).
 */
export function buildNoteCard(vaultIndex: VaultIndex, shownNote: ShownNote): NoteCard | null {
  const note = vaultIndex.resolve(shownNote.path);
  if (note === null) {
    return null;
  }
  const { heading, text } = cardSection(note, shownNote.heading ?? null);
  const quote = shownNote.quote !== undefined && note.body.includes(shownNote.quote) ? shownNote.quote : null;
  return {
    id: cardId(note.path, heading),
    path: note.path,
    title: note.name,
    heading,
    reason: shownNote.reason.trim(),
    text: cutForCard(secretFilter.redact(quote ?? text, true)),
    source: "model",
    quote,
  };
}

/**
 * Finds the part of a note a card shows: the section under the heading asked for, or else the note's opening (its
 * text before the first second-level heading, or its first section when it starts with one).
 * @param note The note.
 * @param heading The heading asked for, or null.
 * @returns The heading as written in the note (null for the opening) and the section's text.
 */
export function cardSection(
  note: VaultNote,
  heading: string | null,
): { readonly heading: string | null; readonly text: string } {
  const section = heading === null ? null : extractSection(note.body, heading);
  if (section !== null) {
    return { heading: findHeadings(section)[0]?.text ?? heading, text: section.trim() };
  }
  return { heading: null, text: noteOpening(note.body) };
}

/**
 * Finds the opening of a note: everything before its first second-level heading. When that is empty (the note starts
 * with a second-level heading), the first section is used instead.
 * @param body The note's text without its front matter.
 * @returns The opening, trimmed.
 */
export function noteOpening(body: string): string {
  const lines = body.split("\n");
  const sectionHeadings = findHeadings(body).filter((found) => found.level <= SECTION_HEADING_LEVEL && found.level > 1);
  const firstSection = sectionHeadings[0];
  const opening = lines
    .slice(0, firstSection?.lineIndex ?? lines.length)
    .join("\n")
    .trim();
  if (opening !== "" || firstSection === undefined) {
    return opening;
  }
  const nextSection = sectionHeadings[1];
  return lines
    .slice(firstSection.lineIndex, nextSection?.lineIndex ?? lines.length)
    .join("\n")
    .trim();
}

/**
 * Cuts a text to the length a card shows, at the last space that fits, with a mark that it was cut.
 * @param text The text.
 * @param maximumCharacters The most characters to keep; MAXIMUM_CARD_TEXT_CHARACTERS by default.
 * @returns The text, or its start with "…".
 */
export function cutForCard(text: string, maximumCharacters: number = MAXIMUM_CARD_TEXT_CHARACTERS): string {
  const trimmed = text.trim();
  if (trimmed.length <= maximumCharacters) {
    return trimmed;
  }
  const start = trimmed.slice(0, maximumCharacters - CUT_MARK.length);
  const lastSpace = start.search(/\s\S*$/);
  return `${(lastSpace > maximumCharacters / 2 ? start.slice(0, lastSpace) : start).trimEnd()}${CUT_MARK}`;
}

/**
 * Searches the vault for typed keywords, in the browser and with no AI, and builds a card for each matching note.
 * Notes are ranked by how many of the words they contain (a word in the title counts more), then the newest first.
 * Each card shows the section holding the first match, or the note's opening when the match is in the title or before
 * any heading.
 * @param vaultIndex The vault's notes.
 * @param query The words typed.
 * @param maximumCards The most cards to return; MAXIMUM_SEARCH_CARDS by default.
 * @returns The cards, best match first; none when no word is long enough.
 */
export function searchNoteCards(
  vaultIndex: VaultIndex,
  query: string,
  maximumCards: number = MAXIMUM_SEARCH_CARDS,
): readonly NoteCard[] {
  const words = searchWords(query);
  if (words.length === 0) {
    return [];
  }
  return vaultIndex.notes
    .map((note) => ({ note, score: matchScore(note, words) }))
    .filter((match) => match.score > 0)
    .sort(
      (first, second) =>
        second.score - first.score || second.note.modifiedAt.getTime() - first.note.modifiedAt.getTime(),
    )
    .slice(0, maximumCards)
    .map(({ note }) => searchCard(note, words, query.trim()));
}

/**
 * Splits a typed search into the words to look for.
 * @param query The words typed.
 * @returns Each word once, in lower case, leaving out very short ones.
 */
export function searchWords(query: string): readonly string[] {
  const words = query
    .toLowerCase()
    .split(/[\s,;]+/)
    .map((word) => word.replace(/^#/, "").trim())
    .filter((word) => word.length >= MINIMUM_SEARCH_WORD_LENGTH);
  return [...new Set(words)];
}

/**
 * Scores how well a note matches the words: each word in the title counts three, each word in the text one.
 * @param note The note.
 * @param words The words, in lower case.
 * @returns The score; 0 when no word is found.
 */
function matchScore(note: VaultNote, words: readonly string[]): number {
  const title = note.path.toLowerCase();
  const text = note.text.toLowerCase();
  return words.reduce(
    (score, word) => score + (title.includes(word) ? TITLE_MATCH_WEIGHT : 0) + (text.includes(word) ? 1 : 0),
    0,
  );
}

/**
 * Builds the card for a note found by a typed search, showing the section that holds the first matching word. Words
 * that are not in the note's title are looked for first, since the title is on the card already.
 * @param note The note.
 * @param words The words, in lower case.
 * @param query The search as typed, for the reason line.
 * @returns The card.
 */
function searchCard(note: VaultNote, words: readonly string[], query: string): NoteCard {
  const lines = note.body.split("\n");
  const wordsNotInTitle = words.filter((word) => !note.name.toLowerCase().includes(word));
  const lineMatching = (wanted: readonly string[]): number =>
    lines.findIndex((line) => wanted.some((word) => line.toLowerCase().includes(word)));
  const matchLineIndex =
    wordsNotInTitle.length > 0 && lineMatching(wordsNotInTitle) !== -1
      ? lineMatching(wordsNotInTitle)
      : lineMatching(words);
  const headingAbove =
    matchLineIndex === -1
      ? undefined
      : findHeadings(note.body)
          .filter((found) => found.level > 1 && found.lineIndex <= matchLineIndex)
          .at(-1);
  const { heading, text } = cardSection(note, headingAbove?.text ?? null);
  return {
    id: cardId(note.path, heading),
    path: note.path,
    title: note.name,
    heading,
    reason: `Matches "${query}"`,
    text: cutForCard(secretFilter.redact(text, true)),
    source: "search",
    quote: null,
  };
}

/**
 * Makes the id a card is known by, so the same section is not shown twice.
 * @param path The note's path.
 * @param heading The section's heading, or null for the opening.
 * @returns The id.
 */
export function cardId(path: string, heading: string | null): string {
  return heading === null ? path : `${path}#${heading}`;
}

/**
 * Builds the link that opens a note in the Obsidian app.
 * @param vaultName The vault's name, as Obsidian knows it (its folder name).
 * @param path The note's path inside the vault.
 * @returns The obsidian:// link, with the path given without ".md".
 */
export function obsidianOpenLink(vaultName: string, path: string): string {
  return `obsidian://open?vault=${encodeURIComponent(vaultName)}&file=${encodeURIComponent(withoutMarkdownExtension(path))}`;
}
