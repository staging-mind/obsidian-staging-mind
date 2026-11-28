import type { ApiClient } from "../api/ApiClient";
import { ApiProblem } from "../api/HttpTransport";
import type { VaultFiles } from "../vault/VaultFiles";
import { mayReadAsSource, sendableText, type SourceRules } from "./sourceNotes";

export type SyncedNotes = Readonly<Record<string, string>>;

export interface NoteSyncCounts {
  readonly sentCount: number;
  readonly removedCount: number;
  readonly notKeptCount: number;
  readonly isStopped: boolean;
}

export type NoteSyncOutcome =
  | { readonly kind: "off" }
  | { readonly kind: "notTaken" }
  | ({ readonly kind: "synced"; readonly syncedNotes: SyncedNotes } & NoteSyncCounts);

const BAD_REQUEST = 400;
const UNAUTHORIZED = 401;

export class NoteSync {
  private isTaken: boolean | null = null;

  /**
   * Creates what keeps the notes in the ticked areas of the vault synced with the person's Staging Mind account, used
   * only when the person has turned on "Sync ticked notes". A note is checked by path before it is opened, and by tag
   * before it is sent, so notes tagged "personal" or the hidden tag never leave the device.
   * @param api Keeps and removes the notes on the account.
   * @param vault Reads the notes.
   * @returns A new NoteSync.
   */
  constructor(
    private readonly api: ApiClient,
    private readonly vault: VaultFiles,
  ) {}

  /**
   * Runs one pass: sends every ticked note that is new or changed since it was last sent, and removes from the account
   * every note sent before that has since been deleted, moved out of the ticked areas or hidden. The first time, it
   * asks whether Staging Mind keeps notes at all, without sending one.
   * @param rules Whether syncing is on, the ticked areas, the hidden tag and the mirror folder.
   * @param synced Each note sent before, by path, with the fingerprint of the text sent.
   * @returns What was sent and removed, and the notes now synced; or that syncing is off or not taken.
   * @throws ApiProblem when not signed in or Staging Mind can't be reached.
   */
  async run(
    rules: SourceRules & { readonly sendsChangedNotes: boolean },
    synced: SyncedNotes,
  ): Promise<NoteSyncOutcome> {
    if (!rules.sendsChangedNotes) {
      return { kind: "off" };
    }
    this.isTaken ??= await this.api.takesSourceNotes();
    if (!this.isTaken) {
      return { kind: "notTaken" };
    }
    const pass = new NoteSyncPass(this.api, this.vault, synced);
    const ticked = this.vault.listMarkdownPaths().filter((path) => mayReadAsSource(path, rules));
    await pass.sendChanged(ticked, rules.hiddenTag);
    await pass.removeGone(new Set(ticked));
    return { kind: "synced", ...pass.counts(), syncedNotes: pass.syncedNotes() };
  }
}

class NoteSyncPass {
  private readonly synced: Map<string, string>;
  private sentCount = 0;
  private removedCount = 0;
  private notKeptCount = 0;
  private isStopped = false;

  /**
   * Holds one pass of the note sync and what it has done so far. A note Staging Mind refuses as invalid, such as one
   * too deep in folders, isn't sent again until it changes. When the account is full or busy, the pass stops and the
   * rest waits for the next one.
   * @param api Keeps and removes the notes on the account.
   * @param vault Reads the notes.
   * @param synced The notes sent before.
   * @returns A new NoteSyncPass.
   */
  constructor(
    private readonly api: ApiClient,
    private readonly vault: VaultFiles,
    synced: SyncedNotes,
  ) {
    this.synced = new Map(Object.entries(synced));
  }

  /**
   * Sends each ticked note whose text changed since it was last sent, and removes a sent note that is now hidden.
   * @param paths The ticked notes' paths.
   * @param hiddenTag The person's hidden tag.
   * @returns When every note is done or the pass stopped.
   */
  async sendChanged(paths: readonly string[], hiddenTag: string): Promise<void> {
    for (const path of paths) {
      if (this.isStopped) {
        return;
      }
      const text = await this.vault.readText(path);
      const sendable = text === null ? null : sendableText(text, hiddenTag);
      if (sendable === null) {
        await this.removeOne(path);
      } else if (this.synced.get(path) !== fingerprintOf(sendable)) {
        await this.sendOne(path, sendable);
      }
    }
  }

