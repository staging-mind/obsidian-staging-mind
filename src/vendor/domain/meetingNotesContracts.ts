import { z } from "zod";
import { prepMessageSchema, type PrepTurnResponse } from "./repoPrepContracts.js";

export const MEETING_NOTES_TICKET_HOURS = 3;
export const MAXIMUM_QUOTE_CHARACTERS = 400;
export const MAXIMUM_CARD_TEXT_CHARACTERS = 800;
export const MAXIMUM_WRITE_UP_TURNS = 12;
export const MAXIMUM_WRITE_UP_TRANSCRIPT_CHARACTERS = 400000;
export const MAXIMUM_WRITE_UP_REQUEST_CHARACTERS = 600000;
export const MAXIMUM_VAULT_CONVENTIONS_CHARACTERS = 20000;
export const MAXIMUM_SUGGESTED_CHANGES = 8;
export const MAXIMUM_NOTE_DECISIONS = 30;
export const MAXIMUM_NOTE_ACTIONS = 30;
export const MEETING_CLOCK_PATTERN = /^(?:\d{1,2}:)?\d{1,2}:\d{2}$/;
export const DRAFT_SAVE_INTERVAL_SECONDS = 10;
export const DEFAULT_HIDDEN_TAG = "personal";
export const SUBMIT_MEETING_NOTE_TOOL_NAME = "submit_meeting_note";

export const AUDIO_SOURCES = ["browserTab", "meetingApp", "inTheRoom"] as const;

export type AudioSource = (typeof AUDIO_SOURCES)[number];

export const meetingNotesTurnRequestSchema = z.object({
  meetingId: z.uuid(),
  vaultName: z.string().trim().min(1).max(200),
  messages: z
    .array(prepMessageSchema)
    .min(1)
    .max(MAXIMUM_WRITE_UP_TURNS * 2 + 1),
});

const notePathSchema = z.string().trim().min(1).max(500);

export const shownNoteSchema = z.object({
  path: notePathSchema,
  heading: z.string().trim().min(1).max(300).optional(),
  quote: z.string().trim().min(1).max(MAXIMUM_QUOTE_CHARACTERS).optional(),
  reason: z.string().trim().min(1).max(300),
});

export const suggestedChangeSchema = z.object({
  path: notePathSchema,
  heading: z.string().trim().min(1).max(300).optional(),
  change: z.string().trim().min(1).max(4000),
  reason: z.string().trim().min(1).max(300),
});

const heardAtSchema = z
  .string()
  .trim()
  .regex(MEETING_CLOCK_PATTERN, "a time from the transcript, such as 12:04 or 1:02:09");

export const heardDecisionSchema = z.object({
  text: z.string().trim().min(1).max(1000),
  heardAt: heardAtSchema,
});

export const heardActionSchema = z.object({
  action: z.string().trim().min(1).max(500),
  owner: z.string().trim().min(1).max(100),
  doneMeans: z.string().trim().min(1).max(500),
  heardAt: heardAtSchema,
});

export const reportedActionSchema = z.object({
  number: z.number().int().min(1).max(MAXIMUM_NOTE_ACTIONS),
  heardAt: heardAtSchema,
});

export const meetingNoteSubmissionSchema = z.object({
  title: z.string().trim().min(1).max(150),
  markdown: z.string().trim().min(1).max(60000),
  decisions: z.array(heardDecisionSchema).max(MAXIMUM_NOTE_DECISIONS),
  actions: z.array(heardActionSchema).max(MAXIMUM_NOTE_ACTIONS),
  reportedActions: z.array(reportedActionSchema).max(MAXIMUM_NOTE_ACTIONS),
  suggestedChanges: z.array(suggestedChangeSchema).max(MAXIMUM_SUGGESTED_CHANGES),
});

export type MeetingNotesTurnRequest = z.input<typeof meetingNotesTurnRequestSchema>;
export type ShownNote = z.infer<typeof shownNoteSchema>;
export type SuggestedChange = z.infer<typeof suggestedChangeSchema>;
export type MeetingNoteSubmission = z.infer<typeof meetingNoteSubmissionSchema>;
export type HeardDecision = z.infer<typeof heardDecisionSchema>;
export type HeardAction = z.infer<typeof heardActionSchema>;
export type ReportedAction = z.infer<typeof reportedActionSchema>;
export type MeetingNotesTurnResponse = PrepTurnResponse;

export interface MeetingNotesStartResponse {
  readonly meetingId: string;
  readonly sessionTicket: string | null;
  readonly endsAt: string;
}
