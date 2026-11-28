export const REDACTED_MARKER = "[redacted]";

const SECRET_FILE_PATTERNS: readonly RegExp[] = [
  /^\.env/i,
  /\.pem$/i,
  /\.key$/i,
  /^id_(rsa|dsa|ecdsa|ed25519)/i,
  /credentials/i,
  /\.p12$/i,
  /\.pfx$/i,
  /\.keystore$/i,
  /\.jks$/i,
];

export const SECRET_FILE_PATHSPECS: readonly string[] = [
  ":(exclude,glob)**/.env*",
  ":(exclude,glob)**/*.pem",
  ":(exclude,glob)**/*.key",
  ":(exclude,glob)**/id_rsa*",
  ":(exclude,glob)**/id_dsa*",
  ":(exclude,glob)**/id_ecdsa*",
  ":(exclude,glob)**/id_ed25519*",
  ":(exclude,glob,icase)**/*credentials*",
  ":(exclude,glob)**/*.p12",
  ":(exclude,glob)**/*.pfx",
  ":(exclude,glob)**/*.keystore",
  ":(exclude,glob)**/*.jks",
];

const CONFIG_FILE_PATTERN =
  /(\.(json|ya?ml|toml|ini|cfg|conf|config|properties|tf|tfvars|xml|plist|npmrc|yarnrc|pypirc|netrc|sh|bash|zsh|ps1|env)$)|(^\.[a-z]+rc$)|(^dockerfile)|(^docker-compose)/i;

const TOKEN_PATTERNS: readonly RegExp[] = [
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY( BLOCK)?-----[\s\S]*?(-----END [A-Z0-9 ]*PRIVATE KEY( BLOCK)?-----|$)/g,
  /\bsk-(ant-|proj-|live-|test-)?[A-Za-z0-9_-]{16,}/g,
  /\b(sk|rk|pk)_(live|test)_[A-Za-z0-9]{16,}/g,
  /\b(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}/g,
  /\bglpat-[A-Za-z0-9_-]{20,}/g,
  /\b(AKIA|ASIA)[0-9A-Z]{16}\b/g,
  /\bxox[abposr]-[A-Za-z0-9-]{10,}/g,
  /\bAIza[0-9A-Za-z_-]{35}\b/g,
  /\bnpm_[A-Za-z0-9]{36}\b/g,
  /\bey[A-Za-z0-9_-]{10,}\.ey[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g,
];

const ASSIGNED_VALUE_PATTERN = /(=\s*["']?)([A-Za-z0-9+/_\-.~]{24,})(["']?)/g;

const MINIMUM_SECRET_ENTROPY_BITS = 3.5;

export class SecretFilter {
  /**
   * Decides whether a file looks like it holds secrets, so its contents are never read: .env files, keys and
   * certificates, SSH keys, anything with "credentials" in its name, key stores, and anything inside .git.
   * @param relativePath The file's path inside the repository, with either kind of slash.
   * @returns True when the file must not be read.
   */
  isSecretPath(relativePath: string): boolean {
    const segments = relativePath.split(/[\\/]+/).filter((segment) => segment !== "");
    const fileName = segments.at(-1) ?? "";
    return segments.some((segment) => segment.toLowerCase() === ".git") ||
      SECRET_FILE_PATTERNS.some((pattern) => pattern.test(fileName));
  }

  /**
   * Decides whether a file is a configuration file, where long random values after "=" are probably secrets.
   * @param relativePath The file's path inside the repository.
   * @returns True for configuration-looking files.
   */
  isConfigPath(relativePath: string): boolean {
    return CONFIG_FILE_PATTERN.test(relativePath.split(/[\\/]+/).at(-1) ?? "");
  }

  /**
   * Replaces anything that looks like an API key, token or private key with [redacted]. When the text may come from
   * configuration, long random-looking values after "=" are replaced too.
   * @param text The tool result about to be sent.
   * @param mayContainConfiguration Whether the text is, or may include, a configuration file.
   * @returns The text with secrets replaced.
   */
  redact(text: string, mayContainConfiguration: boolean): string {
    const withoutTokens = TOKEN_PATTERNS.reduce(
      (redactedText, pattern) => redactedText.replace(pattern, REDACTED_MARKER),
      text,
    );
    return mayContainConfiguration
      ? withoutTokens.replace(ASSIGNED_VALUE_PATTERN, (match, before: string, value: string, after: string) =>
          looksRandom(value) ? `${before}${REDACTED_MARKER}${after}` : match,
        )
      : withoutTokens;
  }
}

/**
 * Decides whether a value looks like a generated secret rather than a word, a path or a version: it mixes letters and
 * digits and its characters are spread out (high Shannon entropy).
 * @param value The value after "=".
 * @returns True when it looks random.
 */
export function looksRandom(value: string): boolean {
  const hasLetter = /[A-Za-z]/.test(value);
  const hasDigit = /\d/.test(value);
  return hasLetter && hasDigit && shannonEntropy(value) >= MINIMUM_SECRET_ENTROPY_BITS;
}

/**
 * Measures how spread out the characters of a text are, in bits per character.
 * @param text The text to measure.
 * @returns The Shannon entropy; 0 for an empty text.
 */
export function shannonEntropy(text: string): number {
  const counts = [...text].reduce<Map<string, number>>(
    (tally, character) => tally.set(character, (tally.get(character) ?? 0) + 1),
    new Map(),
  );
  return [...counts.values()]
    .map((count) => count / text.length)
    .reduce((entropy, share) => entropy - share * Math.log2(share), 0);
}
