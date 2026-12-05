import type { AccountFileSummary } from "@stagingmind/domain/context/accountFileContracts";
import { ACTIONS_BOARD_PATH, noteName } from "@stagingmind/domain/meetingNotes/actionsBoard";
import {
  boardEdits,
  boardNoteNames,
  boardWrittenAgain,
  changedCardNoteNames,
} from "@stagingmind/domain/meetingNotes/actionsBoardEdits";
import { MEETINGS_FOLDER_NAME } from "@stagingmind/domain/meetingNotes/meetingNoteFiles";
import { readMeetingNote } from "@stagingmind/domain/meetingNotes/meetingNoteReading";
import { withActionTicked } from "@stagingmind/domain/meetingNotes/noteTicks";
import type { ApiClient } from "../api/ApiClient";
import { ApiProblem } from "../api/HttpTransport";
import { mirrorPathFor, tidyMirrorFolder } from "../mirror/mirrorPaths";
import { readStagingMindId, withStagingMindId } from "../mirror/stagingMindId";
import type { MirroredFile } from "../settings/pluginSettings";
import type { VaultFiles } from "../vault/VaultFiles";

export interface BoardTicksResult {
  readonly isSettled: boolean;
  readonly sentTicks: number;
  readonly copiedBoard: string | null;
}

export interface BoardTicksMemory {
  readonly mirrorFolder: string;
  readonly copiedBoard: string | null;
  readonly mirroredFiles: Readonly<Record<string, MirroredFile>>;
}

const UNAUTHORIZED = 401;

export class BoardTicks {
  /**
   * Creates what carries the person's ticks on the actions board in their vault into their account: each card they
   * ticked, unticked or moved in or out of Done ticks or unticks that action in its write-up, which is Staging Mind's
   * own file kept with the account, and the account's board is written again to match. Only the board's copy in the
   * mirror folder is read, and nothing in the vault is written here.
   * @param api Reads and writes the account's files.
   * @param vault Reads the board's copy in the vault.
   * @returns A new BoardTicks.
   */
  constructor(
    private readonly api: ApiClient,
    private readonly vault: VaultFiles,
  ) {}

  /**
   * Sends what the person changed on the board since it was last copied into the vault. When a change can't be sent,
   * the board is left unsettled, so the next copy from the account doesn't overwrite the ticks before they are sent.
   * @param accountFiles The account's files, as just listed.
   * @param memory The mirror folder, the board as last copied into it, and what earlier passes copied.
   * @returns Whether every change was sent, how many actions were ticked or unticked, and the board to compare with
   * next time.
   * @throws ApiProblem when the sign-in no longer works.
   */
  async send(accountFiles: readonly AccountFileSummary[], memory: BoardTicksMemory): Promise<BoardTicksResult> {
    const vaultPath = mirrorPathFor(tidyMirrorFolder(memory.mirrorFolder), ACTIONS_BOARD_PATH) ?? "";
    const edited = await this.vault.readText(vaultPath);
    if (edited === null || readStagingMindId(edited) !== ACTIONS_BOARD_PATH) {
      return { isSettled: true, sentTicks: 0, copiedBoard: memory.copiedBoard };
    }
    try {
      const written = memory.copiedBoard ?? (await this.boardAsCopied(accountFiles, memory.mirroredFiles));
      const sentTicks = await this.sendChanges(accountFiles, written, edited);
      return { isSettled: true, sentTicks, copiedBoard: edited };
    } catch (error) {
      if (error instanceof ApiProblem && error.status === UNAUTHORIZED) {
        throw error;
      }
      return { isSettled: false, sentTicks: 0, copiedBoard: memory.copiedBoard };
    }
  }

