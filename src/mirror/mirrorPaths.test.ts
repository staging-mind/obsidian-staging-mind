import { describe, expect, it } from "vitest";
import { foldersOf, isInsideFolder, mirrorPathFor, tidyMirrorFolder } from "./mirrorPaths";

describe("tidyMirrorFolder", () => {
  it("tidies slashes and falls back to Staging Mind for unusable folders", () => {
    expect(tidyMirrorFolder("/Staging Mind/")).toBe("Staging Mind");
    expect(tidyMirrorFolder("Work\\Staging Mind")).toBe("Work/Staging Mind");
    expect(tidyMirrorFolder("")).toBe("Staging Mind");
    expect(tidyMirrorFolder("  /  ")).toBe("Staging Mind");
    expect(tidyMirrorFolder("../outside")).toBe("Staging Mind");
    expect(tidyMirrorFolder(".obsidian/plugins")).toBe("Staging Mind");
  });
});

describe("mirrorPathFor", () => {
  it("puts Markdown files at the same path inside the mirror folder", () => {
    expect(mirrorPathFor("Staging Mind", "Meetings/Standup.md")).toBe("Staging Mind/Meetings/Standup.md");
  });

  it("skips JSON, transcripts and paths that leave the folder", () => {
    expect(mirrorPathFor("Staging Mind", "Cues/Billing/settings.json")).toBeNull();
    expect(mirrorPathFor("Staging Mind", "Meetings/Transcripts/Standup.md")).toBeNull();
    expect(mirrorPathFor("Staging Mind", "../Secrets.md")).toBeNull();
    expect(mirrorPathFor("Staging Mind", "")).toBeNull();
  });

  it("copies a project's talking points into the same folder", () => {
    expect(mirrorPathFor("Staging Mind", "Cues/billing/Talking Points.md")).toBe(
      "Staging Mind/Cues/billing/Talking Points.md",
    );
  });
});

describe("isInsideFolder and foldersOf", () => {
  it("compares folders without regard to capitals and lists parent folders", () => {
    expect(isInsideFolder("staging mind/A.md", "Staging Mind")).toBe(true);
    expect(isInsideFolder("Staging Minded/A.md", "Staging Mind")).toBe(false);
    expect(foldersOf("A/B/c.md")).toEqual(["A", "A/B"]);
    expect(foldersOf("c.md")).toEqual([]);
  });
});
