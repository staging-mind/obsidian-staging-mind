import { DEFAULT_MIRROR_FOLDER } from "../settings/pluginSettings";

const NEVER_MIRRORED_FOLDERS = ["transcripts", "synced notes"];

/**
 * Tidies the mirror folder the person typed: forward slashes, no leading or trailing slash, no "." or ".." parts and
 * never inside Obsidian's own folders. An empty or unusable folder falls back to "Staging Mind", so the mirror never
 * writes at the top of the vault.
 * @param folder The folder as typed, such as "/Staging Mind/".
 * @returns The tidied folder.
 */
export function tidyMirrorFolder(folder: string): string {
  const segments = splitPath(folder);
  const isUsable =
    segments.length > 0 && !segments.includes("..") && !segments[0]?.startsWith(".") && segments.every(isPlainName);
  return isUsable ? segments.join("/") : DEFAULT_MIRROR_FOLDER;
}

/**
 * Works out where in the vault an account file is copied: the same path inside the mirror folder. Only Markdown files
 * are copied, since only they can carry a stagingmind_id, and never anything in a Transcripts folder.
 * @param mirrorFolder The tidied mirror folder.
 * @param accountPath The account file's path, such as "Meetings/2026-11-14 Standup.md".
 * @returns The vault path, or null when the file isn't copied.
 */
export function mirrorPathFor(mirrorFolder: string, accountPath: string): string | null {
  const segments = splitPath(accountPath);
  const isCopied =
    segments.length > 0 &&
    segments.every(isPlainName) &&
    !segments.includes("..") &&
    accountPath.toLowerCase().endsWith(".md") &&
    !segments.slice(0, -1).some((segment) => NEVER_MIRRORED_FOLDERS.includes(segment.toLowerCase()));
  return isCopied ? [mirrorFolder, ...segments].join("/") : null;
}

/**
 * Says whether a vault path is inside a folder, comparing without regard to capitals as Windows and macOS do.
 * @param path The vault path.
 * @param folder The folder.
 * @returns True when the path is inside it at any depth.
 */
export function isInsideFolder(path: string, folder: string): boolean {
  return path.toLowerCase().startsWith(`${folder.toLowerCase()}/`);
}

/**
 * Lists the folders a file needs, outermost first, such as "A" and "A/B" for "A/B/c.md".
 * @param path The file's vault path.
 * @returns The folders.
 */
export function foldersOf(path: string): readonly string[] {
  const segments = path.split("/").slice(0, -1);
  return segments.map((_segment, index) => segments.slice(0, index + 1).join("/"));
}

/**
 * Splits a path into its parts, dropping empty and "." parts.
 * @param path The path, with either slash.
 * @returns The parts.
 */
function splitPath(path: string): string[] {
  return path
    .trim()
    .split(/[\\/]+/)
    .filter((segment) => segment !== "" && segment !== ".");
}

/**
 * Says whether a path part is an ordinary name, with no space at either end and no characters vaults refuse.
 * @param segment The part.
 * @returns True when it can be a file or folder name.
 */
function isPlainName(segment: string): boolean {
  return segment.trim() === segment && !/[<>:"|?*\u0000-\u001f]/.test(segment);
}
