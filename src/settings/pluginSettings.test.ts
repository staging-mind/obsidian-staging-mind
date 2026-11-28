import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, readSettings, readTypedSyncMinutes } from "./pluginSettings";

describe("readSettings", () => {
  it("uses the defaults on first run: personal hidden, Staging Mind folder, nothing sent", () => {
    expect(readSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(DEFAULT_SETTINGS.hiddenTag).toBe("personal");
    expect(DEFAULT_SETTINGS.mirrorFolder).toBe("Staging Mind");
    expect(DEFAULT_SETTINGS.sendsChangedNotes).toBe(false);
    expect(DEFAULT_SETTINGS.sources.folders).toEqual([]);
  });

  it("keeps good saved values and drops damaged ones", () => {
    const settings = readSettings({
      apiUrl: "javascript:alert(1)",
      signIn: { token: "abc", email: "a@example.com" },
      sources: { folders: ["Work", 3], includesTopLevelNotes: true },
      hiddenTag: " private ",
      syncMinutes: -4,
      sendsChangedNotes: "yes",
      mirroredFiles: { "Notes/A.md": { updatedAt: "2026-11-01", vaultPath: "Staging Mind/Notes/A.md" }, bad: 1 },
    });
    expect(settings.apiUrl).toBe(DEFAULT_SETTINGS.apiUrl);
    expect(settings.signIn).toEqual({ token: "abc", email: "a@example.com", expiresAt: null });
    expect(settings.sources).toEqual({ folders: ["Work"], includesTopLevelNotes: true });
    expect(settings.hiddenTag).toBe("private");
    expect(settings.syncMinutes).toBe(DEFAULT_SETTINGS.syncMinutes);
    expect(settings.sendsChangedNotes).toBe(false);
    expect(Object.keys(settings.mirroredFiles)).toEqual(["Notes/A.md"]);
  });
});

describe("readTypedSyncMinutes", () => {
  it("accepts whole minutes from 0 to a day", () => {
    expect(readTypedSyncMinutes(" 30 ")).toBe(30);
    expect(readTypedSyncMinutes("0")).toBe(0);
    expect(readTypedSyncMinutes("")).toBeNull();
    expect(readTypedSyncMinutes("2.5")).toBeNull();
    expect(readTypedSyncMinutes("100000")).toBeNull();
  });
});
