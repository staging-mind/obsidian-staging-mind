import { DAILY_NOTES_SETTINGS_PATH, DailyNoteFormat } from "./DailyNoteFormat.js";
import type { VaultFileEntry, VaultFileSource } from "./vaultFiles.js";
import {
  findInlineTags,
  findNoteLinks,
  folderOf,
  isMarkdownPath,
  joinVaultPath,
  type NoteLink,
  noteNameOf,
  readFrontMatter,
  splitFrontMatter,
  tidyVaultPath,
  withoutMarkdownExtension,
} from "./obsidianNotes.js";
import { hasHiddenTag } from "./hiddenNotes.js";
import { MAXIMUM_NOTE_CHARACTERS } from "./noteLimits.js";

export { MAXIMUM_NOTE_CHARACTERS };
import { SecretFilter } from "./SecretFilter.js";

export interface VaultNote {
  readonly path: string;
  readonly name: string;
  readonly folder: string;
  readonly modifiedAt: Date;
  readonly text: string;
  readonly frontMatterText: string;
  readonly body: string;
  readonly tags: readonly string[];
  readonly aliases: readonly string[];
  readonly links: readonly NoteLink[];
  readonly dailyNoteDate: string | null;
}

export interface VaultIndexOptions {
  readonly excludedFolders: readonly string[];
  readonly hiddenTags?: readonly string[];
  readonly isReadable?: (path: string) => boolean;
}

export interface NoteLinks {
  readonly linkedNotes: readonly VaultNote[];
  readonly unresolvedTargets: readonly string[];
  readonly attachments: readonly string[];
}

export interface TagCount {
  readonly tag: string;
  readonly count: number;
}

export const MAXIMUM_NOTE_FILE_BYTES = 2000000;
export const MAXIMUM_OVERVIEW_CHARACTERS = 8000;
export const OVERVIEW_TAG_COUNT = 40;
export const OVERVIEW_CHANGED_NOTE_COUNT = 60;
export const OVERVIEW_NEWEST_NOTE_COUNT = 30;
export const OVERVIEW_DAILY_NOTE_COUNT = 31;
export const OVERVIEW_FOLDER_DEPTH = 3;
export const OVERVIEW_FOLDER_COUNT = 80;

const SKIPPED_FOLDERS = [".obsidian", ".trash"];
const TEMPLATES_SETTINGS_PATH = ".obsidian/templates.json";
const DEFAULT_TEMPLATES_FOLDER = "templates";
const NOTE_READS_AT_ONCE = 16;
const ATTACHMENT_PATTERN = /\.[A-Za-z0-9]{1,8}$/;
const NOTE_CUT_NOTE = "\n\n[cut off: the note is longer than Staging Mind reads]";

export class VaultIndex {
  private readonly notesByPath: ReadonlyMap<string, VaultNote>;
  private readonly notesByName: ReadonlyMap<string, readonly VaultNote[]>;
  private readonly notesByAlias: ReadonlyMap<string, readonly VaultNote[]>;
  private readonly backlinks: ReadonlyMap<string, readonly VaultNote[]>;
  private readonly tagCounts: readonly TagCount[];

  /**
   * Creates the index of a vault's notes: by path, by name and alias, by tag, and by what links to them. Use
   * VaultIndex.build to read a vault.
   * @param name The vault's name, usually its folder name.
   * @param notes Every note that may be read, already read and parsed.
   * @returns A new VaultIndex.
   */
  private constructor(
    private readonly name: string,
    readonly notes: readonly VaultNote[],
  ) {
    this.notesByPath = new Map(notes.map((note) => [comparablePath(note.path), note]));
    this.notesByName = groupByShortestPath(notes.map((note) => [note.name.toLowerCase(), note]));
    this.notesByAlias = groupByShortestPath(
      notes.flatMap((note) => note.aliases.map((alias) => [alias.toLowerCase(), note] as const)),
    );
    this.backlinks = this.buildBacklinks();
    this.tagCounts = countTags(notes);
  }

