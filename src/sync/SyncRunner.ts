import type { AccountFileSummary } from "@stagingmind/domain/context/accountFileContracts";
import { ACTIONS_BOARD_PATH } from "@stagingmind/domain/meetingNotes/actionsBoard";
import type { ApiClient } from "../api/ApiClient";
import { ApiProblem } from "../api/HttpTransport";
import { BoardTicks } from "../board/BoardTicks";
import { accountListingKey } from "../mirror/accountListing";
import { mirrorPathFor, tidyMirrorFolder } from "../mirror/mirrorPaths";
import { MirrorSync, type MirrorResult } from "../mirror/MirrorSync";
import { NoteSync, type NoteSyncOutcome } from "../notes/NoteSync";
import { mayReadAsSource } from "../notes/sourceNotes";
import type { PluginSettings } from "../settings/pluginSettings";
import type { VaultFiles } from "../vault/VaultFiles";

export interface SettingsKeeper {
  current(): PluginSettings;
  save(settings: PluginSettings): Promise<void>;
}

export type SyncOutcome =
  | { readonly kind: "notSignedIn" }
  | { readonly kind: "alreadyRunning" }
  | { readonly kind: "nothingNew" }
  | { readonly kind: "signedOut"; readonly message: string }
  | { readonly kind: "failed"; readonly message: string }
  | { readonly kind: "done"; readonly mirror: MirrorResult; readonly sending: NoteSyncOutcome };

const UNAUTHORIZED = 401;

export class SyncRunner {
  private isRunning = false;
  private noteSync: NoteSync | null = null;
  private noteSyncToken: string | null = null;
  private copiedListingKey: string | null = null;

  /**
   * Creates what runs a sync: the mirror pass, then the pass that syncs the ticked notes. Only one runs at a time.
   * When Staging Mind says the sign-in no longer works, the saved sign-in is forgotten.
   * @param vault The vault.
   * @param settings Reads and saves the plugin's settings.
   * @param apiFor Makes the API client for a token.
   * @returns A new SyncRunner.
   */
  constructor(
    private readonly vault: VaultFiles,
    private readonly settings: SettingsKeeper,
    private readonly apiFor: (token: string) => ApiClient,
  ) {}

  /**
   * Says whether a note that was created, changed, renamed or deleted at this path is one the note sync keeps on the
   * account, so a sync is worth running soon. Nothing is read.
   * @param path The note's vault path.
   * @returns True when syncing is on and the note is in a ticked area, or was synced before.
   */
  isSyncedNote(path: string): boolean {
    const settings = this.settings.current();
    return (
      settings.signIn !== null &&
      settings.sendsChangedNotes &&
      (mayReadAsSource(path, settings) || settings.syncedNotes[path] !== undefined)
    );
  }

  /**
   * Runs one sync, unless one is already running or nobody is signed in.
   * @returns What happened.
   */
  async syncNow(): Promise<SyncOutcome> {
    const signIn = this.settings.current().signIn;
    const noteSync = this.noteSyncForNow();
    if (signIn === null || noteSync === null) {
      return { kind: "notSignedIn" };
    }
    if (this.isRunning) {
      return { kind: "alreadyRunning" };
    }
    this.isRunning = true;
    try {
      const api = this.apiFor(signIn.token);
      const mirror = await this.mirrorFrom(api, await api.listAccountFiles());
      const sending = await noteSync.run(this.settings.current(), this.settings.current().syncedNotes);
      if (sending.kind === "synced") {
        await this.settings.save({ ...this.settings.current(), syncedNotes: sending.syncedNotes });
      }
      return { kind: "done", mirror, sending };
    } catch (error) {
      return this.failureOf(error);
    } finally {
      this.isRunning = false;
    }
  }

