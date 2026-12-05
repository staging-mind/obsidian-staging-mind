import type { AccountFileSummary } from "@stagingmind/domain/context/accountFileContracts";
import type { ApiClient, SourceNote, SourceNoteRemoval } from "../ApiClient";
import { ApiProblem } from "../HttpTransport";

export class FakeApiClient implements ApiClient {
  readonly files = new Map<string, { text: string; updatedAt: string }>();
  readonly sentNotes: SourceNote[] = [];
  readonly removedNotes: SourceNoteRemoval[] = [];
  readonly refusals = new Map<string, number>();
  readonly readPaths: string[] = [];
  readonly writtenPaths: string[] = [];
  private writeCount = 0;
  takesNotes = true;
  email: string | null = "person@example.com";
  isSignedOut = false;

  withFile(path: string, text: string, updatedAt = "2026-11-14T10:00:00.000Z"): this {
    this.files.set(path, { text, updatedAt });
    return this;
  }

  async listAccountFiles(): Promise<readonly AccountFileSummary[]> {
    this.checkSignedIn();
    return [...this.files].map(([path, file]) => ({ path, characters: file.text.length, updatedAt: file.updatedAt }));
  }

  async readAccountFile(path: string): Promise<string> {
    this.checkSignedIn();
    this.readPaths.push(path);
    const file = this.files.get(path);
    if (file === undefined) {
      throw new ApiProblem("There is no such file.", 404);
    }
    return file.text;
  }

  async writeAccountFile(path: string, text: string): Promise<void> {
    this.checkSignedIn();
    const refusal = this.refusals.get(path);
    if (refusal !== undefined) {
      throw new ApiProblem("Refused.", refusal);
    }
    this.writtenPaths.push(path);
    this.writeCount += 1;
    this.files.set(path, { text, updatedAt: `2026-12-01T10:00:${String(this.writeCount).padStart(2, "0")}.000Z` });
  }

  async takesSourceNotes(): Promise<boolean> {
    this.checkSignedIn();
    return this.takesNotes;
  }

  async sendSourceNote(note: SourceNote): Promise<void> {
    this.checkSignedIn();
    const refusal = this.refusals.get(note.path);
    if (refusal !== undefined) {
      throw new ApiProblem("Refused.", refusal);
    }
    this.sentNotes.push(note);
  }

  async removeSourceNote(note: SourceNoteRemoval): Promise<void> {
    this.checkSignedIn();
    this.removedNotes.push(note);
  }

  async signedInEmail(): Promise<string | null> {
    return this.isSignedOut ? null : this.email;
  }

  async signOut(): Promise<void> {
    this.isSignedOut = true;
  }

  private checkSignedIn(): void {
    if (this.isSignedOut) {
      throw new ApiProblem("Signed out.", 401);
    }
  }
}
