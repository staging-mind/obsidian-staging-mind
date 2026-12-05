import type { NoteSyncOutcome } from "../notes/NoteSync";
import type { SyncOutcome } from "./SyncRunner";

const UP_TO_DATE = "your Staging Mind notes are up to date.";

/**
 * Says in a short line what a sync did, for a notice.
 * @param outcome What happened.
 * @returns The line.
 */
export function describeSync(outcome: SyncOutcome): string {
  switch (outcome.kind) {
    case "notSignedIn":
      return "Staging Mind: sign in from the plugin's settings first.";
    case "alreadyRunning":
      return "Staging Mind: a sync is already running.";
    case "nothingNew":
      return `Staging Mind: ${UP_TO_DATE}`;
    case "signedOut":
    case "failed":
      return `Staging Mind: ${outcome.message}`;
    case "done": {
      const { downloaded, removed, notOurs, failed } = outcome.mirror;
      const parts = [
        downloaded === 0 && removed === 0 ? UP_TO_DATE : null,
        downloaded > 0 ? `Copied ${countOf(downloaded, "note")} from Staging Mind.` : null,
        removed > 0 ? `Moved ${countOf(removed, "note")} Staging Mind deleted to the bin.` : null,
        notOurs.length > 0 ? `Left ${countOf(notOurs.length, "note")} of yours alone: ${notOurs.join(", ")}.` : null,
        failed.length > 0 ? `Couldn't copy ${failed.join(", ")}; it will be tried again.` : null,
        describeSending(outcome.sending),
      ];
      return `Staging Mind: ${parts.filter((part) => part !== null).join(" ")}`;
    }
  }
}

/**
 * Says what happened to the ticked notes, when anything did.
 * @param sending What the note sync did.
 * @returns The sentence, or null when there is nothing to say.
 */
function describeSending(sending: NoteSyncOutcome): string | null {
  if (sending.kind === "notTaken") {
    return "Your ticked notes weren't sent, because this Staging Mind server doesn't keep synced notes yet.";
  }
  if (sending.kind !== "synced") {
    return null;
  }
  const parts = [
    sending.sentCount > 0 ? `Synced ${countOf(sending.sentCount, "ticked note")} to your account.` : null,
    sending.removedCount > 0 ? `Removed ${countOf(sending.removedCount, "note")} no longer ticked.` : null,
    sending.notKeptCount > 0
      ? `Couldn't keep ${countOf(sending.notKeptCount, "note")}, such as one too deep in folders.`
      : null,
    sending.isStopped ? "Your account is full or busy, so the rest wait for the next sync." : null,
  ].filter((part) => part !== null);
  return parts.length === 0 ? null : parts.join(" ");
}

/**
 * Writes a count with its noun, plural when needed.
 * @param count The count.
 * @param noun The noun, singular.
 * @returns Such as "1 note" or "3 notes".
 */
function countOf(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}