  /**
   * Reads a vault: lists its files, keeps the markdown notes, leaves out Obsidian's own folders, the bin, the folders
   * the person unticked and anything that looks like it holds secrets, then reads and parses each note. Notes that
   * can't be read are left out; very long notes are cut off. Notes with a hidden tag (in the front matter or the text,
   * or a tag nested under it) are left out entirely, as if they were not in the vault.
   * @param source Lists and reads the vault's files.
   * @param options The folders never to read, as paths inside the vault, the tags that hide a note, and which notes
   * may be read at all; a note it refuses is never opened.
   * @returns The index.
   */
  static async build(source: VaultFileSource, options: VaultIndexOptions): Promise<VaultIndex> {
    const secretFilter = new SecretFilter();
    const excludedFolders = options.excludedFolders
      .map((folder) => tidyVaultPath(folder).toLowerCase())
      .filter((folder) => folder !== "");
    const templatesFolder = readTemplatesFolder(await source.readText(TEMPLATES_SETTINGS_PATH).catch(() => null));
    const entries = await source.listFiles();
    const noteEntries = entries.filter(
      (entry) =>
        isMarkdownPath(entry.path) &&
        entry.size <= MAXIMUM_NOTE_FILE_BYTES &&
        !isInFolder(tidyVaultPath(entry.path), [...SKIPPED_FOLDERS, templatesFolder, ...excludedFolders]) &&
        !secretFilter.isSecretPath(entry.path) &&
        (options.isReadable?.(tidyVaultPath(entry.path)) ?? true),
    );
    const dailyNoteFormat = DailyNoteFormat.fromSettingsText(
      await source.readText(DAILY_NOTES_SETTINGS_PATH).catch(() => null),
    );
    const notes = await readInBatches(noteEntries, (entry) => readNote(source, entry, dailyNoteFormat));
    const hiddenTags = options.hiddenTags ?? [];
    return new VaultIndex(
      source.vaultName,
      notes
        .filter((note): note is VaultNote => note !== null && !hasHiddenTag(note.tags, hiddenTags))
        .sort((first, second) => first.path.localeCompare(second.path)),
    );
  }

  /**
   * Gives the vault's name.
   * @returns The name, usually the vault's folder name.
   */
  get vaultName(): string {
    return this.name;
  }

  /**
   * Counts the notes that may be read.
   * @returns The number of notes in the index.
   */
  get noteCount(): number {
    return this.notes.length;
  }

  /**
   * Counts the notes changed since a date, with the daily notes dated since then, for the folder's chip.
   * @param since The start of the prep's window, as an ISO date.
   * @returns The number of notes, or 0 when the date can't be read.
   */
  notesChangedSince(since: string): number {
    const sinceDate = readDate(since);
    return sinceDate === null ? 0 : this.notesInWindow(sinceDate).length;
  }

  /**
   * Lists the notes in the prep's window: daily notes dated since then (newest first), then the other notes changed
   * since then (newest first).
   * @param since The start of the window.
   * @param folder Only notes in this folder, when given.
   * @returns The notes in that order.
   */
  notesInWindow(since: Date, folder: string = ""): readonly VaultNote[] {
    const sinceDay = since.toISOString().slice(0, 10);
    const tidiedFolder = tidyVaultPath(folder).toLowerCase();
    const inFolder = this.notes.filter((note) => tidiedFolder === "" || isInFolder(note.path, [tidiedFolder]));
    const dailyNotes = inFolder
      .filter((note) => note.dailyNoteDate !== null && (note.dailyNoteDate >= sinceDay || note.modifiedAt >= since))
      .sort((first, second) => (second.dailyNoteDate ?? "").localeCompare(first.dailyNoteDate ?? ""));
    const otherNotes = inFolder
      .filter((note) => note.dailyNoteDate === null && note.modifiedAt >= since)
      .sort((first, second) => second.modifiedAt.getTime() - first.modifiedAt.getTime());
    return [...dailyNotes, ...otherNotes];
  }

