import type { ApiClient } from "../api/ApiClient";
import type { MirroredFile } from "../settings/pluginSettings";
import type { VaultFiles } from "../vault/VaultFiles";
import { isInsideFolder, tidyMirrorFolder } from "./mirrorPaths";
import { type MirrorFolderFile, planMirror } from "./mirrorPlan";
import { readStagingMindId, withStagingMindId } from "./stagingMindId";

export interface MirrorResult {
  readonly downloaded: number;
  readonly removed: number;
  readonly unchanged: number;
  readonly notOurs: readonly string[];
  readonly failed: readonly string[];
  readonly mirroredFiles: Readonly<Record<string, MirroredFile>>;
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
    const mirrorFolder = tidyMirrorFolder(mirrorFolderSetting);
    const accountFiles = await this.api.listAccountFiles();
    const folderFiles = await this.readMirrorFolder(mirrorFolder);
    const plan = planMirror(accountFiles, mirrorFolder, folderFiles, mirrored);
    const accountPaths = new Set(accountFiles.map((file) => file.path));
    const record = new Map(Object.entries(mirrored).filter(([accountPath]) => accountPaths.has(accountPath)));
    const failed: string[] = [];
    let downloaded = 0;
    for (const download of plan.downloads) {
      try {
        const text = await this.api.readAccountFile(download.accountPath);
        await this.vault.writeText(download.vaultPath, withStagingMindId(text, download.accountPath));
        record.set(download.accountPath, { updatedAt: download.updatedAt, vaultPath: download.vaultPath });
        downloaded += 1;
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
      downloaded,
      removed,
      unchanged: plan.unchangedCount,
      notOurs: plan.notOurs,
      failed,
      mirroredFiles: Object.fromEntries(record),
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
