import type { AccountFileSummary } from "@stagingmind/domain/context/accountFileContracts";
import type { MirroredFile } from "../settings/pluginSettings";
import { mirrorPathFor } from "./mirrorPaths";

export interface MirrorFolderFile {
  readonly vaultPath: string;
  readonly stagingMindId: string | null;
}

export interface MirrorDownload {
  readonly accountPath: string;
  readonly vaultPath: string;
  readonly updatedAt: string;
}

export interface MirrorPlan {
  readonly downloads: readonly MirrorDownload[];
  readonly removals: readonly string[];
  readonly notOurs: readonly string[];
  readonly unchangedCount: number;
  readonly notCopiedCount: number;
}

/**
 * Plans one pass of the one-way mirror from the account into the vault's mirror folder:
 * - an account file is downloaded when nothing is at its place in the vault yet, or the note there is its earlier copy
 *   (it carries the file's stagingmind_id) and the account's file has changed since;
 * - a note at that place without the same stagingmind_id is the person's own and is never touched;
 * - a note in the mirror folder that carries a stagingmind_id for a file the account no longer has, or no longer
 *   copies, is removed;
 * - notes without a stagingmind_id are never removed.
 * @param accountFiles The account's files, as the API lists them.
 * @param mirrorFolder The tidied mirror folder.
 * @param folderFiles The Markdown notes already in the mirror folder, with the stagingmind_id each carries.
 * @param mirrored What earlier passes copied, by account path.
 * @returns What to download, what to remove, and what was left alone.
 */
export function planMirror(
  accountFiles: readonly AccountFileSummary[],
  mirrorFolder: string,
  folderFiles: readonly MirrorFolderFile[],
  mirrored: Readonly<Record<string, MirroredFile>>,
): MirrorPlan {
  const folderFilesByPath = new Map(folderFiles.map((file) => [file.vaultPath.toLowerCase(), file]));
  const copiedPaths = new Set(
    accountFiles.filter((file) => mirrorPathFor(mirrorFolder, file.path) !== null).map((file) => file.path),
  );
  const downloads: MirrorDownload[] = [];
  const notOurs: string[] = [];
  let unchangedCount = 0;
  let notCopiedCount = 0;
  accountFiles.forEach((accountFile) => {
    const vaultPath = mirrorPathFor(mirrorFolder, accountFile.path);
    if (vaultPath === null) {
      notCopiedCount += 1;
      return;
    }
    const existing = folderFilesByPath.get(vaultPath.toLowerCase());
    if (existing !== undefined && existing.stagingMindId !== accountFile.path) {
      notOurs.push(existing.vaultPath);
      return;
    }
    const earlierCopy = mirrored[accountFile.path];
    const isCurrent =
      existing !== undefined && earlierCopy?.updatedAt === accountFile.updatedAt && earlierCopy.vaultPath === vaultPath;
    if (isCurrent) {
      unchangedCount += 1;
      return;
    }
    downloads.push({ accountPath: accountFile.path, vaultPath, updatedAt: accountFile.updatedAt });
  });
  const removals = folderFiles
    .filter((file) => file.stagingMindId !== null && !copiedPaths.has(file.stagingMindId))
    .map((file) => file.vaultPath);
  return { downloads, removals, notOurs, unchangedCount, notCopiedCount };
}
