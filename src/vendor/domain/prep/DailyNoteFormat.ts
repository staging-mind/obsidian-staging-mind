import { tidyVaultPath, withoutMarkdownExtension } from "./obsidianNotes.js";

export const DAILY_NOTES_SETTINGS_PATH = ".obsidian/daily-notes.json";
export const DEFAULT_DAILY_NOTE_FORMAT = "YYYY-MM-DD";

const MONTH_NAMES = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
] as const;
const DAY_NAMES = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"] as const;

type DatePart = "year" | "shortYear" | "month" | "monthName" | "shortMonthName" | "day";

interface FormatToken {
  readonly token: string;
  readonly pattern: string;
  readonly part: DatePart | null;
}

const FORMAT_TOKENS: readonly FormatToken[] = [
  { token: "YYYY", pattern: "(\\d{4})", part: "year" },
  { token: "GGGG", pattern: "\\d{4}", part: null },
  { token: "gggg", pattern: "\\d{4}", part: null },
  { token: "MMMM", pattern: `(${MONTH_NAMES.join("|")})`, part: "monthName" },
  { token: "MMM", pattern: `(${MONTH_NAMES.map((name) => name.slice(0, 3)).join("|")})`, part: "shortMonthName" },
  { token: "dddd", pattern: `(?:${DAY_NAMES.join("|")})`, part: null },
  { token: "ddd", pattern: `(?:${DAY_NAMES.map((name) => name.slice(0, 3)).join("|")})`, part: null },
  { token: "YY", pattern: "(\\d{2})", part: "shortYear" },
  { token: "MM", pattern: "(\\d{2})", part: "month" },
  { token: "Do", pattern: "(\\d{1,2})(?:st|nd|rd|th)", part: "day" },
  { token: "DD", pattern: "(\\d{2})", part: "day" },
  { token: "WW", pattern: "\\d{2}", part: null },
  { token: "ww", pattern: "\\d{2}", part: null },
  { token: "M", pattern: "(\\d{1,2})", part: "month" },
  { token: "D", pattern: "(\\d{1,2})", part: "day" },
  { token: "W", pattern: "\\d{1,2}", part: null },
  { token: "w", pattern: "\\d{1,2}", part: null },
];

export interface DailyNoteSettings {
  readonly folder: string;
  readonly format: string;
  readonly isConfigured: boolean;
}

export const DEFAULT_DAILY_NOTE_SETTINGS: DailyNoteSettings = {
  folder: "",
  format: DEFAULT_DAILY_NOTE_FORMAT,
  isConfigured: false,
};

export class DailyNoteFormat {
  private readonly pattern: RegExp;
  private readonly parts: readonly DatePart[];
  private readonly defaultPattern: DailyNoteFormat | null;
  private readonly tokens: readonly FormatToken[];

  /**
   * Creates the matcher that recognises daily notes by their path, from the daily notes settings Obsidian keeps
   * (a folder and a file name format in moment.js style, such as "YYYY-MM-DD" or "YYYY/MM/dddd D MMMM"). When the
   * vault has no daily notes settings, notes named like "2026-10-29" are recognised in any folder, since many people
   * keep them in a folder of their own without telling Obsidian.
   * @param settings The folder and format, and whether they came from the vault's settings.
   * @returns A new DailyNoteFormat.
   */
  constructor(private readonly settings: DailyNoteSettings) {
    const tokens = readFormat(settings.format.trim() === "" ? DEFAULT_DAILY_NOTE_FORMAT : settings.format.trim());
    this.tokens = tokens;
    this.pattern = new RegExp(`^${tokens.map((token) => token.pattern).join("")}$`, "i");
    this.parts = tokens.flatMap((token) => (token.part === null ? [] : [token.part]));
    this.defaultPattern = settings.isConfigured
      ? null
      : new DailyNoteFormat({ ...DEFAULT_DAILY_NOTE_SETTINGS, isConfigured: true });
  }

