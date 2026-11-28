import { describe, expect, it } from "vitest";
import { FakeApiClient } from "../api/testing/FakeApiClient";
import { FakeVault } from "../vault/testing/FakeVault";
import { fingerprintOf, NoteSync } from "./NoteSync";

const RULES = {
  sendsChangedNotes: true,
  sources: { folders: ["Work"], includesTopLevelNotes: false },
  hiddenTag: "private",
  mirrorFolder: "Staging Mind",
};

describe("NoteSync", () => {
  it("sends every ticked note the first time and keeps personal, hidden and unticked notes on the device", async () => {
    const api = new FakeApiClient();
    const vault = new FakeVault()
      .withNote("Work/Plan.md", "The plan")
      .withNote("Work/Diary.md", "Today #personal")
      .withNote("Work/Secret.md", "---\ntags: private\n---\nShh")
      .withNote("Journal/Day.md", "Not ticked");
    const outcome = await new NoteSync(api, vault).run(RULES, {});
    expect(outcome).toMatchObject({ kind: "synced", sentCount: 1, removedCount: 0, isStopped: false });
    expect(api.sentNotes).toEqual([{ vaultName: "Test vault", path: "Work/Plan.md", text: "The plan" }]);
    expect(vault.reads).not.toContain("Journal/Day.md");
  });

  it("sends only changed notes, and removes notes deleted, unticked or hidden since", async () => {
    const api = new FakeApiClient();
    const vault = new FakeVault()
      .withNote("Work/Same.md", "Same")
      .withNote("Work/Changed.md", "New text")
      .withNote("Work/Now hidden.md", "#personal now");
    const synced = {
      "Work/Same.md": fingerprintOf("Same"),
      "Work/Changed.md": fingerprintOf("Old text"),
      "Work/Now hidden.md": fingerprintOf("Was fine"),
      "Work/Deleted.md": fingerprintOf("Gone"),
    };
    const outcome = await new NoteSync(api, vault).run(RULES, synced);
    expect(api.sentNotes.map((note) => note.path)).toEqual(["Work/Changed.md"]);
    expect(api.removedNotes.map((note) => note.path).sort()).toEqual(["Work/Deleted.md", "Work/Now hidden.md"]);
    expect(outcome.kind === "synced" ? Object.keys(outcome.syncedNotes).sort() : []).toEqual([
      "Work/Changed.md",
      "Work/Same.md",
    ]);
  });

  it("skips a note Staging Mind refuses, and stops when the account is full", async () => {
    const api = new FakeApiClient();
    api.refusals.set("Work/A.md", 400);
    api.refusals.set("Work/B.md", 413);
    const vault = new FakeVault().withNote("Work/A.md", "A").withNote("Work/B.md", "B").withNote("Work/C.md", "C");
    const outcome = await new NoteSync(api, vault).run(RULES, {});
    expect(outcome).toMatchObject({ kind: "synced", sentCount: 0, notKeptCount: 1, isStopped: true });
    expect(outcome.kind === "synced" ? Object.keys(outcome.syncedNotes) : []).toEqual(["Work/A.md"]);
  });

  it("does nothing while syncing is off or Staging Mind doesn't keep notes", async () => {
    const api = new FakeApiClient();
    const vault = new FakeVault().withNote("Work/Plan.md", "The plan");
    expect(await new NoteSync(api, vault).run({ ...RULES, sendsChangedNotes: false }, {})).toEqual({ kind: "off" });
    api.takesNotes = false;
    expect(await new NoteSync(api, vault).run(RULES, {})).toEqual({ kind: "notTaken" });
    expect(vault.reads).toEqual([]);
  });
});
