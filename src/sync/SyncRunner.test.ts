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

  it("forgets the sign-in when Staging Mind no longer accepts it", async () => {
    const api = new FakeApiClient();
    api.isSignedOut = true;
    const keeper = keeperOf(SIGNED_IN);
    const outcome = await new SyncRunner(new FakeVault(), keeper, () => api).syncNow();
    expect(outcome.kind).toBe("signedOut");
    expect(keeper.saved.signIn).toBeNull();
  });
});
