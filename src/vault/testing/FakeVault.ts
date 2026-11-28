import type { VaultFiles } from "../VaultFiles";

export class FakeVault implements VaultFiles {
  readonly files = new Map<string, string>();
  readonly trashed: string[] = [];
  readonly writes: string[] = [];
  readonly reads: string[] = [];

  constructor(readonly vaultName = "Test vault") {}

  withNote(path: string, text: string): this {
    this.files.set(path, text);
    return this;
  }

  listMarkdownPaths(): readonly string[] {
    return [...this.files.keys()].filter((path) => path.toLowerCase().endsWith(".md"));
  }

  async readText(path: string): Promise<string | null> {
    this.reads.push(path);
    return this.files.get(path) ?? null;
  }

  async writeText(path: string, text: string): Promise<void> {
    this.writes.push(path);
    this.files.set(path, text);
  }

  async moveToTrash(path: string): Promise<void> {
    this.trashed.push(path);
    this.files.delete(path);
  }
}
