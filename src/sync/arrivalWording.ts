import { ACTIONS_BOARD_PATH } from "@stagingmind/domain/meetingNotes/actionsBoard";
import { MEETINGS_FOLDER_NAME } from "@stagingmind/domain/meetingNotes/meetingNoteFiles";
import type { MirrorCopy } from "../mirror/MirrorSync";

export interface ArrivalNotice {
  readonly message: string;
  readonly openPath: string;
}

/**
 * Says which new meeting write-ups have just reached the vault, for a notice the person can click to open the first
 * one, and mentions the actions board when it was refreshed alongside. Write-ups copied on the first pass after
 * signing in, and later edits to write-ups already in the vault, are not announced.
 * @param copies The notes the mirror just copied into the vault.
 * @returns The notice, or null when no new write-up arrived.
 */
export function describeArrivals(copies: readonly MirrorCopy[]): ArrivalNotice | null {
  const writeUps = copies.filter((copy) => copy.isArrival && isMeetingWriteUp(copy.accountPath));
  const firstWriteUp = writeUps[0];
  if (firstWriteUp === undefined) {
    return null;
  }
  const firstName = nameOf(firstWriteUp.accountPath);
  const lead =
    writeUps.length === 1
      ? `The write-up of ${firstName} is in your vault.`
      : `${writeUps.length} new meeting write-ups are in your vault.`;
  const actionsBoard = copies.some((copy) => copy.accountPath === ACTIONS_BOARD_PATH)
    ? " Your actions board is up to date too."
    : "";
  const invitation = writeUps.length === 1 ? "Click to open it." : `Click to open ${firstName}.`;
  return { message: `Staging Mind: ${lead}${actionsBoard} ${invitation}`, openPath: firstWriteUp.vaultPath };
}

/**
 * Says whether an account file is a meeting's write-up: a note directly in the Meetings folder.
 * @param accountPath The file's account path, such as "Meetings/2026-11-30 Standup.md".
 * @returns True for a write-up.
 */
function isMeetingWriteUp(accountPath: string): boolean {
  const segments = accountPath.split("/");
  return segments.length === 2 && segments[0] === MEETINGS_FOLDER_NAME && accountPath.toLowerCase().endsWith(".md");
}

/**
 * Gives a note's name without its folder or extension.
 * @param accountPath The file's account path.
 * @returns Such as "2026-11-30 Standup".
 */
function nameOf(accountPath: string): string {
  return (accountPath.split("/").at(-1) ?? accountPath).replace(/\.md$/i, "");
}
