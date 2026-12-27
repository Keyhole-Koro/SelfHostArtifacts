import {
  closeSync,
  constants,
  existsSync,
  fchmodSync,
  fstatSync,
  ftruncateSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { CommandError } from "./error.ts";
import { alone } from "./lock.ts";
import { setting } from "./setting.ts";

/**
 * What the command keeps on this computer is in a folder for each profile, ~/.config/rolltop/<profile>/:
 *   config.json                   the site's host and its other ones, this device's id, and its public key for the vault
 *   config.lock                   there while a command changes that
 *   key.pem                       the device's Ed25519 private key, which signs its requests (0600)
 *   state.json                    which local file was published as which page
 *   state.lock                    there while a command changes that
 *   move-tried.json               when a host that the site has moved to did not take the key yet (moved.ts)
 *   vault-key.json                the device's key for the vault, where there is no keyring (vault/keystore.ts)
 *   vault-key.lock                there while a command looks for that key or makes it (vault/device-key.ts)
 *   vault-known-keys.json         the public keys of others that a collection's key was wrapped for (vault/known-keys.ts)
 *   vault-known-keys.lock         there while a command changes that
 *   vault-plaintext-targets.json  the env files that a person lets the vault write (vault/plaintext.ts)
 */

export interface ProfileConfig {
  host: string;
  /** Where the site was before, or will be: it has named them itself (moved.ts). Their addresses are its own too. */
  other_hosts?: string[];
  device_id?: string;
  device_name?: string;
  /** The vault member id and encryption public key registered for this device (`rolltop vault key`). */
  vault_member_id?: string;
  vault_public_key?: string;
}

export interface PublishedFile {
  id: string;
  url: string;
  /** The version that this computer published last, or read since a publish was refused: what the next one is based on. */
  version: number;
  /** Its last publish was refused, as someone else had saved the page since. */
  refused?: true;
}

interface State {
  files: Record<string, PublishedFile>;
}

/**
 * Up to 0.10 the folder was ~/.config/artifact. A computer that has it keeps it, where it is: an older version of the
 * command, which an agent may still be running, looks for the same keys and notes there.
 */
function configRoot(): string {
  const base = process.env["XDG_CONFIG_HOME"] || join(homedir(), ".config");
  const [now, before] = [join(base, "rolltop"), join(base, "artifact")];
  return !existsSync(now) && existsSync(before) ? before : now;
}

export function profileName(): string {
  return setting("PROFILE") || "default";
}

export function profileDir(profile = profileName()): string {
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(profile))
    throw new CommandError(`Profile names use letters, digits, - and _ only: "${profile}"`, "bad_profile");
  return join(configRoot(), profile);
}

/** What a file here holds; undefined when it is not there. One that is not as this wrote it is an error, which says what `otherwise` can be done. */
export function readJson<T>(path: string, valid: (data: Partial<T>) => boolean, otherwise: string): T | undefined {
  if (!existsSync(path)) return undefined;
  const text = readFileSync(path, "utf8");
  try {
    const data = JSON.parse(text) as T;
    if (valid(data as Partial<T>)) return data;
  } catch {
    // not JSON, or null
  }
  throw new CommandError(`${path} is damaged. Repair it, or ${otherwise}`, "damaged_file");
}

/** Writes through a temporary file so a crash never leaves half a JSON file behind. */
export function writeJson(path: string, value: unknown, mode = 0o600): void {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(value, null, 2) + "\n", { mode });
  renameSync(tmp, path);
}

export const paths = {
  config: () => join(profileDir(), "config.json"),
  key: () => join(profileDir(), "key.pem"),
  state: () => join(profileDir(), "state.json"),
};

export function loadConfig(): ProfileConfig | undefined {
  return readJson<ProfileConfig>(
    paths.config(),
    ({ host, other_hosts: others = [] }) => Array.isArray(others) && [host, ...others].every(hasAddress),
    "delete it and run `rolltop setup --host <host>`, which pairs this computer again, as a new device.",
  );
}