  /**
   * Reads the daily notes settings from the text of ".obsidian/daily-notes.json".
   * @param settingsText The file's text, or null when the vault has no such file.
   * @returns The settings, with Obsidian's defaults for anything missing.
   */
  static fromSettingsText(settingsText: string | null): DailyNoteFormat {
    if (settingsText === null) {
      return new DailyNoteFormat(DEFAULT_DAILY_NOTE_SETTINGS);
    }
    try {
      const parsed: unknown = JSON.parse(settingsText);
      const settings = typeof parsed === "object" && parsed !== null ? (parsed as Record<string, unknown>) : {};
      return new DailyNoteFormat({
        folder: typeof settings.folder === "string" ? tidyVaultPath(settings.folder) : "",
        format:
          typeof settings.format === "string" && settings.format.trim() !== ""
            ? settings.format
            : DEFAULT_DAILY_NOTE_FORMAT,
        isConfigured: true,
      });
    } catch {
      return new DailyNoteFormat(DEFAULT_DAILY_NOTE_SETTINGS);
    }
  }

  /**
   * Gives the date of a daily note from its path.
   * @param notePath The note's path inside the vault.
   * @returns The date as "YYYY-MM-DD", or null when the note is not a daily note.
   */
  dateOf(notePath: string): string | null {
    const folderPrefix = this.settings.folder === "" ? "" : `${this.settings.folder.toLowerCase()}/`;
    const pathWithoutExtension = withoutMarkdownExtension(notePath);
    const ownDate = pathWithoutExtension.toLowerCase().startsWith(folderPrefix)
      ? this.dateFromName(pathWithoutExtension.slice(folderPrefix.length))
      : null;
    if (ownDate !== null || this.defaultPattern === null) {
      return ownDate;
    }
    return this.defaultPattern.dateFromName(pathWithoutExtension.split("/").at(-1) ?? "");
  }

  /**
   * Gives the path Obsidian would use for the daily note of a day: the daily notes folder, then the day written in the
   * vault's format, then ".md".
   * @param day The day as "YYYY-MM-DD".
   * @returns The note's path inside the vault, such as "Daily/2026-11-06.md".
   * @throws Error when the day can't be read.
   */
  pathFor(day: string): string {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day.trim());
    if (match === null) {
      throw new Error(`"${day}" is not a day such as 2026-11-06.`);
    }
    const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
    const name = this.tokens.map((token) => (FORMAT_TOKENS.includes(token) ? formatToken(token.token, date) : token.token)).join("");
    return tidyVaultPath(this.settings.folder === "" ? `${name}.md` : `${this.settings.folder}/${name}.md`);
  }

  /**
   * Reads a date from a daily note's name (or its path under the daily notes folder, when the format has folders).
   * @param name The name or path, without ".md".
   * @returns The date as "YYYY-MM-DD", or null when it does not match the format or is not a real date.
   */
  private dateFromName(name: string): string | null {
    const match = this.pattern.exec(name);
    if (match === null) {
      return null;
    }
    const values = this.parts.reduce<Partial<Record<DatePart, string>>>(
      (found, part, index) => ({ ...found, [part]: match[index + 1] ?? "" }),
      {},
    );
    return dateText(values);
  }
}

/**
 * Splits a moment.js format into its tokens, with text in square brackets and other characters kept as written.
 * @param format The format, such as "YYYY-MM-DD".
 * @returns The tokens in order, each with the pattern it matches.
 */
function readFormat(format: string): readonly FormatToken[] {
  const tokens: FormatToken[] = [];
  let position = 0;
  while (position < format.length) {
    if (format[position] === "[") {
      const closing = format.indexOf("]", position);
      const literal = closing === -1 ? format.slice(position + 1) : format.slice(position + 1, closing);
      tokens.push({ token: literal, pattern: escapeForPattern(literal), part: null });
      position = closing === -1 ? format.length : closing + 1;
      continue;
    }
    const known = FORMAT_TOKENS.find((candidate) => format.startsWith(candidate.token, position));
    if (known !== undefined) {
      tokens.push(known);
      position += known.token.length;
      continue;
    }
    const character = format[position] ?? "";
    tokens.push({ token: character, pattern: escapeForPattern(character), part: null });
    position += 1;
  }
  return tokens;
}

