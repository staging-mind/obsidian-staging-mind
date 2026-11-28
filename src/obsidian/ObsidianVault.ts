import { type App, normalizePath, TFile, TFolder } from "obsidian";
import { foldersOf } from "../mirror/mirrorPaths";
import type { VaultFiles } from "../vault/VaultFiles";

export class ObsidianVault implements VaultFiles {
  /**
   * Creates the vault adapter over Obsidian's own vault API, so the plugin works the same on desktop and on phones.
   * @param app The Obsidian app.
   * @returns A new ObsidianVault.
   */
  constructor(private readonly app: App) {}

  /**
   * Gives the vault's name.
   * @returns The name.
   */
  get vaultName(): string {
    return this.app.vault.getName();
  }

  /**
   * Lists every Markdown note's path, without opening any.
   * @returns The paths.
   */
  listMarkdownPaths(): readonly string[] {
    return this.app.vault.getMarkdownFiles().map((file) => file.path);
  }

  /**
   * Reads a note's text.
   * @param path The note's vault path.
   * @returns The text, or null when there is no such note.
   */
  async readText(path: string): Promise<string | null> {
    const file = this.app.vault.getAbstractFileByPath(normalizePath(path));
    return file instanceof TFile ? this.app.vault.cachedRead(file) : null;
  }

  /**
   * Writes a note, creating it and its folders when needed and replacing its text when it is there.
   * @param path The note's vault path.
   * @param text The text.
   * @returns Nothing.
   * @throws Error when a folder is in the way of the note.
   */
  async writeText(path: string, text: string): Promise<void> {
    const notePath = normalizePath(path);
    for (const folder of foldersOf(notePath)) {
      if (this.app.vault.getAbstractFileByPath(folder) === null) {
        await this.app.vault.createFolder(folder);
      }
    }
    const existing = this.app.vault.getAbstractFileByPath(notePath);
    if (existing instanceof TFolder) {
      throw new Error(`${notePath} is a folder.`);
    }
    if (existing instanceof TFile) {
      await this.app.vault.modify(existing, text);
      return;
    }
    await this.app.vault.create(notePath, text);
  }

  /**
   * Moves a note to the bin the person chose in Obsidian's settings, so it can be got back.
   * @param path The note's vault path.
   * @returns Nothing.
   */
  async moveToTrash(path: string): Promise<void> {
    const file = this.app.vault.getAbstractFileByPath(normalizePath(path));
    if (file instanceof TFile) {
      await this.app.fileManager.trashFile(file);
    }
  }
}
