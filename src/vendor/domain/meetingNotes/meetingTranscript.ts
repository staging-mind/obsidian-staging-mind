import type { AudioSource } from "../meetingNotesContracts.js";
import type { NoteCard } from "./noteCards.js";

export const YOU_SPEAKER_KEY = "you";

export interface TranscriptSegment {
  readonly speakerKey: string;
  readonly text: string;
  readonly startSeconds: number;
  readonly endSeconds: number;
}

export interface MeetingJot {
  readonly text: string;
  readonly atSeconds: number;
}

export interface AskedPointer {
  readonly text: string;
  readonly source: string | null;
}

export interface AskedQuestion {
  readonly question: string;
  readonly askedAtSeconds: number;
  readonly flowIds: readonly string[];
  readonly pointers?: readonly AskedPointer[];
  readonly firstPointerSeconds?: number | null;
  readonly wentDeeper?: boolean;
  readonly openedPointers?: readonly string[];
}

export interface MeetingDraft {
  readonly meetingId: string;
  readonly accountId?: string;
  readonly title: string;
  readonly vaultName: string;
  readonly audioSource: AudioSource;
  readonly startedAt: string;
  readonly lastSavedAt: string;
  readonly segments: readonly TranscriptSegment[];
  readonly speakerNames: Readonly<Record<string, string>>;
  readonly pinnedNotePaths: readonly string[];
  readonly suggestedCards?: readonly NoteCard[];
  readonly askedQuestions?: readonly AskedQuestion[];
  readonly questionsHeard?: number;
  readonly questionsPrompted?: number;
  readonly jots?: readonly MeetingJot[];
}

/**
 * Gives the label shown for a speaker: the name the person typed, or "You", or "Speaker N".
 * @param speakerKey "you" for the microphone channel, or "speaker-<number>" for a Deepgram speaker counted from 0.
 * @param speakerNames Names the person typed, keyed by speaker key.
 * @returns The label to show and to use in the write-up.
 */
export function speakerLabel(speakerKey: string, speakerNames: Readonly<Record<string, string>>): string {
  const typedName = speakerNames[speakerKey]?.trim();
  if (typedName) {
    return typedName;
  }
  if (speakerKey === YOU_SPEAKER_KEY) {
    return "You";
  }
  const speakerNumber = Number(speakerKey.replace("speaker-", ""));
  return Number.isInteger(speakerNumber) ? `Speaker ${speakerNumber + 1}` : speakerKey;
}
