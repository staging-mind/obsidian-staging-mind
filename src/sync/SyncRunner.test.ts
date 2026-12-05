import { actionsBoardMarkdown, actionsByProject } from "@stagingmind/domain/meetingNotes/actionsBoard";
import { readMeetingNote } from "@stagingmind/domain/meetingNotes/meetingNoteReading";
import { describe, expect, it } from "vitest";
import { FakeApiClient } from "../api/testing/FakeApiClient";
import { DEFAULT_SETTINGS, type PluginSettings } from "../settings/pluginSettings";
import { FakeVault } from "../vault/testing/FakeVault";
import { type SettingsKeeper, SyncRunner } from "./SyncRunner";
import { describeSync } from "./syncWording";

/**
 * Keeps settings in memory.
 * @param initial The first settings.
 * @returns The keeper.
 */
function keeperOf(initial: PluginSettings): SettingsKeeper & { saved: PluginSettings } {
  const keeper = {
    saved: initial,
    current: () => keeper.saved,
    save: async (settings: PluginSettings) => {
      keeper.saved = settings;
    },
  };
  return keeper;
}

const SIGNED_IN: PluginSettings = {
  ...DEFAULT_SETTINGS,
  signIn: { token: "t", email: "person@example.com", expiresAt: null },
  sources: { folders: ["Work"], includesTopLevelNotes: false },
  sendsChangedNotes: true,
};

const STANDUP_PATH = "Meetings/2026-11-30 Standup.md";
const STANDUP = "## Actions\n- [ ] Fix the invoice\n- [ ] Call Sam\n";
const BOARD_IN_VAULT = "Staging Mind/Actions.md";

