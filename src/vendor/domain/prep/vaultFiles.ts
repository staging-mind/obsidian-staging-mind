export interface VaultFileEntry {
  readonly path: string;
  readonly modifiedAt: Date;
  readonly size: number;
}

export interface VaultFileSource {
  readonly vaultName: string;
  readonly listFiles: () => Promise<readonly VaultFileEntry[]>;
  readonly readText: (path: string) => Promise<string>;
}
