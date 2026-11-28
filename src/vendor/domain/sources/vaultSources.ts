export interface VaultSources {
  readonly folders: readonly string[];
  readonly includesTopLevelNotes: boolean;
}

export interface SourceArea {
  readonly folder: string;
  readonly noteCount: number;
  readonly parentFolder: string | null;
}

export interface SourceAreaChoices {
  readonly topLevelNoteCount: number;
  readonly areas: readonly SourceArea[];
}

export const NO_SOURCES: VaultSources = { folders: [], includesTopLevelNotes: false };
export const MINIMUM_SUBFOLDER_NOTES_TO_CHOOSE = 3;

const SKIPPED_FOLDER_PREFIXES = [".obsidian", ".trash"];

/**
 * Lists the areas of a vault a person can let Staging Mind read: every top-level folder that holds notes, and inside
 * each, the folders that hold at least three, each with how many notes it holds, plus how many notes sit at the
 * vault's top level. Each top-level folder comes before its own subfolders, in alphabetical order. Only the paths are
 * needed, so no note is opened to make the list.
 * @param notePaths The paths of the vault's Markdown notes.
 * @returns The areas to choose from.
 */
export function sourceAreaChoices(notePaths: readonly string[]): SourceAreaChoices {
  const counts = new Map<string, number>();
  let topLevelNoteCount = 0;
  notePaths
    .filter((path) => !SKIPPED_FOLDER_PREFIXES.some((skipped) => path.startsWith(`${skipped}/`)))
    .forEach((path) => {
      const folders = path.split("/").slice(0, -1).slice(0, 2);
      if (folders.length === 0) {
        topLevelNoteCount += 1;
      }
      folders.forEach((_name, depth) => {
        const folder = folders.slice(0, depth + 1).join("/");
        counts.set(folder, (counts.get(folder) ?? 0) + 1);
      });
    });
  const areas = [...counts]
    .map(([folder, noteCount]) => ({ folder, noteCount, parentFolder: parentOf(folder) }))
    .filter((area) => area.parentFolder === null || area.noteCount >= MINIMUM_SUBFOLDER_NOTES_TO_CHOOSE)
    .sort((first, second) => first.folder.localeCompare(second.folder));
  return { topLevelNoteCount, areas };
}

/**
 * Says whether a note is in the areas Staging Mind may read: inside one of the chosen folders at any depth, or at the
 * vault's top level when top-level notes are chosen. Folder names are compared without regard to capitals, as Windows
 * and macOS do.
 * @param notePath The note's path inside the vault.
 * @param sources The chosen areas.
 * @returns True when the note may be read.
 */
export function isInSources(notePath: string, sources: VaultSources): boolean {
  if (!notePath.includes("/")) {
    return sources.includesTopLevelNotes;
  }
  const path = notePath.toLowerCase();
  return sources.folders.some((folder) => path.startsWith(`${folder.toLowerCase()}/`));
}

/**
 * Ticks or unticks a folder. Ticking a folder takes its subfolders off the list, since they are read anyway.
 * @param sources The chosen areas.
 * @param folder The folder ticked or unticked.
 * @returns The new areas.
 */
export function withFolderToggled(sources: VaultSources, folder: string): VaultSources {
  if (sources.folders.includes(folder)) {
    return { ...sources, folders: sources.folders.filter((chosen) => chosen !== folder) };
  }
  const withoutInside = sources.folders.filter((chosen) => !chosen.startsWith(`${folder}/`));
  return { ...sources, folders: [...withoutInside, folder].sort((first, second) => first.localeCompare(second)) };
}

/**
 * Says whether nothing is chosen, so nothing could be read.
 * @param sources The chosen areas.
 * @returns True when no folder and no top-level notes are chosen.
 */
export function hasNoSources(sources: VaultSources): boolean {
  return sources.folders.length === 0 && !sources.includesTopLevelNotes;
}

/**
 * Reads areas kept as JSON, refusing anything that isn't a list of folders and a top-level choice.
 * @param text The JSON, or null when nothing was kept.
 * @returns The areas, or null.
 */
export function readVaultSources(text: string | null): VaultSources | null {
  if (text === null) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed !== "object" || parsed === null) {
      return null;
    }
    const { folders, includesTopLevelNotes } = parsed as Record<string, unknown>;
    const isFolderList = Array.isArray(folders) && folders.every((folder) => typeof folder === "string");
    return isFolderList && typeof includesTopLevelNotes === "boolean"
      ? { folders: folders as string[], includesTopLevelNotes }
      : null;
  } catch {
    return null;
  }
}

/**
 * Finds the folder a folder sits in.
 * @param folder The folder's path.
 * @returns Its parent's path, or null for a top-level folder.
 */
function parentOf(folder: string): string | null {
  const slash = folder.lastIndexOf("/");
  return slash === -1 ? null : folder.slice(0, slash);
}
