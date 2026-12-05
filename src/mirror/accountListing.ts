import type { AccountFileSummary } from "@stagingmind/domain/context/accountFileContracts";
import { tidyMirrorFolder } from "./mirrorPaths";

/**
 * Sums up a list of the account's files, with the mirror folder they are copied into, as one line of text that
 * changes whenever a file is added, changed or deleted, or the folder changes. Two equal lines mean there is nothing
 * new to copy since the earlier list.
 * @param accountFiles The account's files, as the API lists them, in any order.
 * @param mirrorFolderSetting The mirror folder as the person set it.
 * @returns The summary line.
 */
export function accountListingKey(accountFiles: readonly AccountFileSummary[], mirrorFolderSetting: string): string {
  const files = accountFiles
    .map((file) => `${file.path}\u0000${file.updatedAt}`)
    .sort()
    .join("\u0001");
  return `${tidyMirrorFolder(mirrorFolderSetting)}\u0002${files}`;
}
