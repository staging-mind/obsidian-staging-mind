import { z } from "zod";

export const MAXIMUM_PREP_TURNS = 30;
export const MAXIMUM_PREPS_PER_DAY = 10;
export const MAXIMUM_PREP_REQUEST_CHARACTERS = 400000;
export const MAXIMUM_TOOL_RESULT_CHARACTERS = 20000;
export const DEFAULT_PREP_LOOKBACK_DAYS = 7;
export const BRIEF_KEEPING_CHOICES = ["thirtyMinutes", "oneDay", "sevenDays"] as const;
export const DEFAULT_BRIEF_KEEPING = "thirtyMinutes";
export const BRIEF_KEEPING_MINUTES = { thirtyMinutes: 30, oneDay: 24 * 60, sevenDays: 7 * 24 * 60 } as const;
export const BRIEF_KEEPING_LABELS = {
  thirtyMinutes: "30 minutes, deleted when opened",
  oneDay: "24 hours",
  sevenDays: "7 days",
} as const;
export const BRIEF_KEEPING_OPTION_WORDS = { thirtyMinutes: "30m", oneDay: "24h", sevenDays: "7d" } as const;
export const MAXIMUM_CODE_PACK_TOKENS = 50000;
export const CHARACTERS_PER_TOKEN = 4;
export const MAXIMUM_CODE_PACK_CHARACTERS = MAXIMUM_CODE_PACK_TOKENS * CHARACTERS_PER_TOKEN;
export const MAXIMUM_CODE_PACK_PIECES = 40;
export const NOTES_SHARE_OF_CODE_PACK = 0.3;
export const MAXIMUM_NOTES_PACK_CHARACTERS = Math.floor(MAXIMUM_CODE_PACK_CHARACTERS * NOTES_SHARE_OF_CODE_PACK);
export const MAXIMUM_PREP_IMAGES = 6;
export const MAXIMUM_PREP_IMAGE_CHARACTERS = 400000;
export const MAXIMUM_PREP_IMAGES_CHARACTERS = MAXIMUM_PREP_IMAGES * MAXIMUM_PREP_IMAGE_CHARACTERS;
export const MAXIMUM_CONTEXT_TEXT_CHARACTERS = 100000;
export const PREP_IMAGE_MEDIA_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"] as const;
export const MAXIMUM_MODEL_SIGNATURE_CHARACTERS = 200000;

export const REPO_TOOL_NAMES = ["git_log", "git_show", "git_diff", "list_files", "read_file", "search"] as const;
export const NOTES_TOOL_NAMES = ["recent_notes", "search_notes", "read_note", "linked_notes"] as const;
export const SUBMIT_BRIEF_TOOL_NAME = "submit_brief";
export const DEFAULT_RECENT_NOTES_COUNT = 50;
export const MAXIMUM_RECENT_NOTES_COUNT = 200;
export const DEFAULT_NOTE_SEARCH_RESULTS = 20;
export const MAXIMUM_NOTE_SEARCH_RESULTS = 50;

export type RepoToolName = (typeof REPO_TOOL_NAMES)[number];
export type NotesToolName = (typeof NOTES_TOOL_NAMES)[number];
export type CodePieceSource = "code" | "note";
export type PrepImageMediaType = (typeof PREP_IMAGE_MEDIA_TYPES)[number];

const signatureSchema = z.string().min(1).max(MAXIMUM_MODEL_SIGNATURE_CHARACTERS).optional();

const textBlockSchema = z.object({ type: z.literal("text"), text: z.string(), signature: signatureSchema });

const toolUseBlockSchema = z.object({
  type: z.literal("tool_use"),
  id: z.string().min(1),
  name: z.string().min(1),
  input: z.record(z.string(), z.unknown()),
  signature: signatureSchema,
});

const toolResultBlockSchema = z.object({
  type: z.literal("tool_result"),
  tool_use_id: z.string().min(1),
  content: z.string().max(MAXIMUM_TOOL_RESULT_CHARACTERS * 2),
  is_error: z.boolean().optional(),
});

const imageBlockSchema = z.object({
  type: z.literal("image"),
  source: z.object({
    type: z.literal("base64"),
    media_type: z.enum(PREP_IMAGE_MEDIA_TYPES),
    data: z.string().min(1).max(MAXIMUM_PREP_IMAGE_CHARACTERS),
  }),
});

export const prepContentBlockSchema = z.discriminatedUnion("type", [
  textBlockSchema,
  imageBlockSchema,
  toolUseBlockSchema,
  toolResultBlockSchema,
]);

