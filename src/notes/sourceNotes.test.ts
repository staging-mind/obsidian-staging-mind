import { describe, expect, it } from "vitest";
import { areasToTick, mayReadAsSource, sendableText } from "./sourceNotes";

const RULES = {
  sources: { folders: ["Work"], includesTopLevelNotes: false },
  hiddenTag: "private",
  mirrorFolder: "Staging Mind",
};

describe("mayReadAsSource", () => {
  it("allows Markdown notes in ticked areas only", () => {
    expect(mayReadAsSource("Work/Plan.md", RULES)).toBe(true);
    expect(mayReadAsSource("work/deep/Plan.md", RULES)).toBe(true);
    expect(mayReadAsSource("Journal/Day.md", RULES)).toBe(false);
    expect(mayReadAsSource("Top.md", RULES)).toBe(false);
    expect(mayReadAsSource("Work/diagram.png", RULES)).toBe(false);
  });

  it("never reads the mirror folder or secret-looking files, even when ticked", () => {
    const rules = { ...RULES, sources: { folders: ["Staging Mind", "Work"], includesTopLevelNotes: true } };
    expect(mayReadAsSource("Staging Mind/Meetings/A.md", rules)).toBe(false);
    expect(mayReadAsSource("Work/credentials.md", rules)).toBe(false);
  });
});

describe("sendableText", () => {
  it("refuses notes tagged personal or with the hidden tag", () => {
    expect(sendableText("---\ntags: [personal]\n---\nText", "private")).toBeNull();
    expect(sendableText("Notes #private/diary", "private")).toBeNull();
    expect(sendableText("Notes #personal/health", "")).toBeNull();
  });

  it("sends other notes, with keys redacted", () => {
    expect(sendableText("Design review #work", "private")).toBe("Design review #work");
    expect(sendableText("key sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789", "private")).not.toContain("sk-ant");
  });
});

describe("areasToTick", () => {
  it("offers the vault's folders without the mirror folder", () => {
    const areas = areasToTick(["Work/A.md", "Staging Mind/B.md", "Top.md"], "Staging Mind");
    expect(areas.areas.map((area) => area.folder)).toEqual(["Work"]);
    expect(areas.topLevelNoteCount).toBe(1);
  });
});
