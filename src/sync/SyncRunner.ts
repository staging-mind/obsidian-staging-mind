import type { ApiClient } from "../api/ApiClient";
import { ApiProblem } from "../api/HttpTransport";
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
  | { readonly kind: "signedOut"; readonly message: string }
  | { readonly kind: "failed"; readonly message: string }
  | { readonly kind: "done"; readonly mirror: MirrorResult; readonly sending: NoteSyncOutcome };

const UNAUTHORIZED = 401;

export class SyncRunner {
  private isRunning = false;
  private noteSync: NoteSync | null = null;
  private noteSyncToken: string | null = null;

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
      const before = this.settings.current();
      const mirror = await new MirrorSync(this.apiFor(signIn.token), this.vault).run(
        before.mirrorFolder,
        before.mirroredFiles,
      );
      await this.settings.save({ ...this.settings.current(), mirroredFiles: mirror.mirroredFiles });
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
      return null;
    }
    if (this.noteSync === null || this.noteSyncToken !== signIn.token) {
      this.noteSync = new NoteSync(this.apiFor(signIn.token), this.vault);
      this.noteSyncToken = signIn.token;
    }
    return this.noteSync;
  }
}
