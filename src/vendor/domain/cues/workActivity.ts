export type WorkItemKind = "commit" | "pullRequest" | "meeting";

export interface WorkItem {
  readonly kind: WorkItemKind;
  readonly source: string;
  readonly title: string;
  readonly text: string;
  readonly date: string;
  readonly branch?: string;
  readonly url?: string;
  readonly commitId?: string;
  readonly pullRequestNumber?: number;
}

export const ACTIVITY_DAYS = 14;
export const MAXIMUM_ACTIVITY_LINES_PER_TOPIC = 12;
export const MAXIMUM_ACTIVITY_LINE_CHARACTERS = 300;
export const MAXIMUM_WORK_REFERENCE_CHARACTERS = 200;

/**
 * Writes the recent work on a topic as short lines for the cue writer, newest first, such as
 * "2026-11-07, pull request in steamy-api: Throttle gifts in chat".
 * @param mentions The pieces of work that mention the topic.
 * @returns The lines, at most twelve.
 */
export function activityLines(mentions: readonly WorkItem[]): readonly string[] {
  return mentions.slice(0, MAXIMUM_ACTIVITY_LINES_PER_TOPIC).map((item) => {
    const detail = item.text.replace(/\s+/g, " ").trim();
    const line = `${item.date.slice(0, 10)}, ${kindLabel(item.kind)} in ${item.source}: ${item.title}${detail === "" ? "" : `. ${detail}`}`;
    return line.length > MAXIMUM_ACTIVITY_LINE_CHARACTERS
      ? `${line.slice(0, MAXIMUM_ACTIVITY_LINE_CHARACTERS - 1)}…`
      : line;
  });
}

/**
 * Names a piece of work the same way every time, so a map can refer to it and find it again, such as
 * "2026-11-07 pull request in steamy-api: #12 Throttle gifts in chat".
 * @param item The piece of work.
 * @returns The reference, at most 200 characters.
 */
export function workReferenceOf(item: WorkItem): string {
  const reference = `${item.date.slice(0, 10)} ${kindLabel(item.kind)} in ${item.source}: ${item.title}`
    .replace(/\s+/g, " ")
    .trim();
  return reference.length > MAXIMUM_WORK_REFERENCE_CHARACTERS
    ? reference.slice(0, MAXIMUM_WORK_REFERENCE_CHARACTERS)
    : reference;
}

/**
 * Names a kind of work in plain words.
 * @param kind The kind.
 * @returns For example "pull request".
 */
function kindLabel(kind: WorkItemKind): string {
  if (kind === "pullRequest") {
    return "pull request";
  }
  return kind === "meeting" ? "meeting" : "commit";
}
