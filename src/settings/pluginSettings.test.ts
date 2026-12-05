import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, readSettings, readTypedSyncMinutes, withFreshSyncMemory } from "./pluginSettings";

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

describe("withFreshSyncMemory", () => {
  const remembered = {
    ...DEFAULT_SETTINGS,
    signIn: { token: "old-token", email: "first@example.test", expiresAt: null },
    sources: { folders: ["Projects"], includesTopLevelNotes: false },
    mirroredFiles: {
      "Meetings/One.md": { updatedAt: "2026-11-29T10:00:00.000Z", vaultPath: "Staging Mind/Meetings/One.md" },
    },
    syncedNotes: { "Projects/Hooks.md": "abc123" },
    copiedBoard: "Board",
  };

  it("forgets what was sent and copied when signing in, keeping the ticked folders", () => {
    const signIn = { token: "new-token", email: "second@example.test", expiresAt: null };
    expect(withFreshSyncMemory(remembered, { signIn })).toEqual({
      ...remembered,
      signIn,
      mirroredFiles: {},
      syncedNotes: {},
      copiedBoard: null,
    });
  });

  it("signs out and forgets what was sent and copied when the address changes", () => {
    const changed = withFreshSyncMemory(remembered, { signIn: null, apiUrl: "http://localhost:3101" });
    expect(changed).toMatchObject({
      apiUrl: "http://localhost:3101",
      signIn: null,
      mirroredFiles: {},
      syncedNotes: {},
    });
    expect(changed.sources).toEqual(remembered.sources);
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
