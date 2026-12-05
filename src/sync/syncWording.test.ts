import { describe, expect, it } from "vitest";
import type { MirrorResult } from "../mirror/MirrorSync";
import { describeSync } from "./syncWording";

const NOTHING_MIRRORED: MirrorResult = {
  copies: [],
  downloaded: 0,
  removed: 0,
  unchanged: 2,
  notOurs: [],
  failed: [],
  mirroredFiles: {},
  copiedBoard: null,
};

describe("describeSync", () => {
  it("says the notes are up to date in lower case after the colon, like the other notices", () => {
    expect(describeSync({ kind: "nothingNew" })).toBe("Staging Mind: your Staging Mind notes are up to date.");
    expect(describeSync({ kind: "done", mirror: NOTHING_MIRRORED, sending: { kind: "off" } })).toBe(
      "Staging Mind: your Staging Mind notes are up to date.",
    );
  });

  it("says plainly that ticked notes weren't sent when the server can't keep them", () => {
    expect(describeSync({ kind: "done", mirror: NOTHING_MIRRORED, sending: { kind: "notTaken" } })).toBe(
      "Staging Mind: your Staging Mind notes are up to date. " +
        "Your ticked notes weren't sent, because this Staging Mind server doesn't keep synced notes yet.",
    );
  });
});
