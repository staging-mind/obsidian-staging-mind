import { describe, expect, it } from "vitest";
import { planMirror } from "./mirrorPlan";

const FOLDER = "Staging Mind";

/**
 * Lists an account file.
 * @param path The account path.
 * @param updatedAt When it last changed.
 * @returns The listing.
 */
function accountFile(path: string, updatedAt = "2026-11-14T10:00:00.000Z") {
  return { path, characters: 10, updatedAt };
}

describe("planMirror", () => {
  it("downloads files that aren't in the vault yet, and skips JSON", () => {
    const plan = planMirror([accountFile("Meetings/A.md"), accountFile("Cues/settings.json")], FOLDER, [], {});
    expect(plan.downloads).toEqual([
      { accountPath: "Meetings/A.md", vaultPath: "Staging Mind/Meetings/A.md", updatedAt: "2026-11-14T10:00:00.000Z" },
    ]);
    expect(plan.notCopiedCount).toBe(1);
  });

  it("leaves current copies alone and downloads changed ones again", () => {
    const folderFiles = [
      { vaultPath: "Staging Mind/A.md", stagingMindId: "A.md" },
      { vaultPath: "Staging Mind/B.md", stagingMindId: "B.md" },
    ];
    const mirrored = {
      "A.md": { updatedAt: "2026-11-14T10:00:00.000Z", vaultPath: "Staging Mind/A.md" },
      "B.md": { updatedAt: "2026-11-13T10:00:00.000Z", vaultPath: "Staging Mind/B.md" },
    };
    const plan = planMirror([accountFile("A.md"), accountFile("B.md")], FOLDER, folderFiles, mirrored);
    expect(plan.unchangedCount).toBe(1);
    expect(plan.downloads.map((download) => download.accountPath)).toEqual(["B.md"]);
  });

  it("never overwrites a note without the same stagingmind_id", () => {
    const folderFiles = [
      { vaultPath: "Staging Mind/A.md", stagingMindId: null },
      { vaultPath: "Staging Mind/B.md", stagingMindId: "Other.md" },
    ];
    const plan = planMirror(
      [accountFile("A.md"), accountFile("B.md"), accountFile("Other.md")],
      FOLDER,
      folderFiles,
      {},
    );
    expect(plan.notOurs).toEqual(["Staging Mind/A.md", "Staging Mind/B.md"]);
    expect(plan.downloads.map((download) => download.accountPath)).toEqual(["Other.md"]);
  });

  it("removes only copies whose account file is gone, never the person's own notes", () => {
    const folderFiles = [
      { vaultPath: "Staging Mind/Gone.md", stagingMindId: "Gone.md" },
      { vaultPath: "Staging Mind/Mine.md", stagingMindId: null },
    ];
    const plan = planMirror([], FOLDER, folderFiles, {});
    expect(plan.removals).toEqual(["Staging Mind/Gone.md"]);
  });
});
