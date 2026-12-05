import {
  actionsBoardMarkdown,
  actionsByProject,
  CARD_PART_SEPARATOR,
  cardActionText,
  DONE_LANE,
  noteName,
} from "./actionsBoard.js";
import type { MeetingNoteContents, NoteAction } from "./meetingNoteReading.js";

export interface BoardEdit {
  readonly path: string;
  readonly action: NoteAction;
  readonly isDone: boolean;
}

export interface BoardCardState {
  readonly isTicked: boolean;
  readonly isInDoneLane: boolean;
}

const CARD_LINE_PATTERN = /^\s*[-*+]\s+\[([ xX])\]\s+(.*?)\s*$/;
const LANE_PATTERN = /^##\s+(.*?)\s*$/;
const NOTE_LINK_PATTERN = /\[\[([^\]|#]+)(?:[#|][^\]]*)?\]\]/g;

/**
 * Reads the cards on an actions board: each card's key (its write-up's name and its action's words), whether its box
 * is ticked, and whether it sits in the Done lane.
 * @param markdown The board's text.
 * @returns Each card's state, by key. A card with no link to a write-up is left out.
 */
export function boardCardStates(markdown: string): ReadonlyMap<string, BoardCardState> {
  const states = new Map<string, BoardCardState>();
  let laneName = "";
  markdown.split(/\r?\n/).forEach((line) => {
    const lane = LANE_PATTERN.exec(line);
    if (lane !== null) {
      laneName = lane[1] ?? "";
      return;
    }
    const card = CARD_LINE_PATTERN.exec(line);
    const text = card?.[2] ?? "";
    const link = [...text.matchAll(NOTE_LINK_PATTERN)].at(-1)?.[1]?.trim();
    if (card === null || link === undefined) {
      return;
    }
    const words = (text.split(CARD_PART_SEPARATOR)[0] ?? "").trim();
    const key = cardKey(link.split("/").at(-1) ?? link, words);
    states.set(key, { isTicked: card[1] !== " ", isInDoneLane: laneName === DONE_LANE });
  });
  return states;
}

/**
 * Finds what the person changed on the board in their vault since Staging Mind last wrote it, matched to each action
 * in its write-up by the write-up's name and the action's words. A card moved into the Done lane is done, and one
 * moved out of it is open; otherwise a card whose box was ticked is done, and one unticked is open. Only changes that
 * differ from the write-up as it is now are given.
 * @param written The board as Staging Mind last wrote it, or null when it never has.
 * @param edited The board as it is in the vault, or null when it can't be read.
 * @param meetings The meeting notes as they are now.
 * @returns The actions to tick or untick in their write-ups.
 */
export function boardEdits(
  written: string | null,
  edited: string | null,
  meetings: readonly MeetingNoteContents[],
): readonly BoardEdit[] {
  if (written === null || edited === null || written === edited) {
    return [];
  }
  const changed = changedCards(boardCardStates(written), boardCardStates(edited));
  return meetings.flatMap((meeting) =>
    meeting.actions.flatMap((action) => {
      const isDone = changed.get(cardKey(noteName(meeting.path), cardActionText(action)));
      return isDone === undefined || isDone === action.isDone ? [] : [{ path: meeting.path, action, isDone }];
    }),
  );
}

/**
 * Names the write-ups that the cards the person changed on the board link to, so only those need reading to find
 * what to tick.
 * @param written The board as Staging Mind last wrote it, or null when it never has.
 * @param edited The board as it is in the vault, or null when it can't be read.
 * @returns The write-ups' names, in small letters.
 */
export function changedCardNoteNames(written: string | null, edited: string | null): ReadonlySet<string> {
  if (written === null || edited === null || written === edited) {
    return new Set();
  }
  return noteNamesOf([...changedCards(boardCardStates(written), boardCardStates(edited)).keys()]);
}

/**
 * Names every write-up a card on the board links to.
 * @param markdown The board's text.
 * @returns The write-ups' names, in small letters.
 */
export function boardNoteNames(markdown: string): ReadonlySet<string> {
  return noteNamesOf([...boardCardStates(markdown).keys()]);
}

/**
 * Writes a board again from the meetings as they are now, with only the actions it already has a card for, so what
 * was ticked or unticked since shows on it, in the right lane. Whose actions go on the board was settled when it was
 * first written, so it needn't be known here.
 * @param board The board as Staging Mind wrote it.
 * @param meetings The meeting notes its cards link to, as they are now.
 * @returns The board's new text.
 */
export function boardWrittenAgain(board: string, meetings: readonly MeetingNoteContents[]): string {
  const cards = boardCardStates(board);
  const onBoard = meetings.map((meeting) => ({
    ...meeting,
    actions: meeting.actions.filter((action) => cards.has(cardKey(noteName(meeting.path), cardActionText(action)))),
  }));
  return actionsBoardMarkdown(actionsByProject(onBoard));
}

/**
 * Gives the write-up names in card keys.
 * @param keys The card keys.
 * @returns The names, without repeats.
 */
function noteNamesOf(keys: readonly string[]): ReadonlySet<string> {
  return new Set(keys.map((key) => key.split("\n")[0] ?? ""));
}

/**
 * Works out which cards the person changed, and whether each is now done.
 * @param before The cards as Staging Mind wrote them.
 * @param after The cards as they are in the vault.
 * @returns Whether each changed card is done, by key.
 */
function changedCards(
  before: ReadonlyMap<string, BoardCardState>,
  after: ReadonlyMap<string, BoardCardState>,
): ReadonlyMap<string, boolean> {
  return new Map(
    [...after].flatMap(([key, now]) => {
      const was = before.get(key);
      if (was === undefined) {
        return [];
      }
      if (was.isInDoneLane !== now.isInDoneLane) {
        return [[key, now.isInDoneLane] as const];
      }
      return was.isTicked !== now.isTicked ? [[key, now.isTicked] as const] : [];
    }),
  );
}

/**
 * Makes the key a card is matched by.
 * @param noteNameOfMeeting The write-up's name, as the card links to it.
 * @param words The action's words.
 * @returns The key.
 */
function cardKey(noteNameOfMeeting: string, words: string): string {
  return `${noteNameOfMeeting.toLowerCase()}\n${words}`;
}