  /**
   * Lists the most recently changed notes, whenever they changed. A vault kept as a reference rather than a journal
   * may have nothing in the prep's window, and these are still the best place to start.
   * @param count How many notes to list.
   * @param folder Only notes in this folder, when given.
   * @returns The notes, newest first.
   */
  newestNotes(count: number, folder: string = ""): readonly VaultNote[] {
    const tidiedFolder = tidyVaultPath(folder).toLowerCase();
    return this.notes
      .filter((note) => tidiedFolder === "" || isInFolder(note.path, [tidiedFolder]))
      .sort((first, second) => second.modifiedAt.getTime() - first.modifiedAt.getTime())
      .slice(0, count);
  }

  /**
   * Finds a note the way Obsidian resolves a link: by its path (with or without ".md"), then by the end of its path,
   * then by its name or one of its aliases anywhere in the vault, without minding case. When names clash, the note
   * with the shortest path wins.
   * @param reference A path, a name, an alias, or a wiki link such as "[[Note|shown text]]".
   * @returns The note, or null when there is none.
   */
  resolve(reference: string): VaultNote | null {
    const key = comparablePath(tidyReference(reference));
    if (key === "") {
      return null;
    }
    const byPath = this.notesByPath.get(key);
    if (byPath !== undefined) {
      return byPath;
    }
    if (key.includes("/")) {
      const byPathEnd = this.notes
        .filter((note) => comparablePath(note.path).endsWith(`/${key}`))
        .sort(byShortestPath)[0];
      if (byPathEnd !== undefined) {
        return byPathEnd;
      }
    }
    const name = key.split("/").at(-1) ?? key;
    return this.notesByName.get(name)?.[0] ?? this.notesByAlias.get(name)?.[0] ?? null;
  }

  /**
   * Finds the note a link points at. Markdown links are read relative to the note they are in first, then from the
   * top of the vault and by name.
   * @param link The link.
   * @param fromNote The note the link is in.
   * @returns The note, or null when the link points at nothing in the index.
   */
  resolveLink(link: NoteLink, fromNote: VaultNote): VaultNote | null {
    if (link.isMarkdownLink) {
      const relative = this.notesByPath.get(comparablePath(joinVaultPath(fromNote.folder, link.target)));
      if (relative !== undefined) {
        return relative;
      }
    }
    return this.resolve(link.target);
  }

  /**
   * Lists what a note links to: the notes, the links to notes that don't exist (or are in unticked folders), and the
   * attachments it links to or embeds.
   * @param note The note.
   * @returns Each linked note once, in the order of the links, and the targets that are not notes.
   */
  linksFrom(note: VaultNote): NoteLinks {
    const resolved = note.links.map((link) => ({ link, target: this.resolveLink(link, note) }));
    const linkedNotes = uniqueBy(
      resolved.flatMap(({ target }) => (target === null || target.path === note.path ? [] : [target])),
      (linkedNote) => linkedNote.path,
    );
    const unresolved = resolved.filter(({ target }) => target === null).map(({ link }) => link.target);
    return {
      linkedNotes,
      unresolvedTargets: uniqueBy(
        unresolved.filter((target) => !isAttachment(target)),
        (target) => target.toLowerCase(),
      ),
      attachments: uniqueBy(unresolved.filter(isAttachment), (target) => target.toLowerCase()),
    };
  }

  /**
   * Lists the notes that link to a note.
   * @param note The note.
   * @returns The notes linking to it, by path.
   */
  backlinksTo(note: VaultNote): readonly VaultNote[] {
    return this.backlinks.get(note.path) ?? [];
  }

  /**
   * Lists the tags in the vault, from front matter and from the text, with how many notes have each.
   * @returns The tags, most used first.
   */
  get tags(): readonly TagCount[] {
    return this.tagCounts;
  }

  /**
   * Finds notes whose name contains a text, to suggest when a note can't be found.
   * @param reference The name the agent asked for.
   * @param count The most names to return.
   * @returns The paths of the closest notes, shortest first.
   */
  similarNotes(reference: string, count: number): readonly string[] {
    const words = withoutMarkdownExtension(tidyReference(reference).split("/").at(-1) ?? "")
      .toLowerCase()
      .split(/\s+/)
      .filter((word) => word.length > 2);
    return this.notes
      .filter((note) => words.some((word) => note.name.toLowerCase().includes(word)))
      .sort(byShortestPath)
      .slice(0, count)
      .map((note) => note.path);
  }

