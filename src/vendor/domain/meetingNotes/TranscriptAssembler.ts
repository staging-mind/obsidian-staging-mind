import { YOU_SPEAKER_KEY, type TranscriptSegment } from "./meetingTranscript.js";

export const SAME_SPEAKER_MERGE_GAP_SECONDS = 2;

export interface HeardWord {
  readonly punctuatedWord: string;
  readonly start: number;
  readonly end: number;
  readonly speaker?: number | null;
}

export interface HeardTranscript {
  readonly text: string;
  readonly isFinal: boolean;
  readonly start: number;
  readonly duration: number;
  readonly channel?: number;
  readonly words: readonly HeardWord[];
}

export class TranscriptAssembler {
  private assembledSegments: TranscriptSegment[];
  private connectionOffsetSeconds: number;
  private readonly interimByChannel = new Map<number, TranscriptSegment>();
  private latestInterimChannel: number | null = null;

  /**
   * Creates the assembler that turns the speech server's transcript messages into a meeting transcript with speakers.
   * @param channelCount 2 when the microphone is on the left channel and the meeting audio on the right, 1 in the room.
   * @param existingSegments Segments already heard, for example from a saved draft; new ones carry on after them.
   * @param mergeGapSeconds Pieces from the same speaker closer together than this join into one segment.
   * @returns A new TranscriptAssembler.
   */
  constructor(
    private readonly channelCount: number,
    existingSegments: readonly TranscriptSegment[] = [],
    private readonly mergeGapSeconds: number = SAME_SPEAKER_MERGE_GAP_SECONDS,
  ) {
    this.assembledSegments = [...existingSegments];
    this.connectionOffsetSeconds = latestEndSeconds(existingSegments);
  }

  /**
   * Starts counting times for a new connection to the speech server, whose word times start again from zero.
   * @param offsetSeconds Seconds from the meeting start at which the new connection's audio begins. Left out, it is
   * the end of the last segment heard, so times never go backwards.
   * @returns Nothing.
   */
  beginConnection(offsetSeconds: number = latestEndSeconds(this.assembledSegments)): void {
    this.connectionOffsetSeconds = Math.max(offsetSeconds, latestEndSeconds(this.assembledSegments));
    this.clearInterim();
  }

  /**
   * Adds one transcript message. Final messages become segments; an interim message replaces the previous interim
   * text from the same channel.
   * @param message The transcript message from the speech server.
   * @returns Nothing.
   */
  addMessage(message: HeardTranscript): void {
    const channel = message.channel ?? 0;
    if (!message.isFinal) {
      this.rememberInterim(channel, message);
      return;
    }
    this.interimByChannel.delete(channel);
    if (this.latestInterimChannel === channel) {
      this.latestInterimChannel = null;
    }
    this.piecesOf(message).forEach((piece) => this.addPiece(piece));
  }

  /**
   * Keeps the words that were still interim, for when the connection drops before they were made final.
   * @returns Nothing.
   */
  keepInterimAsFinal(): void {
    const interimSegments = [...this.interimByChannel.values()];
    this.clearInterim();
    interimSegments.forEach((segment) => this.addPiece(segment));
  }

  /**
   * Reads the transcript so far.
   * @returns A copy of the final segments in order of when they started, so a page can tell it has changed.
   */
  segments(): readonly TranscriptSegment[] {
    return [...this.assembledSegments];
  }

  /**
   * Reads the words being heard right now that are not final yet.
   * @returns The latest interim segment, or null when there is none.
   */
  interimSegment(): TranscriptSegment | null {
    return this.latestInterimChannel === null ? null : (this.interimByChannel.get(this.latestInterimChannel) ?? null);
  }

  /**
   * Remembers the interim text of one channel as a segment for showing.
   * @param channel The audio channel the message came from.
   * @param message The interim transcript message.
   * @returns Nothing.
   */
  private rememberInterim(channel: number, message: HeardTranscript): void {
    const pieces = this.piecesOf(message);
    if (pieces.length === 0) {
      this.interimByChannel.delete(channel);
      return;
    }
    this.interimByChannel.set(channel, joinPieces(pieces));
    this.latestInterimChannel = channel;
  }