export const prepMessageSchema = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.union([z.string(), z.array(prepContentBlockSchema).min(1)]),
});

export const prepTurnRequestSchema = z.object({
  prepId: z.uuid(),
  repositoryName: z.string().trim().min(1).max(200).nullable(),
  vaultName: z.string().trim().min(1).max(200).nullable().default(null),
  since: z.iso.datetime({ offset: true }),
  messages: z.array(prepMessageSchema).min(1).max(MAXIMUM_PREP_TURNS * 2 + 1),
});

export const submittedBriefSchema = z.object({
  workingOn: z.string().trim().min(1).max(4000),
  doneSinceLastTime: z.string().trim().max(6000),
  blockedOrAtRisk: z.string().trim().max(4000),
  decisionAndWhy: z.string().trim().max(4000),
  whatIsNext: z.string().trim().max(4000),
  likelyQuestions: z.array(z.string().trim().min(1).max(500)).max(12),
});

const codeReasonSchema = z.string().trim().min(1).max(300);

export const fileCodePickSchema = z.object({
  kind: z.literal("file"),
  path: z.string().trim().min(1).max(500),
  startLine: z.number().int().min(1).optional(),
  endLine: z.number().int().min(1).optional(),
  reason: codeReasonSchema,
});

export const commitCodePickSchema = z.object({
  kind: z.literal("commit"),
  commit: z.string().trim().min(1).max(200),
  paths: z.array(z.string().trim().min(1).max(500)).max(20).optional(),
  reason: codeReasonSchema,
});

export const codePickSchema = z.discriminatedUnion("kind", [fileCodePickSchema, commitCodePickSchema]);

export const notePickSchema = z.object({
  note: z.string().trim().min(1).max(500),
  heading: z.string().trim().min(1).max(300).optional(),
  reason: codeReasonSchema,
});

export const briefSubmissionSchema = submittedBriefSchema.extend({
  codeToKeep: z.array(codePickSchema).max(MAXIMUM_CODE_PACK_PIECES).optional(),
  notesToKeep: z.array(notePickSchema).max(MAXIMUM_CODE_PACK_PIECES).optional(),
});

export const codePieceSchema = z.object({
  title: z.string().trim().min(1).max(600),
  reason: z.string().trim().max(300),
  content: z.string().min(1).max(MAXIMUM_CODE_PACK_CHARACTERS),
  source: z.enum(["code", "note"]).optional(),
});

export const codePackSchema = z
  .array(codePieceSchema)
  .max(MAXIMUM_CODE_PACK_PIECES)
  .refine(
    (pieces) => codePackCharacterCount(pieces) <= MAXIMUM_CODE_PACK_CHARACTERS,
    `The code pack is larger than ${MAXIMUM_CODE_PACK_TOKENS.toLocaleString("en-GB")} tokens.`,
  );

export const preparedBriefHandoffSchema = z.object({
  repositoryName: z.string().trim().min(1).max(200),
  commitCount: z.number().int().min(0),
  since: z.string().min(1),
  brief: submittedBriefSchema,
  codePack: codePackSchema.default([]),
});

export const prepHandoffIdSchema = z.uuid();

export const briefKeepingSchema = z.enum(BRIEF_KEEPING_CHOICES);

export const briefKeepingSettingSchema = z.object({ keepBriefsFor: briefKeepingSchema });

export const leaveHandoffRequestSchema = preparedBriefHandoffSchema.extend({ keepFor: briefKeepingSchema.optional() });

export type BriefKeeping = z.infer<typeof briefKeepingSchema>;
export type LeaveHandoffRequest = z.infer<typeof leaveHandoffRequestSchema>;

export type PrepContentBlock = z.infer<typeof prepContentBlockSchema>;
export type PrepMessage = z.infer<typeof prepMessageSchema>;
export type PrepTurnRequest = z.input<typeof prepTurnRequestSchema>;
export type SubmittedBrief = z.infer<typeof submittedBriefSchema>;
export type CodePick = z.infer<typeof codePickSchema>;
export type NotePick = z.infer<typeof notePickSchema>;
export type BriefSubmission = z.infer<typeof briefSubmissionSchema>;
export type CodePiece = z.infer<typeof codePieceSchema>;
export type CodePack = readonly CodePiece[];

export interface PrepTurnResponse {
  readonly content: readonly PrepContentBlock[];
  readonly stopReason: string;
  readonly turnsLeft: number;
}

export interface PrepDefaultsResponse {
  readonly since: string;
  readonly reason: "lastSession" | "sevenDays";
}

