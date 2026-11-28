export interface VaultFiles {
  readonly vaultName: string;
  listMarkdownPaths(): readonly string[];
  readText(path: string): Promise<string | null>;
  writeText(path: string, text: string): Promise<void>;
  moveToTrash(path: string): Promise<void>;
}