/**
 * Escapes text so it matches itself in a regular expression.
 * @param text The text.
 * @returns The escaped text.
 */
function escapeForPattern(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Builds a "YYYY-MM-DD" date from the parts read out of a name, checking that the date is real.
 * @param values The parts found.
 * @returns The date, or null when the year, month or day is missing or the date does not exist.
 */
function dateText(values: Partial<Record<DatePart, string>>): string | null {
  const year =
    values.year === undefined
      ? values.shortYear === undefined
        ? NaN
        : 2000 + Number(values.shortYear)
      : Number(values.year);
  const month = monthNumber(values);
  const day = values.day === undefined ? NaN : Number(values.day);
  if (Number.isNaN(year) || Number.isNaN(month) || Number.isNaN(day)) {
    return null;
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    return null;
  }
  return date.toISOString().slice(0, 10);
}

/**
 * Reads the month from a number or a month name.
 * @param values The parts found.
 * @returns The month from 1 to 12, or NaN when there is none.
 */
function monthNumber(values: Partial<Record<DatePart, string>>): number {
  if (values.month !== undefined) {
    return Number(values.month);
  }
  const name = (values.monthName ?? values.shortMonthName ?? "").toLowerCase();
  const index = MONTH_NAMES.findIndex((monthName) => name !== "" && monthName.startsWith(name));
  return index === -1 ? NaN : index + 1;
}

/**
 * Writes one moment.js format token for a day, the way Obsidian names a daily note.
 * @param token The token, such as "YYYY", "MMMM" or "Do".
 * @param date The day, at midnight UTC.
 * @returns The token's text for that day.
 */
function formatToken(token: string, date: Date): string {
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + 1;
  const day = date.getUTCDate();
  const monthName = capitalise(MONTH_NAMES[month - 1] ?? "");
  const dayName = capitalise(DAY_NAMES[(date.getUTCDay() + 6) % 7] ?? "");
  const { weekYear, week } = isoWeek(date);
  const texts: Readonly<Record<string, string>> = {
    YYYY: String(year),
    GGGG: String(weekYear),
    gggg: String(weekYear),
    MMMM: monthName,
    MMM: monthName.slice(0, 3),
    dddd: dayName,
    ddd: dayName.slice(0, 3),
    YY: twoDigits(year % 100),
    MM: twoDigits(month),
    Do: `${day}${ordinalSuffix(day)}`,
    DD: twoDigits(day),
    WW: twoDigits(week),
    ww: twoDigits(week),
    M: String(month),
    D: String(day),
    W: String(week),
    w: String(week),
  };
  return texts[token] ?? token;
}

/**
 * Works out the ISO week of a day and the year that week belongs to.
 * @param date The day, at midnight UTC.
 * @returns The week's year and its number from 1 to 53.
 */
function isoWeek(date: Date): { readonly weekYear: number; readonly week: number } {
  const thursday = new Date(date.getTime());
  thursday.setUTCDate(date.getUTCDate() + 3 - ((date.getUTCDay() + 6) % 7));
  const weekYear = thursday.getUTCFullYear();
  const firstOfYear = Date.UTC(weekYear, 0, 1);
  const week = Math.floor((thursday.getTime() - firstOfYear) / 86400000 / 7) + 1;
  return { weekYear, week };
}

/**
 * Writes a number with at least two digits.
 * @param value The number.
 * @returns For example "06".
 */
function twoDigits(value: number): string {
  return String(value).padStart(2, "0");
}

/**
 * Gives the English ordinal ending of a day of the month.
 * @param day The day, from 1 to 31.
 * @returns "st", "nd", "rd" or "th".
 */
function ordinalSuffix(day: number): string {
  if (day % 100 >= 11 && day % 100 <= 13) {
    return "th";
  }
  return ["th", "st", "nd", "rd"][day % 10] ?? "th";
}

/**
 * Starts a word with a capital letter.
 * @param word The word in lower case.
 * @returns The word with its first letter in upper case.
 */
function capitalise(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1);
}