  /**
   * Removes from the account every note sent before that is no longer among the ticked notes.
   * @param ticked The ticked notes' paths.
   * @returns When they are removed or the pass stopped.
   */
  async removeGone(ticked: ReadonlySet<string>): Promise<void> {
    for (const path of [...this.synced.keys()].filter((sent) => !ticked.has(sent))) {
      if (this.isStopped) {
        return;
      }
      await this.removeOne(path);
    }
  }

  /**
   * Gives how many notes were sent, removed and not kept, and whether the pass stopped early.
   * @returns The counts.
   */
  counts(): NoteSyncCounts {
    return {
      sentCount: this.sentCount,
      removedCount: this.removedCount,
      notKeptCount: this.notKeptCount,
      isStopped: this.isStopped,
    };
  }

  /**
   * Gives the notes now synced, by path, with the fingerprint of the text sent.
   * @returns The synced notes.
   */
  syncedNotes(): SyncedNotes {
    return Object.fromEntries(this.synced);
  }

  /**
   * Sends one note and remembers its text, unless the pass stopped on it.
   * @param path The note's path.
   * @param text The text to send.
   * @returns When it is sent or refused.
   * @throws ApiProblem when not signed in or Staging Mind can't be reached.
   */
  private async sendOne(path: string, text: string): Promise<void> {
    const isSent = await this.attempt(() => this.api.sendSourceNote({ vaultName: this.vault.vaultName, path, text }));
    if (this.isStopped) {
      return;
    }
    this.sentCount += isSent ? 1 : 0;
    this.notKeptCount += isSent ? 0 : 1;
    this.synced.set(path, fingerprintOf(text));
  }

  /**
   * Removes one note from the account, when it was sent before, and forgets it, unless the pass stopped on it.
   * @param path The note's path.
   * @returns When it is removed or the pass stopped.
   * @throws ApiProblem when not signed in or Staging Mind can't be reached.
   */
  private async removeOne(path: string): Promise<void> {
    if (!this.synced.has(path)) {
      return;
    }
    const isRemoved = await this.attempt(() => this.api.removeSourceNote({ vaultName: this.vault.vaultName, path }));
    if (this.isStopped) {
      return;
    }
    this.removedCount += isRemoved ? 1 : 0;
    this.synced.delete(path);
  }

  /**
   * Runs one request. A refusal as invalid is answered false and the pass carries on; a full or busy account is
   * answered false and stops the pass. Being signed out, or not reaching Staging Mind, is thrown.
   * @param request The request.
   * @returns True when it worked.
   * @throws ApiProblem when not signed in or Staging Mind can't be reached.
   */
  private async attempt(request: () => Promise<void>): Promise<boolean> {
    try {
      await request();
      return true;
    } catch (error) {
      if (!(error instanceof ApiProblem) || error.status === null || error.status === UNAUTHORIZED) {
        throw error;
      }
      this.isStopped = error.status !== BAD_REQUEST;
      return false;
    }
  }
}

/**
 * Gives a short fingerprint of a note's text that changes whenever the text does, to tell which notes changed since
 * they were sent. It is not secret and never leaves the device.
 * @param text The text.
 * @returns The fingerprint in hex.
 */
export function fingerprintOf(text: string): string {
  let first = 0xdeadbeef;
  let second = 0x41c6ce57;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    first = Math.imul(first ^ code, 2654435761);
    second = Math.imul(second ^ code, 1597334677);
  }
  first = Math.imul(first ^ (first >>> 16), 2246822507) ^ Math.imul(second ^ (second >>> 13), 3266489909);
  second = Math.imul(second ^ (second >>> 16), 2246822507) ^ Math.imul(first ^ (first >>> 13), 3266489909);
  return (4294967296 * (2097151 & second) + (first >>> 0)).toString(16);
}
