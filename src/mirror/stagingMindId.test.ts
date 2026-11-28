import { describe, expect, it } from "vitest";
import { readStagingMindId, withStagingMindId } from "./stagingMindId";

const COPY_LINE = 'stagingmind_copy: "Copy from Staging Mind. Edits here are replaced."';

describe("withStagingMindId", () => {
  it("adds front matter to a note that has none, saying it is a copy", () => {
    const text = withStagingMindId("# Standup\n\n- Shipped it", "Meetings/2026-11-14 Standup.md");
    expect(text).toBe(
      `---\nstagingmind_id: "Meetings/2026-11-14 Standup.md"\n${COPY_LINE}\n---\n# Standup\n\n- Shipped it`,
    );
    expect(readStagingMindId(text)).toBe("Meetings/2026-11-14 Standup.md");
  });

  it("puts the id and copy line first in existing front matter and replaces old ones", () => {
    const original = `---\ntags: [meeting]\nstagingmind_id: "Old.md"\n${COPY_LINE}\ndate: 2026-11-14\n---\nBody`;
    const text = withStagingMindId(original, "Meetings/New.md");
    expect(text).toBe(
      `---\nstagingmind_id: "Meetings/New.md"\n${COPY_LINE}\ntags: [meeting]\ndate: 2026-11-14\n---\nBody`,
    );
  });
});

describe("readStagingMindId", () => {
  it("reads null for the person's own notes", () => {
    expect(readStagingMindId("# My note")).toBeNull();
    expect(readStagingMindId("---\ntags: work\n---\nText")).toBeNull();
    expect(readStagingMindId('---\nstagingmind_id: ""\n---\nText')).toBeNull();
  });
});