describe("SyncRunner", () => {
  it("does nothing until someone signs in", async () => {
    const runner = new SyncRunner(new FakeVault(), keeperOf(DEFAULT_SETTINGS), () => new FakeApiClient());
    expect(await runner.syncNow()).toEqual({ kind: "notSignedIn" });
  });

  it("mirrors, saves what was copied, then syncs the ticked notes and saves them", async () => {
    const api = new FakeApiClient().withFile("Meetings/A.md", "Note");
    const vault = new FakeVault().withNote("Work/Plan.md", "Plan");
    const keeper = keeperOf(SIGNED_IN);
    const runner = new SyncRunner(vault, keeper, () => api);
    const outcome = await runner.syncNow();
    expect(outcome.kind).toBe("done");
    expect(Object.keys(keeper.saved.mirroredFiles)).toEqual(["Meetings/A.md"]);
    expect(api.sentNotes.map((note) => note.path)).toEqual(["Work/Plan.md"]);
    expect(Object.keys(keeper.saved.syncedNotes)).toEqual(["Work/Plan.md"]);
    expect(runner.isSyncedNote("Work/Other.md")).toBe(true);
    expect(runner.isSyncedNote("Journal/Day.md")).toBe(false);
    expect(describeSync(outcome)).toBe(
      "Staging Mind: Copied 1 note from Staging Mind. Synced 1 ticked note to your account.",
    );
  });

  it("checks for new notes with one listing, and copies only when the list changed", async () => {
    const api = new FakeApiClient().withFile("Meetings/A.md", "Note");
    const vault = new FakeVault().withNote("Work/Plan.md", "Plan");
    const keeper = keeperOf(SIGNED_IN);
    const runner = new SyncRunner(vault, keeper, () => api);
    await runner.syncNow();
    const sentAfterFullSync = api.sentNotes.length;
    expect(await runner.checkForNewFiles()).toEqual({ kind: "nothingNew" });
    expect(api.readPaths).toEqual(["Meetings/A.md"]);
    api.withFile("Meetings/2026-11-30 Standup.md", "Write-up", "2026-11-30T10:00:00.000Z");
    api.withFile("Actions.md", "Board", "2026-11-30T10:00:00.000Z");
    vault.withNote("Work/Plan.md", "Plan changed");
    const outcome = await runner.checkForNewFiles();
    expect(outcome.kind).toBe("done");
    expect(outcome.kind === "done" ? outcome.mirror.copies : []).toEqual([
      {
        accountPath: "Meetings/2026-11-30 Standup.md",
        vaultPath: "Staging Mind/Meetings/2026-11-30 Standup.md",
        isArrival: true,
      },
      { accountPath: "Actions.md", vaultPath: "Staging Mind/Actions.md", isArrival: true },
    ]);
    expect(vault.files.get("Staging Mind/Actions.md")).toContain("Board");
    expect(api.sentNotes.length).toBe(sentAfterFullSync);
    expect(await runner.checkForNewFiles()).toEqual({ kind: "nothingNew" });
  });

  it("checks again from scratch after signing in as someone else", async () => {
    const api = new FakeApiClient().withFile("Meetings/A.md", "Note");
    const keeper = keeperOf(SIGNED_IN);
    const runner = new SyncRunner(new FakeVault(), keeper, () => api);
    await runner.syncNow();
    keeper.saved = { ...keeper.saved, signIn: { token: "other", email: "", expiresAt: null }, mirroredFiles: {} };
    expect((await runner.checkForNewFiles()).kind).toBe("done");
  });

  it("sends a tick made on the board in the vault, then copies the ticked write-up and board back", async () => {
    const api = new FakeApiClient()
      .withFile(STANDUP_PATH, STANDUP)
      .withFile("Actions.md", actionsBoardMarkdown(actionsByProject([readMeetingNote(STANDUP_PATH, STANDUP)])));
    const vault = new FakeVault();
    const keeper = keeperOf(SIGNED_IN);
    const runner = new SyncRunner(vault, keeper, () => api);
    await runner.syncNow();
    expect(keeper.saved.copiedBoard).toBe(vault.files.get(BOARD_IN_VAULT));
    expect(runner.isActionsBoard("staging mind/actions.md")).toBe(true);
    vault.withNote(BOARD_IN_VAULT, (keeper.saved.copiedBoard ?? "").replace("- [ ] Call Sam", "- [x] Call Sam"));
    await runner.syncNow();
    expect(api.files.get(STANDUP_PATH)?.text).toContain("- [x] Call Sam");
    expect(vault.files.get(`Staging Mind/${STANDUP_PATH}`)).toContain("- [x] Call Sam");
    const board = vault.files.get(BOARD_IN_VAULT) ?? "";
    expect(board.indexOf("- [x] Call Sam")).toBeGreaterThan(board.indexOf("## Done"));
    expect(keeper.saved.copiedBoard).toBe(board);
    expect(await runner.checkForNewFiles()).toEqual({ kind: "nothingNew" });
  });

  it("doesn't copy a changed board over ticks that couldn't be sent", async () => {
    const api = new FakeApiClient()
      .withFile(STANDUP_PATH, STANDUP)
      .withFile("Actions.md", actionsBoardMarkdown(actionsByProject([readMeetingNote(STANDUP_PATH, STANDUP)])));
    const vault = new FakeVault();
    const keeper = keeperOf(SIGNED_IN);
    const runner = new SyncRunner(vault, keeper, () => api);
    await runner.syncNow();
    const ticked = (keeper.saved.copiedBoard ?? "").replace("- [ ] Call Sam", "- [x] Call Sam");
    vault.withNote(BOARD_IN_VAULT, ticked);
    api.withFile("Actions.md", "Board from another meeting", "2026-12-01T09:00:00.000Z");
    api.refusals.set(STANDUP_PATH, 503);
    await runner.syncNow();
    expect(vault.files.get(BOARD_IN_VAULT)).toBe(ticked);
    expect((await runner.checkForNewFiles()).kind).toBe("done");
    api.refusals.delete(STANDUP_PATH);
    await runner.syncNow();
    expect(api.files.get(STANDUP_PATH)?.text).toContain("- [x] Call Sam");
  });

  it("forgets the sign-in when Staging Mind no longer accepts it", async () => {
    const api = new FakeApiClient();
    api.isSignedOut = true;
    const keeper = keeperOf(SIGNED_IN);
    const outcome = await new SyncRunner(new FakeVault(), keeper, () => api).syncNow();
    expect(outcome.kind).toBe("signedOut");
    expect(keeper.saved.signIn).toBeNull();
  });
});