  /**
   * Describes the vault without any note contents, for the prep's first message: the notes changed since the prep's
   * start, the daily notes in that window, the tags with their counts, and the folders with their note counts.
   * @param since The start of the prep's window, as an ISO date.
   * @returns The overview, at most about 8,000 characters.
   */
  describeOverview(since: string): string {
    const sinceDate = readDate(since);
    const window = sinceDate === null ? [] : this.notesInWindow(sinceDate);
    const sinceText = sinceDate === null ? since : sinceDate.toISOString().slice(0, 10);
    const dailyNotes = window.filter((note) => note.dailyNoteDate !== null);
    const changedNotes = window.filter((note) => note.dailyNoteDate === null);
    const sections = [
      `${this.notes.length} notes in the vault "${this.name}".`,
      describeList(
        `Notes changed since ${sinceText}, newest first (${changedNotes.length}):`,
        changedNotes.map((note) => `- ${note.path} (changed ${dayOf(note.modifiedAt)})`),
        OVERVIEW_CHANGED_NOTE_COUNT,
        `No other notes changed since ${sinceText}.`,
      ),
      changedNotes.length > 0
        ? ""
        : describeList(
            `The most recently changed notes, from before ${sinceText} (newest first):`,
            this.newestNotes(OVERVIEW_NEWEST_NOTE_COUNT).map(
              (note) => `- ${note.path} (changed ${dayOf(note.modifiedAt)})`,
            ),
            OVERVIEW_NEWEST_NOTE_COUNT,
            "",
          ),
      describeList(
        `Daily notes since ${sinceText} (${dailyNotes.length}):`,
        dailyNotes.map((note) => `- ${note.path}`),
        OVERVIEW_DAILY_NOTE_COUNT,
        `No daily notes since ${sinceText}.`,
      ),
      describeList(
        "Tags (notes with each):",
        this.tagCounts.map((tagCount) => `#${tagCount.tag} (${tagCount.count})`),
        OVERVIEW_TAG_COUNT,
        "No tags.",
        ", ",
      ),
      describeList(
        "Folders (notes in each, including subfolders):",
        this.folderLines(),
        OVERVIEW_FOLDER_COUNT,
        "No folders: every note is at the top level.",
      ),
    ];
    return cutAtLine(
      new SecretFilter().redact(sections.filter((section) => section !== "").join("\n\n"), false),
      MAXIMUM_OVERVIEW_CHARACTERS,
    );
  }

  /**
   * Lays out the folder tree to a few levels deep, each folder with how many notes it holds.
   * @returns One indented line per folder.
   */
  private folderLines(): readonly string[] {
    const counts = this.notes.reduce<Map<string, number>>((tally, note) => {
      const parts = note.folder === "" ? [] : note.folder.split("/");
      parts.slice(0, OVERVIEW_FOLDER_DEPTH).forEach((_, index) => {
        const folder = parts.slice(0, index + 1).join("/");
        tally.set(folder, (tally.get(folder) ?? 0) + 1);
      });
      return tally;
    }, new Map());
    const topLevelCount = this.notes.filter((note) => note.folder === "").length;
    const folderLines = [...counts.entries()]
      .sort(([first], [second]) => first.localeCompare(second))
      .map(([folder, count]) => {
        const depth = folder.split("/").length;
        return `${"  ".repeat(depth - 1)}- ${folder.split("/").at(-1) ?? folder}/ (${count})`;
      });
    return topLevelCount === 0 ? folderLines : [`- (top level) (${topLevelCount})`, ...folderLines];
  }

