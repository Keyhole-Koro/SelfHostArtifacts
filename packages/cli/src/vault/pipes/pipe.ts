/**
 * A command that stores what it reads from its standard input as a secret where it is needed. A value may be piped into
 * these and nothing else (`artifact vault use --run`, MCP `vault_use`).
 *
 * An agent chooses the command, so all that it may say is written down here: the subcommand, each positional and each
 * flag. Nothing here may print the value or a credential (`gh auth token`, `gcloud secrets versions access`,
 * `--log-http`, `--debug`, `gh secret set --no-store`), read another file in (`--flags-file`, `--env-file`,
 * `gh secret set -f`), or point the tool at another host, account store or configuration (`--host`, `--token`,
 * `--configuration`, `--repo HOST/OWNER/REPO`, `--cwd`). No pattern takes a word that begins with "-", which the tool
 * could read as a flag.
 */
export interface Pipe {
  /** The program, found on the PATH. */
  tool: string;
  /** Its subcommand. */
  words: readonly string[];
  /** The accepted layouts of positionals, told apart by their number. */
  positionals: readonly (readonly Positional[])[];
  flags: readonly Flag[];
  /** Always added after the positionals. */
  fixed?: readonly string[];
  /** Combinations the flags must make; returns what is wrong. */
  check?(has: (flag: string) => boolean, positionals: number): string | undefined;
  /** Refuses a value that would not be stored as it is. */
  checkValue?(value: Uint8Array): void;
  usage: string;
}

export interface Positional {
  hint: string;
  pattern: RegExp;
}

export interface Flag {
  /** Its spellings; the first is the one used to run it. */
  names: readonly string[];
  /** The pattern its value must match; a switch has none. */
  value?: RegExp;
  hint: string;
  /** Accepted but already part of the command (gcloud's --data-file=-), so not added twice. */
  implied?: true;
}

/** The name of an environment variable, as most of them call what they store. */
export const VARIABLE = /^[A-Za-z_][A-Za-z0-9_]{0,199}$/;