export function saveConfig(config: ProfileConfig): void {
  writeJson(paths.config(), config);
}

/** One command at a time changes the settings. `change` gives them as they are to be, or undefined when they are right. */
export const changeConfig = (change: (config: ProfileConfig) => ProfileConfig | undefined): Promise<void> =>
  alone(join(profileDir(), "config.lock"), () => {
    const config = loadConfig();
    const changed = config && change(config);
    if (changed) saveConfig(changed);
  });

export function loadState(): State {
  return (
    readJson<State>(
      paths.state(),
      (s) => typeof s.files === "object" && s.files !== null,
      "delete it: it only notes which file was published as which page, and `rolltop publish <file> --url <page>` notes that again.",
    ) ?? { files: {} }
  );
}

/** One command at a time changes the notes: each reads all of them, and writes all of them back. */
const changeState = (change: (files: State["files"]) => void): Promise<void> =>
  alone(join(profileDir(), "state.lock"), () => {
    const state = loadState();
    change(state.files);
    writeJson(paths.state(), state);
  });

export const rememberPublish = (localPath: string, published: PublishedFile): Promise<void> =>
  changeState((files) => {
    files[localPath] = published;
  });

/** Notes that a file's publish was refused, as someone else had saved the page since. */
export const rememberRefused = (localPath: string): Promise<void> =>
  changeState((files) => {
    const file = files[localPath];
    if (file) file.refused = true;
  });

/**
 * Notes that a page's latest version was read here. The files whose publish was refused go on top of it now. The
 * others do not: another agent on this computer may have read the page, and whoever holds the file has to hear once
 * that the page holds something that the file does not.
 */
export async function rememberSeen(id: string, version: number): Promise<void> {
  const refused = (files: State["files"]) => Object.values(files).filter((f) => f.id === id && f.refused);
  if (!refused(loadState().files).length) return;
  await changeState((files) => {
    for (const file of refused(files)) {
      file.version = version;
      delete file.refused;
    }
  });
}

/**
 * Forgets which files were published as a page that is gone now. It does no harm when that cannot be noted: the next
 * publish of such a file finds the page gone, and makes a new one.
 */
export const forgetPage = (id: string): Promise<void> =>
  changeState((files) => {
    for (const [path, file] of Object.entries(files)) if (file.id === id) delete files[path];
  }).catch(() => undefined);

/**
 * Writes `contents` to a 0600 file. An existing file is made 0600 before anything goes in: the mode
 * given to open applies only when it creates the file, and fchmod on someone else's file throws first.
 */
export function writePrivateFile(path: string, contents: string | Uint8Array): void {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const fd = openSync(path, constants.O_WRONLY | constants.O_CREAT, 0o600);
  try {
    const isFile = fstatSync(fd).isFile();
    try {
      fchmodSync(fd, 0o600);
    } catch (e) {
      // On macOS a pipe (--out /dev/stdout, >(cmd)) has no mode to change.
      if (isFile || (e as NodeJS.ErrnoException).code !== "EINVAL") throw e;
    }
    // A pipe, FIFO or terminal cannot be truncated either (EINVAL) and has nothing to cut.
    if (isFile) ftruncateSync(fd, 0);
    writeFileSync(fd, contents);
  } finally {
    closeSync(fd);
  }
}

export function originFor(host: string): string {
  const name = host.replace(/:\d+$/, "");
  const local = name === "localhost" || name === "127.0.0.1" || name === "[::1]";
  return `${local ? "http" : "https"}://${host}`;
}

const hasAddress = (host: unknown): boolean => typeof host === "string" && URL.canParse(originFor(host));

/** Whether this is the name of a host, maybe with a port, and nothing else. */
export const isHost = (host: string): boolean => hasAddress(host) && new URL(originFor(host)).host === host;
