export interface NoteLink {
  readonly target: string;
  readonly heading: string | null;
  readonly blockId: string | null;
  readonly isEmbed: boolean;
  readonly isMarkdownLink: boolean;
}

export interface NoteFrontMatter {
  readonly properties: Readonly<Record<string, string | readonly string[]>>;
  readonly tags: readonly string[];
  readonly aliases: readonly string[];
}

export interface NoteParts {
  readonly frontMatterText: string;
  readonly body: string;
}

export interface NoteHeading {
  readonly level: number;
  readonly text: string;
  readonly lineIndex: number;
}

export const NO_FRONT_MATTER: NoteFrontMatter = { properties: {}, tags: [], aliases: [] };

const MARKDOWN_EXTENSION_PATTERN = /\.md$/i;
const WIKI_LINK_PATTERN = /(!?)\[\[([^[\]\n]+?)\]\]/g;
const MARKDOWN_LINK_PATTERN = /(!?)\[[^\]\n]*\]\((<[^>\n]+>|[^)\s]+)(?:\s+"[^"\n]*")?\)/g;
const EXTERNAL_LINK_PATTERN = /^([a-z][a-z0-9+.-]*:|\/\/)/i;
const INLINE_TAG_PATTERN = /(?<![^\s])#([\p{L}\p{N}_\-/]+)/gu;
const HEADING_PATTERN = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
const FENCE_PATTERN = /^\s{0,3}(`{3,}|~{3,})/;
const INLINE_CODE_PATTERN = /(`+)[^`\n]*?\1/g;
const PROPERTY_PATTERN = /^([A-Za-z0-9_][\w -]*?)\s*:\s*(.*)$/;
const LIST_ITEM_PATTERN = /^\s*-\s+(.*)$/;

/**
 * Names a note the way Obsidian does: its file name without the folder and without ".md".
 * @param notePath The note's path inside the vault.
 * @returns The note's name, for example "Job Queue" for "Notes/Job Queue.md".
 */
export function noteNameOf(notePath: string): string {
  return (notePath.split("/").at(-1) ?? notePath).replace(MARKDOWN_EXTENSION_PATTERN, "");
}

/**
 * Gives the folder a note is in.
 * @param notePath The note's path inside the vault.
 * @returns The folder path, or an empty string for a note at the top of the vault.
 */
export function folderOf(notePath: string): string {
  const slashIndex = notePath.lastIndexOf("/");
  return slashIndex === -1 ? "" : notePath.slice(0, slashIndex);
}

/**
 * Tidies a path inside the vault: forward slashes, no leading "./" or "/", and "." and ".." parts worked out.
 * @param path The path as written.
 * @returns The tidied path; ".." parts that would leave the vault are dropped.
 */
export function tidyVaultPath(path: string): string {
  return path
    .replace(/\\/g, "/")
    .split("/")
    .reduce<string[]>((parts, part) => {
      if (part === "" || part === ".") {
        return parts;
      }
      return part === ".." ? parts.slice(0, -1) : [...parts, part];
    }, [])
    .join("/");
}

/**
 * Works out where a relative path from a note points, the way a markdown link is read.
 * @param fromFolder The folder of the note the link is in.
 * @param relativePath The path in the link; one starting with "/" counts from the top of the vault.
 * @returns The path inside the vault.
 */
export function joinVaultPath(fromFolder: string, relativePath: string): string {
  return relativePath.startsWith("/") ? tidyVaultPath(relativePath) : tidyVaultPath(`${fromFolder}/${relativePath}`);
}

/**
 * Says whether a path is a markdown note.
 * @param path The file's path.
 * @returns True for files ending in ".md".
 */
export function isMarkdownPath(path: string): boolean {
  return MARKDOWN_EXTENSION_PATTERN.test(path);
}

/**
 * Removes ".md" from the end of a path or name, if it is there.
 * @param path The path or name.
 * @returns It without the markdown extension.
 */
export function withoutMarkdownExtension(path: string): string {
  return path.replace(MARKDOWN_EXTENSION_PATTERN, "");
}

/**
 * Splits a note into its front matter (the YAML between the "---" lines at the very top) and the rest.
 * @param text The whole note.
 * @returns The front matter text without its "---" lines, and the body; the front matter is empty when there is none.
 */
export function splitFrontMatter(text: string): NoteParts {
  const withoutByteOrderMark = text.replace(/^﻿/, "");
  const lines = withoutByteOrderMark.split(/\r?\n/);
  if (lines[0]?.trim() !== "---") {
    return { frontMatterText: "", body: withoutByteOrderMark };
  }
  const closingIndex = lines.findIndex((line, index) => index > 0 && (line.trim() === "---" || line.trim() === "..."));
  if (closingIndex === -1) {
    return { frontMatterText: "", body: withoutByteOrderMark };
  }
  return { frontMatterText: lines.slice(1, closingIndex).join("\n"), body: lines.slice(closingIndex + 1).join("\n") };
}

/**
 * Reads the simple YAML that notes use for front matter: "key: value", "key: [a, b]" and "key:" followed by "- item"
 * lines. Tags and aliases are picked out, with "tag" and "alias" accepted too and any "#" on a tag removed.
 * @param frontMatterText The front matter without its "---" lines.
 * @returns The properties, the tags in lower case and the aliases.
 */
export function readFrontMatter(frontMatterText: string): NoteFrontMatter {
  const properties = frontMatterText.split("\n").reduce<{ values: Record<string, string | string[]>; listKey: string | null }>(
    (state, line) => {
      const property = PROPERTY_PATTERN.exec(line);
      if (property !== null && !/^\s/.test(line)) {
        const [, key = "", value = ""] = property;
        const trimmedValue = value.trim();
        if (trimmedValue === "") {
          return { values: { ...state.values, [key]: [] }, listKey: key };
        }
        return { values: { ...state.values, [key]: readPropertyValue(trimmedValue) }, listKey: null };
      }
      const listItem = LIST_ITEM_PATTERN.exec(line);
      const listValues = state.listKey === null ? undefined : state.values[state.listKey];
      if (listItem !== null && state.listKey !== null && Array.isArray(listValues)) {
        return { values: { ...state.values, [state.listKey]: [...listValues, unquote(listItem[1] ?? "")] }, listKey: state.listKey };
      }
      return state;
    },
    { values: {}, listKey: null },
  ).values;
  const tags = [...propertyList(properties, "tags", true), ...propertyList(properties, "tag", true)]
    .map(tidyTag)
    .filter((tag) => tag !== "");
  const aliases = [...propertyList(properties, "aliases", false), ...propertyList(properties, "alias", false)].filter(
    (alias) => alias !== "",
  );
  return { properties, tags: unique(tags), aliases: unique(aliases) };
}

/**
 * Reads one front matter value: a "[a, b]" list or a single string.
 * @param value The value after the colon, trimmed.
 * @returns The list or the string, without quotes.
 */
function readPropertyValue(value: string): string | string[] {
  if (value.startsWith("[") && value.endsWith("]")) {
    return value
      .slice(1, -1)
      .split(",")
      .map(unquote)
      .filter((item) => item !== "");
  }
  return unquote(value);
}

/**
 * Reads a property as a list. A single string is split on commas, and on spaces as well for tags.
 * @param properties The front matter properties.
 * @param key The property to read.
 * @param splitOnSpaces Whether spaces separate items too, as they do for tags.
 * @returns The items, or an empty list when the property is missing.
 */
function propertyList(
  properties: Readonly<Record<string, string | readonly string[]>>,
  key: string,
  splitOnSpaces: boolean,
): readonly string[] {
  const value = properties[key];
  if (value === undefined) {
    return [];
  }
  if (typeof value !== "string") {
    return value;
  }
  return splitOnSpaces ? value.split(/[,\s]+/).filter((item) => item !== "") : [value];
}

/**
 * Removes the quotes around a YAML string and the space around it.
 * @param value The value as written.
 * @returns The value without quotes.
 */
function unquote(value: string): string {
  const trimmed = value.trim();
  return /^(["']).*\1$/.test(trimmed) ? trimmed.slice(1, -1) : trimmed;
}

/**
 * Writes a tag the way the vault compares them: without "#" and in lower case.
 * @param tag The tag as written.
 * @returns The tidied tag.
 */
export function tidyTag(tag: string): string {
  return tag.trim().replace(/^#/, "").replace(/\/+$/, "").toLowerCase();
}

/**
 * Blanks out fenced code blocks and inline code, keeping every line and every character position, so links and tags
 * written as code are not read as real ones.
 * @param text The note text.
 * @returns The text with code replaced by spaces.
 */
export function hideCode(text: string): string {
  const lines = text.split("\n");
  const hiddenLines = lines.reduce<{ lines: string[]; openFence: string | null }>(
    (state, line) => {
      const fence = FENCE_PATTERN.exec(line)?.[1] ?? null;
      if (state.openFence !== null) {
        const closes = fence !== null && fence[0] === state.openFence[0] && fence.length >= state.openFence.length;
        return { lines: [...state.lines, blank(line)], openFence: closes ? null : state.openFence };
      }
      if (fence !== null) {
        return { lines: [...state.lines, blank(line)], openFence: fence };
      }
      return { lines: [...state.lines, line.replace(INLINE_CODE_PATTERN, blank)], openFence: null };
    },
    { lines: [], openFence: null },
  ).lines;
  return hiddenLines.join("\n");
}

/**
 * Replaces every character of a text with a space.
 * @param text The text.
 * @returns Spaces of the same length.
 */
function blank(text: string): string {
  return " ".repeat(text.length);
}

/**
 * Finds the links in a note: wiki links ("[[Note]]", "[[Folder/Note|shown text]]", "[[Note#Heading]]",
 * "[[Note#^block]]"), embeds ("![[picture.png]]") and markdown links to files in the vault ("[text](Note.md)"),
 * leaving out links to websites and anything written as code.
 * @param body The note text, without its front matter.
 * @returns The links in the order they appear; markdown link targets are URL-decoded but not yet resolved.
 */
export function findNoteLinks(body: string): readonly NoteLink[] {
  const visibleText = hideCode(body);
  const wikiLinks = [...visibleText.matchAll(WIKI_LINK_PATTERN)].map((match) => ({
    index: match.index,
    link: readWikiLink(match[2] ?? "", match[1] === "!"),
  }));
  const markdownLinks = [...visibleText.matchAll(MARKDOWN_LINK_PATTERN)].map((match) => ({
    index: match.index,
    link: readMarkdownLink(match[2] ?? "", match[1] === "!"),
  }));
  return [...wikiLinks, ...markdownLinks]
    .sort((first, second) => first.index - second.index)
    .map((found) => found.link)
    .filter((link): link is NoteLink => link !== null);
}

/**
 * Reads what is inside a wiki link's brackets.
 * @param inside The text between "[[" and "]]".
 * @param isEmbed Whether the link starts with "!".
 * @returns The link, or null when it only points at a heading in the same note.
 */
function readWikiLink(inside: string, isEmbed: boolean): NoteLink | null {
  const targetPart = (inside.split("|")[0] ?? "").replace(/\\$/, "");
  return linkFromTarget(targetPart, isEmbed, false);
}

/**
 * Reads a markdown link's destination, leaving out links to websites, email addresses and headings in the same note.
 * @param destination The text between the round brackets.
 * @param isEmbed Whether the link starts with "!".
 * @returns The link, or null when it does not point at a file in the vault.
 */
function readMarkdownLink(destination: string, isEmbed: boolean): NoteLink | null {
  const unwrapped = destination.replace(/^<|>$/g, "").trim();
  if (EXTERNAL_LINK_PATTERN.test(unwrapped) || unwrapped.startsWith("#")) {
    return null;
  }
  return linkFromTarget(decodeLinkText(unwrapped), isEmbed, true);
}

/**
 * Splits a link target into the note and the heading or block it points at.
 * @param targetPart The target, perhaps with "#Heading" or "#^block" after it.
 * @param isEmbed Whether it is an embed.
 * @param isMarkdownLink Whether it came from a markdown link rather than a wiki link.
 * @returns The link, or null when there is no note part.
 */
function linkFromTarget(targetPart: string, isEmbed: boolean, isMarkdownLink: boolean): NoteLink | null {
  const [target = "", ...subpathParts] = targetPart.split("#");
  const tidiedTarget = target.trim();
  if (tidiedTarget === "") {
    return null;
  }
  const lastSubpath = subpathParts.at(-1)?.trim() ?? "";
  const blockId = lastSubpath.startsWith("^") ? lastSubpath.slice(1) : null;
  const heading = blockId === null && lastSubpath !== "" ? lastSubpath : null;
  return { target: tidiedTarget, heading, blockId, isEmbed, isMarkdownLink };
}

/**
 * Decodes "%20" and the like in a markdown link, keeping the text as it is when it is not valid.
 * @param text The link destination.
 * @returns The decoded destination.
 */
function decodeLinkText(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/**
 * Finds the "#tags" written in a note's text, leaving out headings, numbers such as "#12", links to headings and
 * anything written as code.
 * @param body The note text, without its front matter.
 * @returns Each tag once, without "#" and in lower case.
 */
export function findInlineTags(body: string): readonly string[] {
  const tags = [...hideCode(body).matchAll(INLINE_TAG_PATTERN)]
    .map((match) => tidyTag(match[1] ?? ""))
    .filter((tag) => tag !== "" && /[^\d/]/.test(tag) && !isColourCode(tag));
  return unique(tags);
}

/**
 * Says whether a word after a hash is a colour code such as #120a0e rather than a tag: three, six or eight hex digits
 * with at least one number among them.
 * @param tag The word, without its hash, in lower case.
 * @returns True for a colour code.
 */
export function isColourCode(tag: string): boolean {
  return /^(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/.test(tag) && /\d/.test(tag);
}

/**
 * Lists a note's headings, leaving out lines in code blocks that only look like headings.
 * @param body The note text, without its front matter.
 * @returns Each heading with its level and line.
 */
export function findHeadings(body: string): readonly NoteHeading[] {
  return hideCode(body)
    .split("\n")
    .flatMap((line, lineIndex) => {
      const heading = HEADING_PATTERN.exec(line);
      return heading === null || (heading[2] ?? "") === ""
        ? []
        : [{ level: heading[1]?.length ?? 1, text: heading[2] ?? "", lineIndex }];
    });
}

/**
 * Takes one section of a note: the heading and everything under it, up to the next heading at the same level or
 * higher. Headings are matched without minding case or extra spaces; for "A#B", the last part is used.
 * @param body The note text, without its front matter.
 * @param heading The heading to find, with or without the "#" marks.
 * @returns The section, or null when the note has no such heading.
 */
export function extractSection(body: string, heading: string): string | null {
  const wanted = comparableHeading(heading.split("#").filter((part) => part.trim() !== "").at(-1) ?? heading);
  const headings = findHeadings(body);
  const startIndex = headings.findIndex((found) => comparableHeading(found.text) === wanted);
  const start = headings[startIndex];
  if (start === undefined) {
    return null;
  }
  const end = headings.slice(startIndex + 1).find((found) => found.level <= start.level);
  const lines = body.split("\n");
  return lines
    .slice(start.lineIndex, end?.lineIndex ?? lines.length)
    .join("\n")
    .trimEnd();
}

/**
 * Writes a heading in the form headings are compared in.
 * @param heading The heading text.
 * @returns It in lower case with single spaces.
 */
function comparableHeading(heading: string): string {
  return heading.trim().replace(/\s+/g, " ").toLowerCase();
}

/**
 * Keeps the first of each repeated value.
 * @param values The values in order.
 * @returns The values without repeats.
 */
function unique(values: readonly string[]): readonly string[] {
  return [...new Set(values)];
}
