import { ALWAYS_HIDDEN_TAG } from "@stagingmind/domain/prep/hiddenNotes";
import { NO_SOURCES, type VaultSources } from "@stagingmind/domain/sources/vaultSources";

export const DEFAULT_API_URL = "https://api.stagingmind.dev";

export const SENDING_NOTES_IS_AVAILABLE = true;
export const DEFAULT_MIRROR_FOLDER = "Staging Mind";
export const DEFAULT_SYNC_MINUTES = 15;
export const LONGEST_SYNC_MINUTES = 24 * 60;

export interface SavedSignIn {
  readonly token: string;
  readonly email: string;
  readonly expiresAt: string | null;
}

export interface MirroredFile {
  readonly updatedAt: string;
  readonly vaultPath: string;
}

export interface PluginSettings {
  readonly apiUrl: string;
  readonly signIn: SavedSignIn | null;
  readonly sources: VaultSources;
  readonly hiddenTag: string;
  readonly mirrorFolder: string;
  readonly syncMinutes: number;
  readonly sendsChangedNotes: boolean;
  readonly mirroredFiles: Readonly<Record<string, MirroredFile>>;
  readonly syncedNotes: Readonly<Record<string, string>>;
  readonly copiedBoard: string | null;
}

export const DEFAULT_SETTINGS: PluginSettings = {
  apiUrl: DEFAULT_API_URL,
  signIn: null,
  sources: NO_SOURCES,
  hiddenTag: ALWAYS_HIDDEN_TAG,
  mirrorFolder: DEFAULT_MIRROR_FOLDER,
  syncMinutes: DEFAULT_SYNC_MINUTES,
  sendsChangedNotes: false,
  mirroredFiles: {},
  syncedNotes: {},
  copiedBoard: null,
};

/**
 * The settings once the plugin is signed in, or pointed at another Staging Mind: it forgets which notes it has sent and
 * which files it has copied, so the next sync sends every ticked note to the account now signed in and copies its files
 * into the vault. Without this, notes sent to an earlier account would count as sent and never reach the new one.
 * @param settings The settings before.
 * @param change The new sign-in, or null when signed out, and the address, when it changes.
 * @returns The settings with a fresh sync memory.
 */
export function withFreshSyncMemory(
  settings: PluginSettings,
  change: { readonly signIn: SavedSignIn | null; readonly apiUrl?: string },
): PluginSettings {
  return { ...settings, ...change, mirroredFiles: {}, syncedNotes: {}, copiedBoard: null };
}

/**
 * Reads the plugin's saved data, keeping each setting only when it has the right shape and using the default for
 * anything missing or damaged, so an old or hand-edited data.json never breaks the plugin.
 * @param saved What Obsidian loaded from data.json, or null on first run.
 * @returns The settings.
 */
export function readSettings(saved: unknown): PluginSettings {
  const data = isRecord(saved) ? saved : {};
  return {
    apiUrl: typeof data.apiUrl === "string" && isWebAddress(data.apiUrl) ? data.apiUrl : DEFAULT_API_URL,
    signIn: readSignIn(data.signIn),
    sources: readSources(data.sources),
    hiddenTag: typeof data.hiddenTag === "string" ? data.hiddenTag.trim() : ALWAYS_HIDDEN_TAG,
    mirrorFolder: typeof data.mirrorFolder === "string" ? data.mirrorFolder : DEFAULT_MIRROR_FOLDER,
    syncMinutes: readSyncMinutes(data.syncMinutes),
    sendsChangedNotes: data.sendsChangedNotes === true,
    mirroredFiles: readMirroredFiles(data.mirroredFiles),
    syncedNotes: readSyncedNotes(data.syncedNotes),
    copiedBoard: typeof data.copiedBoard === "string" ? data.copiedBoard : null,
  };
}

/**
 * Turns what the person typed for how often to sync into a whole number of minutes, where 0 means only on start and
 * when asked.
 * @param typed The text in the box.
 * @returns The minutes, or null when it isn't a number from 0 to a day.
 */
export function readTypedSyncMinutes(typed: string): number | null {
  const minutes = Number(typed.trim());
  return typed.trim() !== "" && Number.isInteger(minutes) && minutes >= 0 && minutes <= LONGEST_SYNC_MINUTES
    ? minutes
    : null;
}

/**
 * Reads a saved sign-in.
 * @param value The saved value.
 * @returns The sign-in, or null when there is none or it is damaged.
 */
function readSignIn(value: unknown): SavedSignIn | null {
  if (!isRecord(value) || typeof value.token !== "string" || value.token === "") {
    return null;
  }
  return {
    token: value.token,
    email: typeof value.email === "string" ? value.email : "",
    expiresAt: typeof value.expiresAt === "string" ? value.expiresAt : null,
  };
}

/**
 * Reads the ticked areas.
 * @param value The saved value.
 * @returns The areas, or none when damaged.
 */
function readSources(value: unknown): VaultSources {
  if (!isRecord(value) || !Array.isArray(value.folders) || typeof value.includesTopLevelNotes !== "boolean") {
    return NO_SOURCES;
  }
  const folders = value.folders.filter((folder): folder is string => typeof folder === "string");
  return { folders, includesTopLevelNotes: value.includesTopLevelNotes };
}

/**
 * Reads how often to sync.
 * @param value The saved value.
 * @returns The minutes, or the default when damaged.
 */
function readSyncMinutes(value: unknown): number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= LONGEST_SYNC_MINUTES
    ? value
    : DEFAULT_SYNC_MINUTES;
}

/**
 * Reads the record of which account files were copied into the vault, and where.
 * @param value The saved value.
 * @returns The record, without damaged entries.
 */
function readMirroredFiles(value: unknown): Readonly<Record<string, MirroredFile>> {
  if (!isRecord(value)) {
    return {};
  }
  return Object.fromEntries(
    Object.entries(value).flatMap(([accountPath, entry]) =>
      isRecord(entry) && typeof entry.updatedAt === "string" && typeof entry.vaultPath === "string"
        ? [[accountPath, { updatedAt: entry.updatedAt, vaultPath: entry.vaultPath }]]
        : [],
    ),
  );
}

/**
 * Says whether a text is an http or https address.
 * @param text The text.
 * @returns True for a web address.
 */
function isWebAddress(text: string): boolean {
  return /^https?:\/\/[^\s/]+/i.test(text);
}

/**
 * Says whether a value is a plain object.
 * @param value Anything.
 * @returns True for non-null objects that aren't lists.
 */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Reads the notes synced before, each path with the fingerprint of the text sent.
 * @param value The saved value.
 * @returns The synced notes; none when damaged.
 */
function readSyncedNotes(value: unknown): Readonly<Record<string, string>> {
  if (!isRecord(value)) {
    return {};
  }
  return Object.fromEntries(
    Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === "string"),
  );
}