  /**
   * Forgets every interim segment.
   * @returns Nothing.
   */
  private clearInterim(): void {
    this.interimByChannel.clear();
    this.latestInterimChannel = null;
  }

  /**
   * Splits a message into pieces wherever the speaker changes, with times from the meeting start.
   * @param message The transcript message.
   * @returns One piece for each run of words by the same speaker, or none when nothing was said.
   */
  private piecesOf(message: HeardTranscript): TranscriptSegment[] {
    const channel = message.channel ?? 0;
    const offset = this.connectionOffsetSeconds;
    if (message.words.length === 0) {
      const text = message.text.trim();
      return text === ""
        ? []
        : [
            {
              speakerKey: this.speakerKeyFor(channel, null),
              text,
              startSeconds: offset + message.start,
              endSeconds: offset + message.start + message.duration,
            },
          ];
    }
    return message.words.reduce<TranscriptSegment[]>((pieces, word) => {
      const speakerKey = this.speakerKeyFor(channel, word.speaker ?? null);
      const wordText = word.punctuatedWord.trim();
      if (wordText === "") {
        return pieces;
      }
      const previousPiece = pieces[pieces.length - 1];
      if (previousPiece !== undefined && previousPiece.speakerKey === speakerKey) {
        pieces[pieces.length - 1] = {
          ...previousPiece,
          text: `${previousPiece.text} ${wordText}`,
          endSeconds: offset + word.end,
        };
        return pieces;
      }
      pieces.push({ speakerKey, text: wordText, startSeconds: offset + word.start, endSeconds: offset + word.end });
      return pieces;
    }, []);
  }

  /**
   * Works out who said a word.
   * @param channel 0 for the microphone when there are two channels, 1 for the meeting audio.
   * @param speaker The speech server's speaker number, counted from 0, or null when it gave none.
   * @returns "you" for the microphone, or "speaker-<number>".
   */
  private speakerKeyFor(channel: number, speaker: number | null): string {
    if (this.channelCount === 2 && channel === 0) {
      return YOU_SPEAKER_KEY;
    }
    return `speaker-${speaker ?? 0}`;
  }

  /**
   * Puts a final piece in its place by start time, joining it to the segment before when the same person carried on.
   * @param piece The piece to add.
   * @returns Nothing.
   */
  private addPiece(piece: TranscriptSegment): void {
    const insertIndex = indexAfterStartingBefore(this.assembledSegments, piece.startSeconds);
    const previousSegment = this.assembledSegments[insertIndex - 1];
    if (
      previousSegment !== undefined &&
      previousSegment.speakerKey === piece.speakerKey &&
      piece.startSeconds - previousSegment.endSeconds < this.mergeGapSeconds
    ) {
      this.assembledSegments[insertIndex - 1] = {
        ...previousSegment,
        text: `${previousSegment.text} ${piece.text}`,
        endSeconds: Math.max(previousSegment.endSeconds, piece.endSeconds),
      };
      return;
    }
    this.assembledSegments.splice(insertIndex, 0, piece);
  }
}

/**
 * Finds where a segment starting at a given time belongs, after every segment that started at or before it.
 * @param segments The segments in order of start time.
 * @param startSeconds The new segment's start time.
 * @returns The index to insert at.
 */
function indexAfterStartingBefore(segments: readonly TranscriptSegment[], startSeconds: number): number {
  let index = segments.length;
  while (index > 0 && segments[index - 1].startSeconds > startSeconds) {
    index -= 1;
  }
  return index;
}

/**
 * Joins pieces into one segment for showing interim text, taking the first piece's speaker.
 * @param pieces At least one piece.
 * @returns One segment spanning all the pieces.
 */
function joinPieces(pieces: readonly TranscriptSegment[]): TranscriptSegment {
  return {
    speakerKey: pieces[0].speakerKey,
    text: pieces.map((piece) => piece.text).join(" "),
    startSeconds: pieces[0].startSeconds,
    endSeconds: pieces[pieces.length - 1].endSeconds,
  };
}

/**
 * Finds when the last thing heard ended.
 * @param segments The segments.
 * @returns The latest end time in seconds, or 0 when there are none.
 */
export function latestEndSeconds(segments: readonly TranscriptSegment[]): number {
  return segments.reduce((latest, segment) => Math.max(latest, segment.endSeconds), 0);
}
