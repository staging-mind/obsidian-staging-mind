import { describe, expect, it } from "vitest";
import { accountListingKey } from "./accountListing";

const STANDUP = { path: "Meetings/Standup.md", characters: 10, updatedAt: "2026-11-30T09:00:00.000Z" };
const ACTIONS = { path: "Actions.md", characters: 20, updatedAt: "2026-11-30T09:00:00.000Z" };

describe("accountListingKey", () => {
  it("is the same for the same files in any order", () => {
    expect(accountListingKey([STANDUP, ACTIONS], "Staging Mind")).toBe(
      accountListingKey([ACTIONS, STANDUP], "Staging Mind/"),
    );
  });

  it("changes when a file is added, changed or deleted", () => {
    const before = accountListingKey([ACTIONS], "Staging Mind");
    expect(accountListingKey([ACTIONS, STANDUP], "Staging Mind")).not.toBe(before);
    expect(accountListingKey([{ ...ACTIONS, updatedAt: "2026-11-30T10:00:00.000Z" }], "Staging Mind")).not.toBe(before);
    expect(accountListingKey([], "Staging Mind")).not.toBe(before);
  });

  it("changes when the mirror folder changes", () => {
    expect(accountListingKey([ACTIONS], "Work/Staging Mind")).not.toBe(accountListingKey([ACTIONS], "Staging Mind"));
  });
});