  /**
   * Builds the backlink index in one pass over every note's links.
   * @returns For each note's path, the notes that link to it.
   */
  private buildBacklinks(): ReadonlyMap<string, readonly VaultNote[]> {
    return this.notes.reduce<Map<string, VaultNote[]>>((backlinks, note) => {
      this.linksFrom(note).linkedNotes.forEach((target) => {
        backlinks.set(target.path, [...(backlinks.get(target.path) ?? []), note]);
      });
      return backlinks;
    }, new Map());
  }
}

/**
 * Finds the folder the vault keeps its note templates in, so templates are not read as notes. Obsidian's templates
 * setting names it; without the setting, a top-level folder called Templates is assumed.
 * @param settingsText The text of .obsidian/templates.json, or null when there is none.
 * @returns The folder, lower case, as a path inside the vault.
 */
export function readTemplatesFolder(settingsText: string | null): string {
  try {
    const settings: unknown = settingsText === null ? null : JSON.parse(settingsText);
    const folder =
      typeof settings === "object" && settings !== null && "folder" in settings && typeof settings.folder === "string"
        ? tidyVaultPath(settings.folder)
        : "";
    return (folder === "" ? DEFAULT_TEMPLATES_FOLDER : folder).toLowerCase();
  } catch {
    return DEFAULT_TEMPLATES_FOLDER;
  }
}

/**
 * Reads and parses one note.
 * @param source Reads the vault's files.
 * @param entry The note's file.
 * @param dailyNoteFormat Recognises daily notes.
 * @returns The note, or null when it can't be read.
 */
async function readNote(
  source: VaultFileSource,
  entry: VaultFileEntry,
  dailyNoteFormat: DailyNoteFormat,
): Promise<VaultNote | null> {
  try {
    const fullText = await source.readText(entry.path);
    const text =
      fullText.length > MAXIMUM_NOTE_CHARACTERS ? fullText.slice(0, MAXIMUM_NOTE_CHARACTERS) + NOTE_CUT_NOTE : fullText;
    const path = tidyVaultPath(entry.path);
    const { frontMatterText, body } = splitFrontMatter(text);
    const frontMatter = readFrontMatter(frontMatterText);
    return {
      path,
      name: noteNameOf(path),
      folder: folderOf(path),
      modifiedAt: entry.modifiedAt,
      text,
      frontMatterText,
      body,
      tags: [...new Set([...frontMatter.tags, ...findInlineTags(body)])],
      aliases: frontMatter.aliases,
      links: findNoteLinks(body),
      dailyNoteDate: dailyNoteFormat.dateOf(path),
    };
  } catch {
    return null;
  }
}

/**
 * Runs a reader over a list a few at a time, so a large vault doesn't open thousands of files at once.
 * @param items The items to read.
 * @param read Reads one item.
 * @returns What each read returned, in order.
 */
async function readInBatches<Item, Result>(
  items: readonly Item[],
  read: (item: Item) => Promise<Result>,
): Promise<Result[]> {
  const results: Result[] = [];
  for (let start = 0; start < items.length; start += NOTE_READS_AT_ONCE) {
    results.push(...(await Promise.all(items.slice(start, start + NOTE_READS_AT_ONCE).map(read))));
  }
  return results;
}

/**
 * Says whether a path is inside one of some folders, at any depth.
 * @param path The path inside the vault.
 * @param folders The folders, as paths inside the vault in lower case.
 * @returns True when the path is in one of them.
 */
function isInFolder(path: string, folders: readonly string[]): boolean {
  const lowerPath = path.toLowerCase();
  return folders.some((folder) => lowerPath.startsWith(`${folder.toLowerCase()}/`));
}

/**
 * Tidies a reference to a note: removes wiki link brackets, shown text after "|", a heading after "#", and stray
 * slashes.
 * @param reference The reference as the agent or a link wrote it.
 * @returns The path or name part.
 */
function tidyReference(reference: string): string {
  const withoutBrackets = reference
    .trim()
    .replace(/^!?\[\[/, "")
    .replace(/\]\]$/, "");
  const withoutShownText = withoutBrackets.split("|")[0] ?? "";
  const withoutHeading =
    withoutShownText.includes("#") && !withoutShownText.startsWith("#")
      ? (withoutShownText.split("#")[0] ?? "")
      : withoutShownText;
  return tidyVaultPath(withoutHeading.trim());
}

