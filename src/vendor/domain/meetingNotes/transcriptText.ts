import { speakerLabel, type TranscriptSegment } from "./meetingTranscript.js";
import { latestEndSeconds } from "./TranscriptAssembler.js";

const SECONDS_PER_MINUTE = 60;
const SECONDS_PER_HOUR = 3600;
const LINE_BREAK = "\n";

/**
 * Shows a time from the meeting start as a clock, such as 4:05 or 1:02:09.
 * @param seconds Seconds from the meeting start; negative or broken values count as 0.
 * @returns Minutes and seconds, with hours in front once the meeting passes an hour.
 */
export function formatClock(seconds: number): string {
  const wholeSeconds = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  const hours = Math.floor(wholeSeconds / SECONDS_PER_HOUR);
  const minutes = Math.floor((wholeSeconds % SECONDS_PER_HOUR) / SECONDS_PER_MINUTE);
  const remainingSeconds = String(wholeSeconds % SECONDS_PER_MINUTE).padStart(2, "0");
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, "0")}:${remainingSeconds}`
    : `${minutes}:${remainingSeconds}`;
}

/**
 * Writes one segment as a labelled line, such as "[12:04] Priya: Shall we ship it on Friday?".
 * @param segment The segment.
 * @param speakerNames Names the person typed, keyed by speaker key.
 * @returns The line.
 */
export function transcriptLine(segment: TranscriptSegment, speakerNames: Readonly<Record<string, string>>): string {
  return `[${formatClock(segment.startSeconds)}] ${speakerLabel(segment.speakerKey, speakerNames)}: ${segment.text}`;
}

/**
 * Writes the last part of the meeting as labelled lines, for asking which vault notes matter right now.
 * @param segments The transcript so far, in order.
 * @param speakerNames Names the person typed, keyed by speaker key.
 * @param seconds How far back to go from the end of the last segment.
 * @param maximumCharacters The most characters to return; older lines are dropped first.
 * @returns The lines, joined with line breaks, or "" when nothing has been said.
 */
export function recentTranscriptText(
  segments: readonly TranscriptSegment[],
  speakerNames: Readonly<Record<string, string>>,
  seconds: number,
  maximumCharacters: number,
): string {
  const windowStartSeconds = latestEndSeconds(segments) - seconds;
  const lines = segments
    .filter((segment) => segment.endSeconds >= windowStartSeconds)
    .map((segment) => transcriptLine(segment, speakerNames));
  return keepEnd(lines, maximumCharacters);
}

/**
 * Writes the whole meeting as labelled lines for the write-up. A meeting too long for the limit keeps its start and
 * its end, and a marker line says where the middle was left out.
 * @param segments The transcript, in order.
 * @param speakerNames Names the person typed, keyed by speaker key.
 * @param maximumCharacters The most characters to return.
 * @returns The lines, joined with line breaks, or "" when nothing was said.
 */
export function fullTranscriptText(
  segments: readonly TranscriptSegment[],
  speakerNames: Readonly<Record<string, string>>,
  maximumCharacters: number,
): string {
  const lines = segments.map((segment) => transcriptLine(segment, speakerNames));
  const wholeText = lines.join(LINE_BREAK);
  if (wholeText.length <= maximumCharacters) {
    return wholeText;
  }
  const longestClockSeconds = latestEndSeconds(segments);
  const marker = leftOutMarker(longestClockSeconds, longestClockSeconds);
  const budget = maximumCharacters - marker.length - 2 * LINE_BREAK.length;
  if (budget <= 0) {
    return wholeText.slice(0, Math.max(0, maximumCharacters));
  }
  const startBudget = Math.ceil(budget / 2);
  const startLineCount = countLinesThatFit(lines, startBudget);
  const startText =
    startLineCount > 0 ? lines.slice(0, startLineCount).join(LINE_BREAK) : lines[0].slice(0, startBudget);
  const keptStartCount = Math.max(1, startLineCount);
  const remainingLines = lines.slice(keptStartCount);
  const endBudget = budget - startText.length;
  const endLineCount = countLinesThatFit([...remainingLines].reverse(), endBudget);
  const endText =
    endLineCount > 0
      ? remainingLines.slice(remainingLines.length - endLineCount).join(LINE_BREAK)
      : (remainingLines[remainingLines.length - 1] ?? "").slice(-Math.max(0, endBudget));
  const keptEndCount = Math.max(1, endLineCount);
  const finalMarker = leftOutMarker(
    segments[keptStartCount]?.startSeconds ?? longestClockSeconds,
    segments[segments.length - keptEndCount - 1]?.endSeconds ?? longestClockSeconds,
  );
  return [startText, finalMarker, endText].join(LINE_BREAK).slice(0, maximumCharacters);
}

/**
 * Counts the words said in a transcript.
 * @param segments The transcript.
 * @returns The number of words.
 */
export function wordCount(segments: readonly TranscriptSegment[]): number {
  return segments.reduce((total, segment) => total + segment.text.split(/\s+/).filter((word) => word !== "").length, 0);
}

/**
 * Writes the line that stands in for the part of the meeting that was left out.
 * @param fromSeconds When the part left out starts.
 * @param toSeconds When the part left out ends.
 * @returns The marker line, naming the times that were left out.
 */
function leftOutMarker(fromSeconds: number, toSeconds: number): string {
  const fromClock = formatClock(fromSeconds);
  const toClock = formatClock(Math.max(fromSeconds, toSeconds));
  return `[… The transcript from ${fromClock} to ${toClock} is left out here because the meeting was too long …]`;
}

/**
 * Counts how many lines from the front fit within a number of characters, with line breaks between them.
 * @param lines The lines, in the order they are taken.
 * @param maximumCharacters The space available.
 * @returns How many whole lines fit.
 */
function countLinesThatFit(lines: readonly string[], maximumCharacters: number): number {
  let usedCharacters = 0;
  let count = 0;
  for (const line of lines) {
    const needed = line.length + (count > 0 ? LINE_BREAK.length : 0);
    if (usedCharacters + needed > maximumCharacters) {
      break;
    }
    usedCharacters += needed;
    count += 1;
  }
  return count;
}

/**
 * Joins lines and keeps only the end when they are too long, dropping whole lines first.
 * @param lines The lines, oldest first.
 * @param maximumCharacters The most characters to return.
 * @returns The newest lines that fit; a single line longer than the limit keeps its end.
 */
function keepEnd(lines: readonly string[], maximumCharacters: number): string {
  const lineCount = countLinesThatFit([...lines].reverse(), maximumCharacters);
  if (lineCount > 0) {
    return lines.slice(lines.length - lineCount).join(LINE_BREAK);
  }
  const lastLine = lines[lines.length - 1] ?? "";
  return maximumCharacters > 0 ? lastLine.slice(-maximumCharacters) : "";
}
