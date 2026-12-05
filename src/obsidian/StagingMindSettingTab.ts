import { type App, PluginSettingTab, Setting } from "obsidian";
import { type VaultSources, withFolderToggled } from "@stagingmind/domain/sources/vaultSources";
import type { DeviceCode } from "../api/DeviceSignIn";
import { areasToTick } from "../notes/sourceNotes";
import { tidyMirrorFolder } from "../mirror/mirrorPaths";
import {
  type PluginSettings,
  readTypedSyncMinutes,
  SENDING_NOTES_IS_AVAILABLE,
  withFreshSyncMemory,
} from "../settings/pluginSettings";
import type { VaultFiles } from "../vault/VaultFiles";
import type StagingMindPlugin from "../main";

type SignInStage =
  | { readonly kind: "idle"; readonly problem: string | null }
  | { readonly kind: "asking" }
  | { readonly kind: "waiting"; readonly code: DeviceCode };

const HOW_IT_WORKS =
  "Staging Mind only adds to your vault: its notes are copied into one folder, and it never changes your own notes. " +
  "Notes in the folders you tick are synced to your account, one way.";

export class StagingMindSettingTab extends PluginSettingTab {
  private signInStage: SignInStage = { kind: "idle", problem: null };

  /**
   * Creates the plugin's settings tab: the account, the areas to send, the hidden tag, the mirror folder and how
   * often to sync.
   * @param app The Obsidian app.
   * @param plugin The plugin, which keeps the settings and signs in.
   * @param vault Lists the vault's notes for the areas to tick.
   * @returns A new StagingMindSettingTab.
   */
  constructor(
    app: App,
    private readonly plugin: StagingMindPlugin,
    private readonly vault: VaultFiles,
  ) {
    super(app, plugin);
  }

  /**
   * Draws the tab.
   * @returns Nothing.
   */
  override display(): void {
    this.containerEl.empty();
    const settings = this.plugin.current();
    this.showAccount(settings);
    this.containerEl.createEl("p", { text: HOW_IT_WORKS, cls: "setting-item-description" });
    this.showMirror(settings);
    if (SENDING_NOTES_IS_AVAILABLE) {
      this.showSending(settings);
    }
    this.showAdvanced(settings);
  }

  /**
   * Draws the account section: who is signed in, or the one-time code sign-in.
   * @param settings The current settings.
   * @returns Nothing.
   */
  private showAccount(settings: PluginSettings): void {
    new Setting(this.containerEl).setName("Account").setHeading();
    if (settings.signIn !== null) {
      new Setting(this.containerEl)
        .setName(`Signed in as ${settings.signIn.email === "" ? "your Staging Mind account" : settings.signIn.email}`)
        .setDesc("The mirrored notes stay in your vault when you sign out.")
        .addButton((button) => button.setButtonText("Sign out").onClick(() => void this.signOut()));
      return;
    }
    const stage = this.signInStage;
    const description =
      stage.kind === "waiting"
        ? `Open the link and check the code there matches ${stage.code.userCode}, then approve it. No password is typed into Obsidian.`
        : "You need a Staging Mind account. You get a one-time code to approve in your browser.";
    const setting = new Setting(this.containerEl).setName("Sign in to Staging Mind").setDesc(description);
    if (stage.kind === "waiting") {
      setting.addButton((button) =>
        button
          .setButtonText("Open the approval page")
          .setCta()
          .onClick(() => window.open(stage.code.approvalAddress)),
      );
      setting.addButton((button) => button.setButtonText("Cancel").onClick(() => this.plugin.cancelSignIn()));
      this.containerEl.createEl("p", { text: stage.code.approvalAddress, cls: "setting-item-description" });
    } else {
      setting.addButton((button) =>
        button
          .setButtonText(stage.kind === "asking" ? "Getting a code…" : "Sign in")
          .setCta()
          .setDisabled(stage.kind === "asking")
          .onClick(() => void this.signIn()),
      );
    }
    if (stage.kind === "idle" && stage.problem !== null) {
      this.containerEl.createEl("p", { text: stage.problem, cls: "mod-warning" });
    }
  }

  /**
   * Draws the mirror section: where Staging Mind's notes are copied and how often.
   * @param settings The current settings.
   * @returns Nothing.
   */
  private showMirror(settings: PluginSettings): void {
    new Setting(this.containerEl).setName("From Staging Mind to your vault").setHeading();
    new Setting(this.containerEl)
      .setName("Staging Mind folder")
      .setDesc(
        "Meeting write-ups, your actions board, cue lists and talking points are copied " +
          "here. Edits you make to these copies are replaced when Staging Mind updates them. Notes of your own in " +
          "this folder are never touched.",
      )
      .addText((text) =>
        text.setValue(settings.mirrorFolder).onChange(async (value) => {
          await this.plugin.save({ ...this.plugin.current(), mirrorFolder: value, mirroredFiles: {} });
        }),
      );
    new Setting(this.containerEl)
      .setName("Sync every (minutes)")
      .setDesc(
        'Also syncs when Obsidian starts and when you run "Sync now". 0 syncs only then. In between, new write-ups ' +
          "reach the vault within a minute.",
      )
      .addText((text) =>
        text.setValue(String(settings.syncMinutes)).onChange(async (value) => {
          const minutes = readTypedSyncMinutes(value);
          if (minutes !== null) {
            await this.plugin.saveAndRestartTimer({ ...this.plugin.current(), syncMinutes: minutes });
          }
        }),
      )
      .addButton((button) => button.setButtonText("Sync now").onClick(() => void this.plugin.runSync(true)));
  }

