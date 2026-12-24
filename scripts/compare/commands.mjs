// A computer with one version's command line on it. Each command runs in a process of its own, in a home folder that is
// thrown away, and reaches only the session: its site, what the session says for other servers, and programs that pose as
// gh, gcloud and the like. All that a command does is noted: what it prints, asks for, starts and writes.

import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { STATUS_CODES } from "node:http";
import { dirname, join, relative } from "node:path";
import { createInterface } from "node:readline";
import { clock, shuffle } from "./fixed.mjs";
import { json, lines, sha256 } from "./notes.mjs";
import { MINUTE, SECOND } from "./site.mjs";

/** The programs that something poses as. git and what a shell needs are the real ones. */
const POSED = ["gh", "gcloud", "wrangler", "linear", "codex", "gemini", "claude", "xdg-open", "firefox", "flatpak"];
const REAL = ["git", "sh", "cat"];
/** Commands that have others below them, and how many words those are. */
const DEEP = { issue: 2, "issue import": 3, secret: 2, vault: 2, "vault target": 3 };

export class Terminal {
  /** What gh and the others say: { "gh repo view": what it prints, or { out, err, code } }. Of several the last counts. */
  says = {};
  /** What a server other than the site answers, if there is one: (request, body) => Response. */
  elsewhere;
  /** Where the commands run: in the home folder, until there is a repository. */
  folder;
  home;
  #notes;
  #cli;
  #root;
  #count = 0;
  /** The requests of the command at hand, as they are noted. */
  #seen = [];
  /** They are answered one after the other. */
  #queue = Promise.resolve();
  #meanwhile = [];

