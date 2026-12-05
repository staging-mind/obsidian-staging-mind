import type { AccountFileSummary } from "@stagingmind/domain/context/accountFileContracts";
import { ACTIONS_BOARD_PATH } from "@stagingmind/domain/meetingNotes/actionsBoard";
import type { ApiClient } from "../api/ApiClient";
import type { MirroredFile } from "../settings/pluginSettings";
import type { VaultFiles } from "../vault/VaultFiles";
import { isInsideFolder, tidyMirrorFolder } from "./mirrorPaths";
import { type MirrorFolderFile, planMirror } from "./mirrorPlan";
import { readStagingMindId, withStagingMindId } from "./stagingMindId";

export interface MirrorCopy {
  readonly accountPath: string;
  readonly vaultPath: string;
  readonly isArrival: boolean;
}

export interface MirrorResult {
  readonly copies: readonly MirrorCopy[];
  readonly downloaded: number;
  readonly removed: number;
  readonly unchanged: number;
  readonly notOurs: readonly string[];
  readonly failed: readonly string[];
  readonly mirroredFiles: Readonly<Record<string, MirroredFile>>;
  readonly copiedBoard: string | null;
}

export class MirrorSync {
  /**
   * Creates the one-way mirror: Staging Mind's notes kept with the account are copied into the mirror folder, each
   * with its stagingmind_id. Only notes carrying a stagingmind_id are ever overwritten or removed, and nothing outside
   * the mirror folder is touched.
   * @param api Reads the account's files.
   * @param vault Reads and writes the vault.
   * @returns A new MirrorSync.
   */
  constructor(
    private readonly api: ApiClient,
    private readonly vault: VaultFiles,
  ) {}

  /**
   * Runs one pass of the mirror.
   * @param mirrorFolderSetting The mirror folder as the person set it.
   * @param mirrored What earlier passes copied, by account path.
   * @returns What changed, what was left alone because it isn't Staging Mind's, and the new record of copies.
   * @throws ApiProblem when the account's files can't be listed.
   */
  async run(mirrorFolderSetting: string, mirrored: Readonly<Record<string, MirroredFile>>): Promise<MirrorResult> {
    return this.runWithListing(await this.api.listAccountFiles(), mirrorFolderSetting, mirrored);
  }

  /**
   * Runs one pass of the mirror from a list of the account's files already fetched, so a check that has just listed
   * them doesn't ask again. A copy counts as an arrival when earlier passes copied other files but not this one, so the
   * first pass after signing in announces nothing.
   * @param accountFiles The account's files, as the API listed them.
   * @param mirrorFolderSetting The mirror folder as the person set it.
   * @param mirrored What earlier passes copied, by account path.
   * @param heldBack Account paths not to copy this pass, such as an actions board with ticks not yet sent, so they
   * aren't overwritten; they are copied on a later pass.
   * @returns What changed, what was left alone because it isn't Staging Mind's, the new record of copies, and the
   * actions board as copied into the vault, or null when it wasn't copied this pass.
   */
  async runWithListing(
    accountFiles: readonly AccountFileSummary[],
    mirrorFolderSetting: string,
    mirrored: Readonly<Record<string, MirroredFile>>,
    heldBack: readonly string[] = [],
  ): Promise<MirrorResult> {
    const mirrorFolder = tidyMirrorFolder(mirrorFolderSetting);
    const hasEarlierCopies = Object.keys(mirrored).length > 0;
    const folderFiles = await this.readMirrorFolder(mirrorFolder);
    const fullPlan = planMirror(accountFiles, mirrorFolder, folderFiles, mirrored);
    const plan = {
      ...fullPlan,
      downloads: fullPlan.downloads.filter((download) => !heldBack.includes(download.accountPath)),
    };
    const accountPaths = new Set(accountFiles.map((file) => file.path));
    const record = new Map(Object.entries(mirrored).filter(([accountPath]) => accountPaths.has(accountPath)));
    const failed: string[] = [];
    const copies: MirrorCopy[] = [];
    let copiedBoard: string | null = null;
    for (const download of plan.downloads) {
      try {
        const text = await this.api.readAccountFile(download.accountPath);
        const vaultText = withStagingMindId(text, download.accountPath);
        await this.vault.writeText(download.vaultPath, vaultText);
        copiedBoard = download.accountPath === ACTIONS_BOARD_PATH ? vaultText : copiedBoard;
        record.set(download.accountPath, { updatedAt: download.updatedAt, vaultPath: download.vaultPath });
        const isArrival = hasEarlierCopies && mirrored[download.accountPath] === undefined;
        copies.push({ accountPath: download.accountPath, vaultPath: download.vaultPath, isArrival });
      } catch {
        failed.push(download.vaultPath);
      }
    }
    let removed = 0;
    for (const vaultPath of plan.removals) {
      const isStillOurs = readStagingMindId((await this.vault.readText(vaultPath)) ?? "") !== null;
      if (isStillOurs) {
        await this.vault.moveToTrash(vaultPath);
        removed += 1;
      }
    }
    return {
      copies,
      downloaded: copies.length,
      removed,
      unchanged: plan.unchangedCount,
      notOurs: plan.notOurs,
      failed,
      mirroredFiles: Object.fromEntries(record),
      copiedBoard,
    };
  }

  /**
   * Reads which Markdown notes are in the mirror folder and the stagingmind_id each carries. The notes are only read
   * here on the device, to tell Staging Mind's copies from the person's own; nothing is sent.
   * @param mirrorFolder The tidied mirror folder.
   * @returns The notes.
   */
  private async readMirrorFolder(mirrorFolder: string): Promise<readonly MirrorFolderFile[]> {
    const paths = this.vault.listMarkdownPaths().filter((path) => isInsideFolder(path, mirrorFolder));
    return Promise.all(
      paths.map(async (vaultPath) => ({
        vaultPath,
        stagingMindId: readStagingMindId((await this.vault.readText(vaultPath)) ?? ""),
      })),
    );
  }
}