/**
 * Writes a path in the form paths are compared in: without ".md" and in lower case.
 * @param path The path.
 * @returns The comparable path.
 */
function comparablePath(path: string): string {
  return withoutMarkdownExtension(path).toLowerCase();
}

/**
 * Orders notes by the length of their path, then alphabetically, which is how Obsidian picks between notes with the
 * same name.
 * @param first One note.
 * @param second The other note.
 * @returns A negative number when the first comes first.
 */
function byShortestPath(first: VaultNote, second: VaultNote): number {
  return first.path.length - second.path.length || first.path.localeCompare(second.path);
}

/**
 * Groups notes by a key, each group ordered shortest path first.
 * @param pairs Each key with its note.
 * @returns The notes for each key.
 */
function groupByShortestPath(
  pairs: readonly (readonly [string, VaultNote])[],
): ReadonlyMap<string, readonly VaultNote[]> {
  const groups = pairs.reduce<Map<string, VaultNote[]>>(
    (grouped, [key, note]) => grouped.set(key, [...(grouped.get(key) ?? []), note]),
    new Map(),
  );
  return new Map([...groups.entries()].map(([key, notes]) => [key, [...notes].sort(byShortestPath)]));
}

/**
 * Counts how many notes have each tag.
 * @param notes The notes.
 * @returns Each tag with its count, most used first, then alphabetically.
 */
function countTags(notes: readonly VaultNote[]): readonly TagCount[] {
  const counts = notes
    .flatMap((note) => note.tags)
    .reduce<Map<string, number>>((tally, tag) => tally.set(tag, (tally.get(tag) ?? 0) + 1), new Map());
  return [...counts.entries()]
    .map(([tag, count]) => ({ tag, count }))
    .sort((first, second) => second.count - first.count || first.tag.localeCompare(second.tag));
}

/**
 * Says whether a link target is a file other than a note, such as an image or a PDF.
 * @param target The link target.
 * @returns True when it has an extension other than ".md".
 */
function isAttachment(target: string): boolean {
  return ATTACHMENT_PATTERN.test(target) && !isMarkdownPath(target);
}

/**
 * Keeps the first item for each key.
 * @param items The items in order.
 * @param keyOf Gives an item's key.
 * @returns The items without repeats.
 */
function uniqueBy<Item>(items: readonly Item[], keyOf: (item: Item) => string): Item[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const key = keyOf(item);
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

/**
 * Reads a date given as text, such as "2026-10-20" or an ISO date and time.
 * @param text The date.
 * @returns The date, or null when it can't be read.
 */
export function readDate(text: string): Date | null {
  const date = new Date(text.trim());
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * Writes the day of a date as "YYYY-MM-DD".
 * @param date The date.
 * @returns The day.
 */
export function dayOf(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/**
 * Writes one section of the overview: a heading line and up to a number of items, saying how many more there are.
 * @param heading The section's first line.
 * @param items The items.
 * @param limit The most items to show.
 * @param emptyText What to say when there are no items.
 * @param separator What goes between items; a new line by default.
 * @returns The section.
 */
function describeList(
  heading: string,
  items: readonly string[],
  limit: number,
  emptyText: string,
  separator: string = "\n",
): string {
  if (items.length === 0) {
    return emptyText;
  }
  const more = items.length > limit ? `${separator === "\n" ? "\n" : separator}and ${items.length - limit} more` : "";
  return `${heading}\n${items.slice(0, limit).join(separator)}${more}`;
}

/**
 * Cuts a text at the last whole line that fits, with a note saying it was cut off.
 * @param text The text.
 * @param limit The most characters to keep.
 * @returns The text, or its start with a note.
 */
function cutAtLine(text: string, limit: number): string {
  if (text.length <= limit) {
    return text;
  }
  const note = "\n[cut off to keep the overview short: use recent_notes and search_notes for more]";
  const start = text.slice(0, limit - note.length);
  return start.slice(0, Math.max(0, start.lastIndexOf("\n"))) + note;
}
