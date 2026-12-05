import { debounce, Notice, Plugin, TAbstractFile, TFile } from "obsidian";
import type { DeviceCode } from "./api/DeviceSignIn";
import { DeviceSignIn } from "./api/DeviceSignIn";
import { StagingMindApiClient } from "./api/StagingMindApiClient";
import { ObsidianTransport } from "./obsidian/ObsidianTransport";
import { ObsidianVault } from "./obsidian/ObsidianVault";
import { StagingMindSettingTab } from "./obsidian/StagingMindSettingTab";
import { DEFAULT_SETTINGS, type PluginSettings, readSettings, withFreshSyncMemory } from "./settings/pluginSettings";
import { type SyncOutcome, SyncRunner } from "./sync/SyncRunner";
import { type ArrivalNotice, describeArrivals } from "./sync/arrivalWording";
import { describeSync } from "./sync/syncWording";

const MILLISECONDS_PER_MINUTE = 60_000;
const CHANGED_NOTE_WAIT_MILLISECONDS = 60_000;
const NEW_NOTES_CHECK_MILLISECONDS = 60_000;
const ARRIVAL_NOTICE_MILLISECONDS = 15_000;

export default class StagingMindPlugin extends Plugin {
  private settings: PluginSettings = DEFAULT_SETTINGS;
  private readonly transport = new ObsidianTransport();
  private syncRunner: SyncRunner | null = null;
  private syncTimer: number | null = null;
  private newNotesTimer: number | null = null;
  private signInInProgress: DeviceSignIn | null = null;
  private readonly syncSoon = debounce(() => void this.runSync(false), CHANGED_NOTE_WAIT_MILLISECONDS, true);

  /**
   * Starts the plugin: loads its settings, adds the settings tab and the "Sync now" command, and once the vault has
   * loaded, syncs, then syncs on the timer and after ticked notes change.
   * @returns Nothing.
   */
  override async onload(): Promise<void> {
    this.settings = readSettings(await this.loadData());
    const vault = new ObsidianVault(this.app);
    this.syncRunner = new SyncRunner(vault, this, (token) => this.apiFor(token));
    this.addSettingTab(new StagingMindSettingTab(this.app, this, vault));
    this.addCommand({ id: "sync-now", name: "Sync now", callback: () => void this.runSync(true) });
    this.app.workspace.onLayoutReady(() => {
      this.watchNotes();
      this.restartSyncTimer();
      void this.runSync(false);
    });
  }

  /**
   * Stops waiting for a sign-in when the plugin is turned off.
   * @returns Nothing.
   */
  override onunload(): void {
    this.signInInProgress?.cancel();
  }

  /**
   * Gives the current settings.
   * @returns The settings.
   */
  current(): PluginSettings {
    return this.settings;
  }

  /**
   * Saves new settings into the plugin's data.json in the vault.
   * @param settings The settings.
   * @returns Nothing.
   */
  async save(settings: PluginSettings): Promise<void> {
    this.settings = settings;
    await this.saveData(settings);
  }

  /**
   * Saves new settings and starts the sync timer again with the chosen minutes.
   * @param settings The settings.
   * @returns Nothing.
   */
  async saveAndRestartTimer(settings: PluginSettings): Promise<void> {
    await this.save(settings);
    this.restartSyncTimer();
  }

  /**
   * Runs a sync and says what it did. Automatic syncs only speak up when something changed or went wrong.
   * @param isAsked Whether the person asked for it.
   * @returns What happened.
   */
  async runSync(isAsked: boolean): Promise<SyncOutcome | null> {
    if (this.syncRunner === null) {
      return null;
    }
    const outcome = await this.syncRunner.syncNow();
    const arrival = outcome.kind === "done" ? describeArrivals(outcome.mirror.copies) : null;
    if (!isAsked && arrival !== null) {
      this.showArrival(arrival);
    } else if (isAsked || shouldSpeakUp(outcome)) {
      new Notice(describeSync(outcome), 8000);
    }
    return outcome;
  }

  /**
   * Checks whether Staging Mind has new notes for the vault and copies them, so a meeting's write-up arrives within a
   * minute of being saved. It speaks up only when a new write-up arrives or the sign-in stopped working.
   * @returns Nothing.
   */
  private async checkForNewNotes(): Promise<void> {
    if (this.syncRunner === null) {
      return;
    }
    const outcome = await this.syncRunner.checkForNewFiles();
    if (outcome.kind === "signedOut") {
      new Notice(describeSync(outcome), 8000);
    }
    const arrival = outcome.kind === "done" ? describeArrivals(outcome.mirror.copies) : null;
    if (arrival !== null) {
      this.showArrival(arrival);
    }
  }

