import type { AccountFileSummary } from "@stagingmind/domain/context/accountFileContracts";

export interface SourceNote {
  readonly vaultName: string;
  readonly path: string;
  readonly text: string;
}

export type SourceNoteRemoval = Omit<SourceNote, "text">;

export interface ApiClient {
  listAccountFiles(): Promise<readonly AccountFileSummary[]>;
  readAccountFile(path: string): Promise<string>;
  writeAccountFile(path: string, text: string): Promise<void>;
  takesSourceNotes(): Promise<boolean>;
  sendSourceNote(note: SourceNote): Promise<void>;
  removeSourceNote(note: SourceNoteRemoval): Promise<void>;
  signedInEmail(): Promise<string | null>;
  signOut(): Promise<void>;
}
