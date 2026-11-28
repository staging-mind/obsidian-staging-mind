import { isHiddenNoteText } from "@stagingmind/domain/prep/hiddenNotes";
import { isMarkdownPath } from "@stagingmind/domain/prep/obsidianNotes";
import { SecretFilter } from "@stagingmind/domain/prep/SecretFilter";
import { MAXIMUM_NOTE_CHARACTERS } from "@stagingmind/domain/prep/noteLimits";
import {
  isInSources,
  sourceAreaChoices,
  type SourceAreaChoices,
  type VaultSources,
} from "@stagingmind/domain/sources/vaultSources";
import { isInsideFolder, tidyMirrorFolder } from "../mirror/mirrorPaths";

export interface SourceRules {
  readonly sources: VaultSources;
  readonly hiddenTag: string;
  readonly mirrorFolder: string;
}

const SKIPPED_FOLDERS = [".obsidian", ".trash"];
const secretFilter = new SecretFilter();

/**
 * Says whether a note's path lets it be read as a source, before it is opened: a Markdown note in a ticked area, not
 * in the mirror folder (Staging Mind's own notes never go back), not in Obsidian's own folders or the bin, and not a
 * file that looks like it holds secrets.
 * @param path The note's vault path.
 * @param rules The ticked areas, the hidden tag and the mirror folder.
 * @returns True when the note may be opened to check its tags.
 */
export function mayReadAsSource(path: string, rules: SourceRules): boolean {
  return (
    isMarkdownPath(path) &&
    isInSources(path, rules.sources) &&
    !isInsideFolder(path, tidyMirrorFolder(rules.mirrorFolder)) &&
    !SKIPPED_FOLDERS.some((folder) => isInsideFolder(path, folder)) &&
    !secretFilter.isSecretPath(path)
  );
}

/**
 * Prepares a note's text to be sent, or refuses it: a note tagged "personal" or with the hidden tag, in its front
 * matter or its text, is never sent. Very long notes are cut, as the web app cuts them, and anything that looks like
 * a key or token is replaced with [redacted].
 * @param text The note's text.
 * @param hiddenTag The person's hidden tag.
 * @returns The text to send, or null when the note must stay on the device.
 */
export function sendableText(text: string, hiddenTag: string): string | null {
  if (isHiddenNoteText(text, hiddenTag)) {
    return null;
  }
  return secretFilter.redact(text.slice(0, MAXIMUM_NOTE_CHARACTERS), false);
}

/**
 * Lists the areas to tick in settings, from the vault's note paths, leaving out the mirror folder.
 * @param notePaths The vault's Markdown note paths.
 * @param mirrorFolder The mirror folder as set.
 * @returns The areas.
 */
export function areasToTick(notePaths: readonly string[], mirrorFolder: string): SourceAreaChoices {
  const folder = tidyMirrorFolder(mirrorFolder);
  return sourceAreaChoices(notePaths.filter((path) => !isInsideFolder(path, folder)));
}