  /**
   * Checks cheaply whether Staging Mind has new or changed notes for the vault, such as a meeting's write-up or the
   * actions board, by asking once for the list of the account's files. Only when the list differs from the one last
   * copied are the notes copied; the ticked notes are left for the full sync.
   * @returns Nothing new, what was copied, or why nothing was checked.
   */
  async checkForNewFiles(): Promise<SyncOutcome> {
    const signIn = this.settings.current().signIn;
    if (signIn === null || this.noteSyncForNow() === null) {
      return { kind: "notSignedIn" };
    }
    if (this.isRunning) {
      return { kind: "alreadyRunning" };
    }
    this.isRunning = true;
    try {
      const api = this.apiFor(signIn.token);
      const accountFiles = await api.listAccountFiles();
      if (accountListingKey(accountFiles, this.settings.current().mirrorFolder) === this.copiedListingKey) {
        return { kind: "nothingNew" };
      }
      const mirror = await this.mirrorFrom(api, accountFiles);
      return { kind: "done", mirror, sending: { kind: "off" } };
    } catch (error) {
      return this.failureOf(error);
    } finally {
      this.isRunning = false;
    }
  }

  /**
   * Says whether a note that was created or changed at this path is the copy of the actions board, so the ticks the
   * person made on it are worth sending soon. Nothing is read.
   * @param path The note's vault path.
   * @returns True when signed in and the path is the board's copy in the mirror folder.
   */
  isActionsBoard(path: string): boolean {
    const settings = this.settings.current();
    const boardPath = mirrorPathFor(tidyMirrorFolder(settings.mirrorFolder), ACTIONS_BOARD_PATH) ?? "";
    return settings.signIn !== null && path.toLowerCase() === boardPath.toLowerCase();
  }

  /**
   * Sends the ticks the person made on the actions board in the vault, then copies the account's files into the
   * mirror folder, saves what was copied, and remembers the list once every file was copied, so later checks of an
   * unchanged list do nothing. When ticks were sent the files are listed again, so the write-ups and board they
   * changed are copied now; when they couldn't be sent, the board isn't copied over them.
   * @param api The API client for the current sign-in.
   * @param listed The account's files, just listed.
   * @returns What the mirror did.
   */
  private async mirrorFrom(api: ApiClient, listed: readonly AccountFileSummary[]): Promise<MirrorResult> {
    const before = this.settings.current();
    const ticks = await new BoardTicks(api, this.vault).send(listed, before);
    const accountFiles = ticks.sentTicks > 0 ? await api.listAccountFiles() : listed;
    const mirror = await new MirrorSync(api, this.vault).runWithListing(
      accountFiles,
      before.mirrorFolder,
      before.mirroredFiles,
      ticks.isSettled ? [] : [ACTIONS_BOARD_PATH],
    );
    const copiedBoard = mirror.copiedBoard ?? ticks.copiedBoard;
    await this.settings.save({ ...this.settings.current(), mirroredFiles: mirror.mirroredFiles, copiedBoard });
    const isAllCopied = mirror.failed.length === 0 && ticks.isSettled;
    this.copiedListingKey = isAllCopied ? accountListingKey(accountFiles, before.mirrorFolder) : null;
    return mirror;
  }

  /**
   * Turns a failed sync into an outcome, forgetting the sign-in when Staging Mind no longer accepts it.
   * @param error What was thrown.
   * @returns The outcome.
   */
  private async failureOf(error: unknown): Promise<SyncOutcome> {
    if (error instanceof ApiProblem && error.status === UNAUTHORIZED) {
      await this.settings.save({ ...this.settings.current(), signIn: null });
      return { kind: "signedOut", message: error.message };
    }
    return { kind: "failed", message: error instanceof Error ? error.message : "The sync failed. Try again." };
  }

  /**
   * Gives the note sync for the current sign-in, making a new one when the person signed in again.
   * @returns The note sync, or null when nobody is signed in.
   */
  private noteSyncForNow(): NoteSync | null {
    const signIn = this.settings.current().signIn;
    if (signIn === null) {
      this.noteSync = null;
      this.noteSyncToken = null;
      this.copiedListingKey = null;
      return null;
    }
    if (this.noteSync === null || this.noteSyncToken !== signIn.token) {
      this.noteSync = new NoteSync(this.apiFor(signIn.token), this.vault);
      this.noteSyncToken = signIn.token;
      this.copiedListingKey = null;
    }
    return this.noteSync;
  }
}