  /**
   * Draws the sending section: the hidden tag, the switch and the areas to tick.
   * @param settings The current settings.
   * @returns Nothing.
   */
  private showSending(settings: PluginSettings): void {
    new Setting(this.containerEl).setName("From your vault to Staging Mind").setHeading();
    new Setting(this.containerEl)
      .setName("Sync ticked notes")
      .setDesc(
        "Off by default. When on, the notes in the folders you tick below are kept with your Staging Mind account, " +
          "encrypted, so meetings on your phone or without this vault can use them. Changes, deletions and " +
          "unticked folders are synced too. Delete them any time from Settings on app.stagingmind.dev.",
      )
      .addToggle((toggle) =>
        toggle.setValue(settings.sendsChangedNotes).onChange(async (value) => {
          await this.plugin.save({ ...this.plugin.current(), sendsChangedNotes: value });
          this.display();
        }),
      );
    new Setting(this.containerEl)
      .setName("Hidden tag")
      .setDesc("Notes tagged personal, or with this tag, are never read, shown or sent anywhere.")
      .addText((text) =>
        text.setValue(settings.hiddenTag).onChange(async (value) => {
          await this.plugin.save({ ...this.plugin.current(), hiddenTag: value.trim() });
        }),
      );
    this.showAreas(settings);
  }

  /**
   * Draws a tick box for each area of the vault, and one for notes at the top of the vault.
   * @param settings The current settings.
   * @returns Nothing.
   */
  private showAreas(settings: PluginSettings): void {
    const choices = areasToTick(this.vault.listMarkdownPaths(), tidyMirrorFolder(settings.mirrorFolder));
    const isOn = settings.sendsChangedNotes;
    const hasChoices = choices.topLevelNoteCount > 0 || choices.areas.length > 0;
    new Setting(this.containerEl)
      .setName("Folders to sync")
      .setDesc(
        hasChoices
          ? `A ticked folder includes its subfolders.${isOn ? "" : " Turn on Sync ticked notes to choose."}`
          : "No folders to choose yet. Folders with notes appear here.",
      );
    if (choices.topLevelNoteCount > 0) {
      this.addAreaToggle(
        `Notes at the top of the vault (${choices.topLevelNoteCount})`,
        { isTicked: settings.sources.includesTopLevelNotes, isOn },
        (sources) => ({ ...sources, includesTopLevelNotes: !sources.includesTopLevelNotes }),
      );
    }
    choices.areas.forEach((area) => {
      const isTicked = settings.sources.folders.includes(area.folder);
      const label = `${area.parentFolder === null ? "" : "   "}${area.folder} (${area.noteCount})`;
      this.addAreaToggle(label, { isTicked, isOn }, (sources) => withFolderToggled(sources, area.folder));
    });
  }

  /**
   * Adds one folder's tick box, greyed out while syncing is off.
   * @param label The folder's name and note count.
   * @param state Whether it is ticked now, and whether syncing is on.
   * @param state.isTicked Whether it is ticked now.
   * @param state.isOn Whether syncing is on.
   * @param toggled Works out the folders once it is ticked or unticked.
   * @returns Nothing.
   */
  private addAreaToggle(
    label: string,
    state: { readonly isTicked: boolean; readonly isOn: boolean },
    toggled: (sources: VaultSources) => VaultSources,
  ): void {
    const { isTicked, isOn } = state;
    new Setting(this.containerEl).setName(label).addToggle((toggle) =>
      toggle
        .setValue(isTicked)
        .setDisabled(!isOn)
        .onChange(async () => {
          const current = this.plugin.current();
          await this.plugin.save({ ...current, sources: toggled(current.sources) });
          this.display();
        }),
    );
  }

  /**
   * Draws the advanced section: which Staging Mind to talk to.
   * @param settings The current settings.
   * @returns Nothing.
   */
  private showAdvanced(settings: PluginSettings): void {
    new Setting(this.containerEl).setName("Advanced").setHeading();
    new Setting(this.containerEl)
      .setName("Staging Mind address")
      .setDesc("Leave as it is unless you run Staging Mind yourself. Changing it signs you out.")
      .addText((text) =>
        text.setValue(settings.apiUrl).onChange(async (value) => {
          if (/^https?:\/\/[^\s/]+/i.test(value.trim())) {
            await this.plugin.save(withFreshSyncMemory(this.plugin.current(), { signIn: null, apiUrl: value.trim() }));
          }
        }),
      );
    this.containerEl.createEl("p", {
      text: `Staging Mind for Obsidian ${this.plugin.manifest.version}`,
      cls: "setting-item-description",
    });
  }

  /**
   * Runs the one-time code sign-in, redrawing the tab at each step.
   * @returns Nothing.
   */
  private async signIn(): Promise<void> {
    this.signInStage = { kind: "asking" };
    this.display();
    try {
      await this.plugin.signIn((code) => {
        this.signInStage = { kind: "waiting", code };
        this.display();
        window.open(code.approvalAddress);
      });
      this.signInStage = { kind: "idle", problem: null };
    } catch (error) {
      this.signInStage = { kind: "idle", problem: error instanceof Error ? error.message : "Signing in failed." };
    }
    this.display();
  }

  /**
   * Signs out and redraws the tab.
   * @returns Nothing.
   */
  private async signOut(): Promise<void> {
    await this.plugin.signOut();
    this.display();
  }
}