  constructor(site, { folder, notes }, name) {
    this.site = site;
    this.name = name;
    this.#notes = notes;
    this.#cli = join(folder, "cli/dist/cli.mjs");
    this.#root = mkdtempSync(join(folder, `${name}-`));
    for (const part of ["home/tmp", "bin", "programs"]) mkdirSync(join(this.#root, part), { recursive: true });
    for (const name of REAL)
      symlinkSync(execFileSync("which", [name], { encoding: "utf8" }).trim(), join(this.#root, "bin", name));
    this.has(...POSED);
    this.home = this.folder = join(this.#root, "home");
    notes.callIt("<node>", process.execPath);
    notes.callIt("<the package>", join(folder, "cli"));
    notes.callIt("<this computer>", this.#root);
    notes.callIt("~", this.home);
  }

  // --- What is on this computer ---

  /** Of the programs that something poses as, only these are here. */
  has(...programs) {
    for (const name of [...POSED, "artifact"]) {
      const file = join(this.#root, "bin", name);
      rmSync(file, { force: true });
      if (!programs.includes(name)) continue;
      const words = [process.execPath, join(import.meta.dirname, "program.mjs"), join(this.#root, "programs"), name];
      writeFileSync(file, `#!/bin/sh\nexec ${words.map((word) => `"${word}"`).join(" ")} "$@"\n`);
      chmodSync(file, 0o755);
    }
  }

  /** Writes files, whose paths begin at the home folder. */
  write(files) {
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(this.home, path)), { recursive: true });
      writeFileSync(join(this.home, path), text);
    }
  }

  /** Makes a repository, on a branch, and works in it from now on. */
  repository(name, branch = "main", remote = `git@github.com:my-org/${name}.git`) {
    this.folder = join(this.home, name);
    mkdirSync(this.folder, { recursive: true });
    this.git("init", "-b", branch);
    if (remote) this.git("remote", "add", "origin", remote);
  }

  git(...args) {
    execFileSync("git", ["-C", this.folder, ...args], { stdio: "ignore", env: this.#settings() });
  }

  #settings(more) {
    return {
      HOME: this.home,
      PATH: join(this.#root, "bin"),
      TMPDIR: join(this.home, "tmp"),
      TZ: "UTC",
      LANG: "C.UTF-8",
      GIT_CONFIG_NOSYSTEM: "1",
      ARTIFACT_KEYRING: "file",
      ARTIFACT_BROWSER: "none",
      NODE_COMPILE_CACHE: join(dirname(this.#cli), "cache"),
      ...more,
    };
  }

  // --- Commands ---

  /** Runs these commands, one on each line. */
  async runAll(commands) {
    for (const line of commands.trim().split("\n")) await this.run(line.trim());
  }

  /**
   * Runs a command, and notes all of it. Words with spaces stand in double quotes. `input` is piped into it. `opens` is
   * a program that it starts and does not wait for. `meanwhile` says what others do while it runs, one after the other:
   * [["POST /api/v1/devices/pair", (answer) => …]] is done once that request has its answer, before the command knows it.
   * If it gives a Response, the command gets that instead: Response.error() is a connection that breaks.
   */
  async run(line, { input = "", env = {}, meanwhile = [], opens } = {}) {
    if (line.includes("undefined"))
      throw new Error(`An answer before this one lacks what is needed for: artifact ${line}`);
    const words = wordsOf(line);
    const { child, note } = await this.#start(words, env, meanwhile);
    const said = [text(child.stdout), text(child.stderr)];
    child.stdin.on("error", () => {}); // it did not want to hear all of it
    child.stdin.end(input);
    const [code] = await once(child, "close");
    if (opens) await this.#until(() => this.#asked().some(({ asked }) => asked.startsWith(opens)));
    const [out, err] = await Promise.all(said);
    const command = commandOf(words);
    if (code === 0) this.#notes.reached.add(command);
    const before = Object.entries(env)
      .map(([name, value]) => `${name}="${value}" `)
      .join("");
    const about = `${this.name}:${this.folder}$ ${before}artifact ${line}${input && " < …"}`;
    await note(command, about, [`exit ${code}`, out, err && `--- errors\n${err}`]);
    return { code, out, err, json: parsed(out) };
  }

  /** Lets the owner allow this computer to publish. */
  async pair(owner) {
    const { host } = new URL(this.site.origin);
    const allow = ({ code }) => owner.post(`/pair/${code}`, { decision: "approve" });
    await this.run(`login --host ${host} --name ${this.name}`, { meanwhile: [["POST /api/v1/devices/pair", allow]] });
  }

  /** Starts a process of the command line. `note` writes down what it has done until then. */
  async #start(words, env, meanwhile) {
    const seed = `${this.name} ${++this.#count}`; // the words may have a path in them, which is another one in each run
    const note = this.#watch();
    this.#meanwhile = [...meanwhile];
    const args = [
      "--disable-warning=ExperimentalWarning",
      "--import",
      join(import.meta.dirname, "inside.mjs"),
      this.#cli,
      ...words,
    ];
    const child = spawn(process.execPath, args, {
      cwd: this.folder,
      env: this.#settings({ ...env, COMPARE_NOW: `${clock.now}`, COMPARE_SEED: seed }),
      stdio: ["pipe", "pipe", "pipe", "ipc"],
    });
    child.on("message", (message) => {
      if (message.id) this.#queue = this.#queue.then(() => this.#answer(child, message));
    });
    return { child, note, seed };
  }

  /** Answers a request of a command: as the site, as another server, or not at all. */
  async #answer(child, { id, now, method, url, headers, body }) {
    clock.now = now;
    const sent = Buffer.from(body, "base64");
    shuffle(`${this.name} ${method} ${url} ${now}`);
    const length = method === "GET" ? [] : [["content-length", `${sent.length}`]]; // which the real fetch adds
    const request = new Request(url, { method, headers: [...headers, ...length], body: sent.length ? sent : null });
    const here = request.url.startsWith(`${this.site.origin}/`);
    let answer = here ? await this.site.fetch(request) : await this.elsewhere?.(request, sent);
    const [expected, act] = this.#meanwhile[0] ?? [];
    if (expected && `${method} ${new URL(url).pathname}`.startsWith(expected)) {
      this.#meanwhile.shift();
      const instead = await act(parsed(await answer?.clone().text()));
      if (instead instanceof Response) answer = instead.type === "error" ? undefined : instead;
    }
    const bytes = answer && Buffer.from(await answer.arrayBuffer());
    clock.now += SECOND;
    const { status } = answer ?? {};
    const back = answer && {
      status,
      statusText: STATUS_CODES[status],
      headers: [...answer.headers],
      body: bytes.toString("base64"),
    };
    if (child.connected) child.send({ id, now: clock.now, answer: back }, () => {}); // it may be gone by now

    const asked = `${method} ${url} → ${status ?? "cannot be reached"}`;
    const about = headers.map(([name, value]) => `  ${name}: ${told(value, sent)}`);
    const all = [...about, lines(request.headers.get("content-type") ?? "", sent)].filter(Boolean).join("\n");
    // Whoever waits asks the same again and again.
    const last = this.#seen.at(-1);
    if (last?.asked === asked && last.all === all) last.times++;
    else this.#seen.push({ asked, all, times: 1 });
  }

  // --- What a command leaves behind ---

  /**
   * From now on all that is asked for, started and written belongs to the next note, which the function that comes back
   * writes. It also has a minute of its own, so that a command that takes longer does not move the time of those after it.
   */
  #watch() {
    clock.now = Math.floor(clock.now / MINUTE + 1) * MINUTE;
    const [seen, before] = [[], this.#files()];
    this.#seen = seen;
    writeFileSync(join(this.#root, "programs/says.json"), JSON.stringify(this.says));
    return async (group, about, parts) => {
      await this.#queue;
      const told = parts.filter(Boolean);
      for (const { asked, all, times } of seen)
        told.push(`--- ${asked}${times > 1 ? ` (${times} times)` : ""}\n${all}`);
      for (const { asked, at, input } of this.#asked()) {
        const where = relative(realpathSync(this.folder), at);
        told.push(`--- starts ${asked}${where && ` (in ${where})`}${input && `\n${json(input)}`}`);
      }
      rmSync(join(this.#root, "programs/asked"), { force: true });
      const after = this.#files();
      // The last six letters of a temporary folder fall by chance.
      for (const name of readdirSync(join(this.home, "tmp")))
        this.#notes.callIt(`~/tmp/${name.slice(0, -6)}…`, join(this.home, "tmp", name));
      for (const [path, { mode, bytes }] of after) {
        const old = before.get(path);
        if (old?.mode === mode && old.bytes.equals(bytes)) continue;
        const isText = bytes.length < 100_000 && !bytes.includes(0);
        const what = isText ? bytes : `(${bytes.length} bytes, sha256 ${sha256(bytes)})`;
        told.push(`--- ${old ? "changes" : "writes"} ${path} (${mode})\n${what}`);
      }
      for (const path of before.keys()) if (!after.has(path)) told.push(`--- removes ${path}`);
      // Where in its code an error arose is nothing that anybody relies on.
      this.#notes.add(group, about, told.join("\n").replace(/^ +at .*\n?/gm, ""));
    };
  }

  /** What the programs that something poses as were asked for. No command waits for a browser, so those come last. */
  #asked() {
    const file = join(this.#root, "programs/asked");
    // What comes after the last line break is not complete yet.
    const written = existsSync(file) ? readFileSync(file, "utf8").split("\n").slice(0, -1) : [];
    const all = written.map((line) => JSON.parse(line));
    const isBrowser = ({ asked }) => /^(xdg-open|firefox|flatpak run) /.test(asked);
    return [...all.filter((it) => !isBrowser(it)), ...all.filter(isBrowser)];
  }

  async #until(holds) {
    for (let n = 0; !holds(); n++) {
      if (n > 800) throw new Error("A program that the command should start has not been started");
      await new Promise((done) => setTimeout(done, 25));
    }
  }

  /** Every file in the home folder with what is in it. */
  #files() {
    const files = new Map();
    for (const entry of readdirSync(this.home, { recursive: true, withFileTypes: true })) {
      const path = join(entry.parentPath, entry.name);
      if (!entry.isFile() || path.includes("/.git/")) continue;
      files.set(path, { mode: (statSync(path).mode & 0o777).toString(8), bytes: readFileSync(path) });
    }
    return new Map([...files].sort());
  }

  // --- The MCP server ---

  /** Starts the MCP server as an agent does, and notes what it says of its tools, unless that is known. */
  async mcp() {
    const { child, note, seed } = await this.#start(["mcp"], {}, []);
    const [answers, errors] = [createInterface({ input: child.stdout })[Symbol.asyncIterator](), text(child.stderr)];
    const about = (what) => `${this.name}:${this.folder} an agent: ${what}`;
    let id = 0;
    const send = (message) => child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
    const ask = async (method, params) => {
      send({ id: ++id, method, params });
      for (;;) {
        const { value, done } = await answers.next();
        if (done) throw new Error(`The MCP server has ended: ${await errors}`);
        const answer = JSON.parse(value);
        if (answer.id === id) return answer;
      }
    };
    const hello = await ask("initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "compare", version: "1" },
    });
    send({ method: "notifications/initialized" });
    const { result } = await ask("tools/list", {});
    this.#notes.reached.add("artifact mcp");
    await note("artifact mcp", about("initialize"), [JSON.stringify(hello, null, 2)]);
    for (const tool of result.tools) {
      if (this.#notes.there.has(`tool ${tool.name}`)) continue;
      this.#notes.there.add(`tool ${tool.name}`);
      this.#notes.add(`tool ${tool.name}`, about("tools/list"), JSON.stringify(tool, null, 2));
    }
    return {
      /** Calls a tool, and notes all that it does. Gives the text of its answer. `meanwhile` is as for a command. */
      call: async (tool, given = {}, meanwhile = []) => {
        const note = this.#watch();
        this.#meanwhile = [...meanwhile];
        child.send({ now: clock.now, seed: `${seed} ${id}` });
        await once(child, "message"); // it has heard what time it is
        const { result, error } = await ask("tools/call", { name: tool, arguments: given });
        if (result && !result.isError) this.#notes.reached.add(`tool ${tool}`);
        const said = result?.content.map((part) => part.text ?? JSON.stringify(part)).join("\n");
        const how = result?.isError ? "refuses" : "answers";
        await note(`tool ${tool}`, about(`${tool} ${JSON.stringify(given)}`), [how, said ?? JSON.stringify(error)]);
        return said;
      },
      /** Goes away. The server ends then. */
      close: async () => {
        const note = this.#watch();
        child.stdin.end();
        const [code] = await once(child, "close");
        await note("artifact mcp", about("goes away"), [`exit ${code}`, await errors]);
      },
    };
  }
}

/** The words of a line, as a shell reads them. */
const wordsOf = (line) =>
  (line.match(/"(?:\\.|[^"\\])*"|\S+/g) ?? []).map((word) => (word.startsWith('"') ? JSON.parse(word) : word));

/** The command that the words begin with: "artifact vault target add" of vault target add prod KEY … */
function commandOf(words) {
  let at = 0;
  while (words[at]?.startsWith("--")) at += words[at] === "--profile" ? 2 : 1;
  let command = "";
  for (const word of words.slice(at)) {
    const complete = command && command.split(" ").length >= (DEEP[command] ?? 1);
    if (complete || !/^[a-z][a-z-]*$/.test(word)) break;
    command = `${command} ${word}`.trim();
  }
  return `artifact ${command}`.trim();
}

/** The commands that a version says it has: the lines of its help that begin with one. */
export function commandsIn(help) {
  const found = new Set();
  for (const [, line] of help.matchAll(/^ {2}(artifact .*)$/gm)) {
    const words = /^artifact(?: [a-z][a-z|-]*(?![\w=<]))*/.exec(line)[0].split(" ");
    for (const last of words.pop().split("|")) found.add([...words, last].join(" "));
  }
  return [...found];
}

/** What a header says, without what is another in each request: when it was signed, and what the body is hashed to. */
function told(value, body) {
  if (value === sha256(body)) return "(the hash of the body)";
  return value.replace(/^(Artifact-Sig key=\w+),ts=\d+,nonce=[\w-]{24},sig=[\w-]{86}$/, "$1 (signed)");
}

async function text(stream) {
  let all = "";
  for await (const part of stream.setEncoding("utf8")) all += part;
  return all;
}

function parsed(text) {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
