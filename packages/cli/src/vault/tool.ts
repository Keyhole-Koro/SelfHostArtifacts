import { type ChildProcessWithoutNullStreams, spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { win32 } from "node:path";
import { text } from "node:stream/consumers";
import { ArtifactError } from "../error.ts";

/** The command-line tools that values are given to (gcloud, gh, wrangler, circleci). Each has a login of its own here. */

export interface Ran {
  code: number;
  stdout: string;
  stderr: string;
}

/** Runs a tool. A value goes to it as `input`, on its standard input, and never into `args`, which every process here can read. */
export async function runTool(
  bin: string,
  args: string[],
  { input, cwd }: { input?: Uint8Array; cwd?: string } = {},
): Promise<Ran> {
  const child = start(bin, args, cwd);
  child.stdin.on("error", () => undefined); // it may end without having read all
  child.stdin.end(input);
  try {
    const [stdout, stderr, [code]] = await Promise.all([text(child.stdout), text(child.stderr), once(child, "close")]);
    return { code: code ?? -1, stdout, stderr };
  } catch (e) {
    throw new ArtifactError(`Could not run ${bin}: ${(e as Error).message}`, "command_failed");
  }
}

/** The entry of this name in the list that a tool prints as JSON; nothing when it prints something else, as older ones do. */
export function listed<T extends { name: string }>({ stdout }: Ran, name: string): T | undefined {
  try {
    return (JSON.parse(stdout) as T[]).find((entry) => entry.name === name);
  } catch {
    return undefined;
  }
}

function start(bin: string, args: string[], cwd?: string): ChildProcessWithoutNullStreams {
  if (process.platform !== "win32") return spawn(bin, args, { cwd });
  const it = windowsCommand(bin, args, process.env["PATH"] ?? "", existsSync);
  return spawn(it.command, it.args, { cwd, shell: it.shell });
}

/**
 * What to start on Windows, where gcloud and wrangler are .cmd files. Only cmd.exe runs those, and it is given one line
 * (`shell: true`): each word is in quotation marks, and what cmd.exe would not leave alone even there is refused.
 *
 * Only the folders of the PATH are searched. Windows would look in the current folder first, and a project could have a
 * gcloud.cmd of its own there.
 */
export function windowsCommand(
  bin: string,
  args: string[],
  path: string,
  exists: (file: string) => boolean,
): { command: string; args: string[]; shell: boolean } {
  const names = /\.(com|exe|bat|cmd)$/i.test(bin) ? [bin] : [".com", ".exe", ".bat", ".cmd"].map((end) => bin + end);
  const folders = /[\\/]/.test(bin) ? [""] : path.replaceAll('"', "").split(";").filter(win32.isAbsolute);
  const file = folders.flatMap((folder) => names.map((name) => win32.join(folder, name))).find(exists);
  if (!file) throw new ArtifactError(`Could not run ${bin}: it is in no folder of the PATH.`, "command_failed");
  if (!/\.(bat|cmd)$/i.test(file)) return { command: file, args, shell: false };
  const words = [file, ...args];
  const unsafe = words.find((word) => /["%!\r\n]/.test(word));
  if (unsafe !== undefined)
    throw new ArtifactError(
      `Could not run ${bin}: it is a batch file on this computer, and those cannot be given ${JSON.stringify(unsafe)} (it has a quotation mark, a % or a ! in it, or a line break).`,
      "command_failed",
    );
  // The tool takes \" for a quotation mark in a word, so a backslash at the end of one is doubled.
  return { command: words.map((word) => `"${word.replace(/\\+$/, "$&$&")}"`).join(" "), args: [], shell: true };
}