  /**
   * Ticks or unticks, in their write-ups, the actions whose cards the person changed, then writes the account's board
   * again when any was changed.
   * @param accountFiles The account's files.
   * @param written The board as it was copied into the vault, or null when that isn't known.
   * @param edited The board as it is in the vault now.
   * @returns How many actions were ticked or unticked.
   */
  private async sendChanges(
    accountFiles: readonly AccountFileSummary[],
    written: string | null,
    edited: string,
  ): Promise<number> {
    const names = changedCardNoteNames(written, edited);
    if (names.size === 0) {
      return 0;
    }
    const writeUps = await this.readWriteUps(accountFiles, names, new Map());
    const meetings = [...writeUps].map(([path, markdown]) => readMeetingNote(path, markdown));
    let sentTicks = 0;
    for (const edit of boardEdits(written, edited, meetings)) {
      const ticked = withActionTicked(writeUps.get(edit.path) ?? "", edit.action, edit.isDone);
      if (ticked !== null) {
        await this.api.writeAccountFile(edit.path, ticked);
        writeUps.set(edit.path, ticked);
        sentTicks += 1;
      }
    }
    if (sentTicks > 0) {
      await this.writeBoardAgain(accountFiles, writeUps);
    }
    return sentTicks;
  }

  /**
   * Writes the account's board again from the write-ups as they are now, so the Actions page, the board kept with the
   * account and the next copy into the vault all agree.
   * @param accountFiles The account's files.
   * @param writeUps The write-ups already read, by path, with their newest text.
   * @returns When the board is written, or left alone when the account has none or it already matches.
   */
  private async writeBoardAgain(
    accountFiles: readonly AccountFileSummary[],
    writeUps: ReadonlyMap<string, string>,
  ): Promise<void> {
    if (!accountFiles.some((file) => file.path === ACTIONS_BOARD_PATH)) {
      return;
    }
    const board = await this.api.readAccountFile(ACTIONS_BOARD_PATH);
    const allWriteUps = await this.readWriteUps(accountFiles, boardNoteNames(board), writeUps);
    const meetings = [...allWriteUps].map(([path, markdown]) => readMeetingNote(path, markdown));
    const boardNow = boardWrittenAgain(board, meetings);
    if (boardNow !== board) {
      await this.api.writeAccountFile(ACTIONS_BOARD_PATH, boardNow);
    }
  }

  /**
   * Reads the meeting write-ups with the given names from the account, skipping ones already read.
   * @param accountFiles The account's files.
   * @param names The write-ups' names, in small letters.
   * @param alreadyRead Write-ups already read, by path.
   * @returns Every write-up with one of the names, by path, with its text.
   */
  private async readWriteUps(
    accountFiles: readonly AccountFileSummary[],
    names: ReadonlySet<string>,
    alreadyRead: ReadonlyMap<string, string>,
  ): Promise<Map<string, string>> {
    const writeUps = new Map(alreadyRead);
    const paths = accountFiles
      .map((file) => file.path)
      .filter((path) => isMeetingWriteUp(path) && names.has(noteName(path).toLowerCase()) && !writeUps.has(path));
    for (const path of paths) {
      writeUps.set(path, await this.api.readAccountFile(path));
    }
    return writeUps;
  }

  /**
   * Works out the board as it was last copied into the vault when that wasn't remembered, as after updating the
   * plugin: the account's board, when the vault's copy of it is still current.
   * @param accountFiles The account's files.
   * @param mirrored What earlier passes copied, by account path.
   * @returns The board as copied, or null when it can't be known.
   */
  private async boardAsCopied(
    accountFiles: readonly AccountFileSummary[],
    mirrored: Readonly<Record<string, MirroredFile>>,
  ): Promise<string | null> {
    const listed = accountFiles.find((file) => file.path === ACTIONS_BOARD_PATH);
    if (listed === undefined || mirrored[ACTIONS_BOARD_PATH]?.updatedAt !== listed.updatedAt) {
      return null;
    }
    return withStagingMindId(await this.api.readAccountFile(ACTIONS_BOARD_PATH), ACTIONS_BOARD_PATH);
  }
}

/**
 * Says whether an account path is a meeting's write-up: a note at the top of the meetings folder.
 * @param path The account path.
 * @returns True for a write-up.
 */
function isMeetingWriteUp(path: string): boolean {
  const segments = path.split("/");
  return segments.length === 2 && segments[0] === MEETINGS_FOLDER_NAME && path.toLowerCase().endsWith(".md");
}
