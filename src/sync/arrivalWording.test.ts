import { describe, expect, it } from "vitest";
import type { MirrorCopy } from "../mirror/MirrorSync";
import { describeArrivals } from "./arrivalWording";

/**
 * Makes a copy the mirror made.
 * @param accountPath The account path.
 * @param isArrival Whether it is new since the earlier pass.
 * @returns The copy.
 */
function copyOf(accountPath: string, isArrival = true): MirrorCopy {
  return { accountPath, vaultPath: `Staging Mind/${accountPath}`, isArrival };
}

describe("describeArrivals", () => {
  it("names a new write-up and opens it", () => {
    expect(describeArrivals([copyOf("Meetings/2026-11-30 Standup.md")])).toEqual({
      message: "Staging Mind: The write-up of 2026-11-30 Standup is in your vault. Click to open it.",
      openPath: "Staging Mind/Meetings/2026-11-30 Standup.md",
    });
  });

  it("mentions the actions board refreshed with it", () => {
    const notice = describeArrivals([copyOf("Actions.md", false), copyOf("Meetings/2026-11-30 Standup.md")]);
    expect(notice?.message).toBe(
      "Staging Mind: The write-up of 2026-11-30 Standup is in your vault. Your actions board is up to date too. " +
        "Click to open it.",
    );
  });

  it("counts several new write-ups", () => {
    const notice = describeArrivals([copyOf("Meetings/2026-11-30 A.md"), copyOf("Meetings/2026-11-30 B.md")]);
    expect(notice).toEqual({
      message: "Staging Mind: 2 new meeting write-ups are in your vault. Click to open 2026-11-30 A.",
      openPath: "Staging Mind/Meetings/2026-11-30 A.md",
    });
  });

  it("says nothing for edited write-ups, other notes, or the actions board alone", () => {
    expect(describeArrivals([copyOf("Meetings/2026-11-30 Standup.md", false)])).toBeNull();
    expect(describeArrivals([copyOf("Cues/Billing/Talking Points.md")])).toBeNull();
    expect(describeArrivals([copyOf("Actions.md")])).toBeNull();
    expect(describeArrivals([])).toBeNull();
  });
});
