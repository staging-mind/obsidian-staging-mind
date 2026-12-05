import { z } from "zod";
import { TRANSCRIPTS_FOLDER_NAME } from "../meetingNotes/meetingNoteFiles.js";

export const MAXIMUM_ACCOUNT_FILE_CHARACTERS = 2_000_000;
export const MAXIMUM_ACCOUNT_CHARACTERS = 100_000_000;
export const MAXIMUM_ACCOUNT_FILES = 5_000;
export const MAXIMUM_ACCOUNT_FILE_PATH_CHARACTERS = 400;
export const MAXIMUM_ACCOUNT_FILE_FOLDER_DEPTH = 8;
export const ACCOUNT_FILE_EXTENSIONS: readonly string[] = [".md", ".json"];
export const NEVER_KEPT_FOLDERS: readonly string[] = [TRANSCRIPTS_FOLDER_NAME];

export const ACCOUNT_FILE_EXISTS_REASON = "accountFileExists";
export const ACCOUNT_FULL_REASON = "accountFull";

export const accountFileWriteRequestSchema = z.object({
  path: z.string().min(1).max(MAXIMUM_ACCOUNT_FILE_PATH_CHARACTERS),
  text: z.string().max(MAXIMUM_ACCOUNT_FILE_CHARACTERS),
  onlyIfNew: z.boolean().optional(),
});

export type AccountFileWriteRequest = z.infer<typeof accountFileWriteRequestSchema>;

export interface AccountFileSummary {
  readonly path: string;
  readonly characters: number;
  readonly updatedAt: string;
}

export interface AccountFileListResponse {
  readonly files: readonly AccountFileSummary[];
}

export interface AccountFileResponse {
  readonly path: string;
  readonly text: string;
  readonly updatedAt: string;
}

export interface AccountFileWriteResponse {
  readonly path: string;
  readonly updatedAt: string;
}

export interface WrittenFileDeletionResponse {
  readonly deletedPath: string;
}

export type AccountFilePathCheck =
  | { readonly isValid: true; readonly path: string }
  | { readonly isValid: false; readonly problem: string };

/**
 * Checks and tidies the path of a file Staging Mind keeps with the account: a relative path inside the account's own
 * files, such as "Cues/Billing/Talking Points.md", of Markdown or JSON, never a transcript (anything in a
 * Transcripts folder at any depth, such as "Meetings/Transcripts/..."), which is only ever kept on the person's own
 * device.
 * @param path The path as the browser sent it.
 * @returns The tidied path, with forward slashes and no "." parts, or the problem with it.
 */
export function checkAccountFilePath(path: string): AccountFilePathCheck {
  const segments = path.split(/[\\/]+/).filter((segment) => segment !== "" && segment !== ".");
  const tidied = segments.join("/");
  if (segments.length === 0 || segments.some((segment) => segment === ".." || segment.trim() !== segment)) {
    return { isValid: false, problem: `${path} isn't a path inside Staging Mind's files.` };
  }
  if (tidied.length > MAXIMUM_ACCOUNT_FILE_PATH_CHARACTERS || segments.length > MAXIMUM_ACCOUNT_FILE_FOLDER_DEPTH + 1) {
    return { isValid: false, problem: `${path} is too long or too deep.` };
  }
  if (!ACCOUNT_FILE_EXTENSIONS.some((extension) => tidied.toLowerCase().endsWith(extension))) {
    return { isValid: false, problem: `${path} isn't a Markdown or JSON file.` };
  }
  const folders = segments.slice(0, -1).map((segment) => segment.toLowerCase());
  if (NEVER_KEPT_FOLDERS.some((folder) => folders.includes(folder.toLowerCase()))) {
    return { isValid: false, problem: "Transcripts are never kept by Staging Mind; they stay on your device." };
  }
  return { isValid: true, path: tidied };
}

/**
 * Checks and tidies the folder a listing is for, where an empty folder means all of the account's files.
 * @param folder The folder as the browser sent it, such as "Cues/Billing", or empty.
 * @returns The tidied folder, without a trailing slash, or null when it isn't a folder inside the account's files.
 */
export function checkAccountFolder(folder: string): string | null {
  const segments = folder.split(/[\\/]+/).filter((segment) => segment !== "" && segment !== ".");
  if (segments.some((segment) => segment === "..") || folder.length > MAXIMUM_ACCOUNT_FILE_PATH_CHARACTERS) {
    return null;
  }
  return segments.join("/");
}

/**
 * Says whether a file is inside a folder, or the folder is empty and so stands for all of them.
 * @param path The file's tidied path.
 * @param folder The tidied folder, or "".
 * @returns True when the file is inside it.
 */
export function isInAccountFolder(path: string, folder: string): boolean {
  return folder === "" || path.toLowerCase().startsWith(`${folder.toLowerCase()}/`);
}