export interface PreparedBriefHandoff {
  readonly repositoryName: string;
  readonly commitCount: number;
  readonly since: string;
  readonly brief: SubmittedBrief;
  readonly codePack: CodePack;
}

export interface PrepHandoffCreatedResponse {
  readonly handoffId: string;
  readonly expiresAt: string;
  readonly opensOnce: boolean;
}

export interface WaitingBrief {
  readonly handoffId: string;
  readonly repositoryName: string;
  readonly commitCount: number;
  readonly since: string;
  readonly createdAt: string;
  readonly expiresAt: string;
  readonly opensOnce: boolean;
}

export interface WaitingBriefsResponse {
  readonly briefs: readonly WaitingBrief[];
}

export interface BriefKeepingResponse {
  readonly keepBriefsFor: BriefKeeping;
}

/**
 * Says whether a brief kept for this long is deleted the first time it is opened. Only the shortest choice is: it is
 * for opening the link straight away, while the longer ones are for coming back to the brief later.
 * @param keeping How long the person chose to keep briefs.
 * @returns True when opening the brief deletes it.
 */
export function opensOnlyOnce(keeping: BriefKeeping): boolean {
  return keeping === "thirtyMinutes";
}

/**
 * Reads a --keep value such as 30m, 24h or 7d.
 * @param value The value as typed.
 * @returns The choice, or null when it is not one of them.
 */
export function readBriefKeepingWord(value: string): BriefKeeping | null {
  const tidied = value.trim().toLowerCase();
  return BRIEF_KEEPING_CHOICES.find((choice) => BRIEF_KEEPING_OPTION_WORDS[choice] === tidied) ?? null;
}

/**
 * Counts the characters in a code pack, which is what its size cap is measured in.
 * @param pieces The pieces of code.
 * @returns The total length of their titles and contents.
 */
export function codePackCharacterCount(pieces: readonly CodePiece[]): number {
  return pieces.reduce((total, piece) => total + piece.title.length + piece.content.length, 0);
}

/**
 * Estimates how many tokens a code pack takes, at about four characters a token.
 * @param pieces The pieces of code.
 * @returns The rough token count.
 */
export function estimateCodePackTokens(pieces: readonly CodePiece[]): number {
  return Math.ceil(codePackCharacterCount(pieces) / CHARACTERS_PER_TOKEN);
}

/**
 * Describes the size of a code pack, for example "14 pieces, about 38K tokens".
 * @param pieces The pieces of code.
 * @returns The description.
 */
export function describeCodePackSize(pieces: readonly CodePiece[]): string {
  const count = pieces.length === 1 ? "1 piece" : `${pieces.length} pieces`;
  return `${count}, about ${Math.max(1, Math.round(estimateCodePackTokens(pieces) / 1000))}K tokens`;
}

/**
 * Lays the code pack out for a prompt: each piece of code in a code_piece tag and each of the person's notes in a
 * note_piece tag, with its title and why it was kept.
 * @param pieces The pieces of code and notes.
 * @returns The tagged text, or an empty string when there is nothing.
 */
export function formatCodePackForPrompt(pieces: readonly CodePiece[]): string {
  return pieces
    .map((piece) => {
      const tag = piece.source === "note" ? "note_piece" : "code_piece";
      return `<${tag} title=${JSON.stringify(piece.title)} why_kept=${JSON.stringify(piece.reason)}>\n${piece.content}\n</${tag}>`;
    })
    .join("\n\n");
}

/**
 * Counts the characters in a prep conversation the way its size limit is measured: the whole conversation as JSON,
 * leaving out the image data, which has its own limit.
 * @param messages The conversation.
 * @returns The JSON length without the images.
 */
export function prepConversationCharacterCount(messages: readonly PrepMessage[]): number {
  return JSON.stringify(messages).length - prepImageCharacterCount(messages);
}

/**
 * Counts the characters of image data in a prep conversation.
 * @param messages The conversation.
 * @returns The total length of every image's base64 data.
 */
export function prepImageCharacterCount(messages: readonly PrepMessage[]): number {
  return prepImages(messages).reduce((total, image) => total + image.source.data.length, 0);
}

/**
 * Lists the images in a prep conversation.
 * @param messages The conversation.
 * @returns Every image block, in order.
 */
export function prepImages(messages: readonly PrepMessage[]): readonly Extract<PrepContentBlock, { type: "image" }>[] {
  return messages.flatMap((message) =>
    typeof message.content === "string"
      ? []
      : message.content.filter((block): block is Extract<PrepContentBlock, { type: "image" }> => block.type === "image"),
  );
}