  /**
   * Shows that a new write-up is in the vault; clicking the notice opens it.
   * @param arrival What to say and which note to open.
   * @returns Nothing.
   */
  private showArrival(arrival: ArrivalNotice): void {
    const notice = new Notice(arrival.message, ARRIVAL_NOTICE_MILLISECONDS);
    notice.messageEl.addEventListener("click", () => {
      void this.app.workspace.openLinkText(arrival.openPath, "", false);
    });
  }

  /**
   * Signs in with a one-time code: shows the code, waits for the person to approve it on Staging Mind, and keeps the
   * token in the plugin's data.
   * @param showCode Shows the code and the approval link to the person.
   * @returns The signed-in email.
   * @throws ApiProblem when the code can't be got, is denied, runs out, or the sign-in is cancelled.
   */
  async signIn(showCode: (code: DeviceCode) => void): Promise<string> {
    this.signInInProgress?.cancel();
    const anonymousApi = new StagingMindApiClient(this.settings.apiUrl, null, this.transport);
    const signIn = new DeviceSignIn(anonymousApi, (milliseconds) => sleep(milliseconds));
    this.signInInProgress = signIn;
    try {
      const code = await signIn.requestCode();
      showCode(code);
      const approved = await signIn.waitForApproval(code);
      const email = (await this.apiFor(approved.token).signedInEmail()) ?? "";
      const lifetime = approved.expiresInSeconds;
      const expiresAt = lifetime === null ? null : new Date(Date.now() + lifetime * 1000).toISOString();
      await this.save(withFreshSyncMemory(this.settings, { signIn: { token: approved.token, email, expiresAt } }));
      void this.runSync(true);
      return email;
    } finally {
      this.signInInProgress = null;
    }
  }

  /**
   * Stops waiting for the sign-in code to be approved.
   * @returns Nothing.
   */
  cancelSignIn(): void {
    this.signInInProgress?.cancel();
  }

  /**
   * Signs out: ends the session on Staging Mind when it can be reached, and forgets the token either way. The mirrored
   * notes stay in the vault.
   * @returns Nothing.
   */
  async signOut(): Promise<void> {
    const signIn = this.settings.signIn;
    if (signIn !== null) {
      await this.apiFor(signIn.token)
        .signOut()
        .catch(() => undefined);
    }
    await this.save({ ...this.settings, signIn: null });
  }

  /**
   * Makes the API client for a token.
   * @param token The bearer token.
   * @returns The client.
   */
  private apiFor(token: string): StagingMindApiClient {
    return new StagingMindApiClient(this.settings.apiUrl, token, this.transport);
  }

  /**
   * Listens for notes being created, changed, renamed and deleted, and syncs soon after one the note sync keeps on the
   * account changes, or the actions board is ticked. Nothing is read here; the sync checks each note when it runs.
   * @returns Nothing.
   */
  private watchNotes(): void {
    const changedAt = (path: string) => {
      if (this.syncRunner?.isSyncedNote(path) === true || this.syncRunner?.isActionsBoard(path) === true) {
        this.syncSoon();
      }
    };
    const changed = (file: TAbstractFile) => {
      if (file instanceof TFile) {
        changedAt(file.path);
      }
    };
    this.registerEvent(this.app.vault.on("create", changed));
    this.registerEvent(this.app.vault.on("modify", changed));
    this.registerEvent(this.app.vault.on("delete", changed));
    this.registerEvent(
      this.app.vault.on("rename", (file, oldPath) => {
        changedAt(oldPath);
        changed(file);
      }),
    );
  }

  /**
   * Starts the sync timer again with the chosen minutes, or stops it when set to 0. Between syncs, a check for new
   * notes runs every minute, so write-ups arrive soon after a meeting; it stops too when syncing is set to 0.
   * @returns Nothing.
   */
  private restartSyncTimer(): void {
    [this.syncTimer, this.newNotesTimer].forEach((timer) => {
      if (timer !== null) {
        window.clearInterval(timer);
      }
    });
    this.syncTimer = null;
    this.newNotesTimer = null;
    if (this.settings.syncMinutes > 0) {
      this.syncTimer = window.setInterval(
        () => void this.runSync(false),
        this.settings.syncMinutes * MILLISECONDS_PER_MINUTE,
      );
      this.registerInterval(this.syncTimer);
    }
    if (this.settings.syncMinutes * MILLISECONDS_PER_MINUTE > NEW_NOTES_CHECK_MILLISECONDS) {
      this.newNotesTimer = window.setInterval(() => void this.checkForNewNotes(), NEW_NOTES_CHECK_MILLISECONDS);
      this.registerInterval(this.newNotesTimer);
    }
  }
}

/**
 * Says whether an automatic sync should tell the person what it did: when it changed something or failed.
 * @param outcome What happened.
 * @returns True when a notice is worth showing.
 */
function shouldSpeakUp(outcome: SyncOutcome): boolean {
  if (outcome.kind === "signedOut" || outcome.kind === "failed") {
    return true;
  }
  return outcome.kind === "done" && (outcome.mirror.downloaded > 0 || outcome.mirror.removed > 0);
}
