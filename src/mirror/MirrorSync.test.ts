import { describe, expect, it } from "vitest";
import { FakeApiClient } from "../api/testing/FakeApiClient";
import { FakeVault } from "../vault/testing/FakeVault";
import { MirrorSync } from "./MirrorSync";

describe("MirrorSync", () => {
  it("copies the account's notes into the mirror folder with their stagingmind_id", async () => {
    const api = new FakeApiClient().withFile("Meetings/Standup.md", "# Standup").withFile("Cues/settings.json", "{}");
    const vault = new FakeVault();
    const result = await new MirrorSync(api, vault).run("Staging Mind/", {});
    expect(result.downloaded).toBe(1);
    expect(vault.files.get("Staging Mind/Meetings/Standup.md")).toBe(
      '---\nstagingmind_id: "Meetings/Standup.md"\nstagingmind_copy: "Copy from Staging Mind. Edits here are replaced."' +
        "\n---\n# Standup",
    );
    expect(result.mirroredFiles).toEqual({
      "Meetings/Standup.md": { updatedAt: "2026-11-14T10:00:00.000Z", vaultPath: "Staging Mind/Meetings/Standup.md" },
    });
  });

  it("downloads nothing the second time, and again once the account's file changes", async () => {
    const api = new FakeApiClient().withFile("A.md", "One");
    const vault = new FakeVault();
    const mirror = new MirrorSync(api, vault);
    const first = await mirror.run("Staging Mind", {});
    const second = await mirror.run("Staging Mind", first.mirroredFiles);
    expect(second.downloaded).toBe(0);
    expect(second.unchanged).toBe(1);
    api.withFile("A.md", "Two", "2026-11-15T10:00:00.000Z");
    const third = await mirror.run("Staging Mind", second.mirroredFiles);
    expect(third.downloaded).toBe(1);
    expect(vault.files.get("Staging Mind/A.md")).toContain("Two");
  });

  it("marks a copy as an arrival only when earlier passes copied other notes", async () => {
    const api = new FakeApiClient().withFile("A.md", "One");
    const mirror = new MirrorSync(api, new FakeVault());
    const first = await mirror.run("Staging Mind", {});
    expect(first.copies).toEqual([{ accountPath: "A.md", vaultPath: "Staging Mind/A.md", isArrival: false }]);
    api.withFile("Meetings/B.md", "Two").withFile("A.md", "One changed", "2026-11-15T10:00:00.000Z");
    const second = await mirror.run("Staging Mind", first.mirroredFiles);
    expect(second.copies.map((copy) => [copy.accountPath, copy.isArrival])).toEqual([
      ["A.md", false],
      ["Meetings/B.md", true],
    ]);
  });

  it("never touches the person's own notes, inside or outside the mirror folder", async () => {
    const api = new FakeApiClient().withFile("A.md", "From Staging Mind");
    const vault = new FakeVault()
      .withNote("Staging Mind/A.md", "My own note with the same name")
      .withNote("Staging Mind/Mine.md", "Another of mine")
      .withNote("Work/Plan.md", "Work");
    const result = await new MirrorSync(api, vault).run("Staging Mind", {});
    expect(result.notOurs).toEqual(["Staging Mind/A.md"]);
    expect(vault.files.get("Staging Mind/A.md")).toBe("My own note with the same name");
    expect(vault.writes).toEqual([]);
    expect(vault.trashed).toEqual([]);
    expect(vault.reads).not.toContain("Work/Plan.md");
  });

  it("moves copies whose account file was deleted to the trash", async () => {
    const api = new FakeApiClient();
    const vault = new FakeVault().withNote("Staging Mind/Gone.md", '---\nstagingmind_id: "Gone.md"\n---\nOld');
    const result = await new MirrorSync(api, vault).run("Staging Mind", {
      "Gone.md": { updatedAt: "2026-11-01T00:00:00.000Z", vaultPath: "Staging Mind/Gone.md" },
    });
    expect(result.removed).toBe(1);
    expect(vault.trashed).toEqual(["Staging Mind/Gone.md"]);
    expect(result.mirroredFiles).toEqual({});
  });
});
