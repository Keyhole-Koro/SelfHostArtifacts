import { realpathSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { CommandError } from "../error.ts";
import { profileName } from "../profile.ts";
import { filesOf, onPath, runProgram } from "../program.ts";

/** The agents on this computer that are given the MCP server and the skills, by the names of their commands. */
export const AGENTS = ["codex", "gemini", "claude"] as const;
export type AgentCommand = (typeof AGENTS)[number];

const isAgent = (name: string): name is AgentCommand => (AGENTS as readonly string[]).includes(name);

/** The agents that --agent names, or these when it is not there. */
export function agentsFrom(option: string | undefined, others: readonly AgentCommand[]): readonly AgentCommand[] {
  if (!option) return others;
  return option.split(",").map((given) => {
    const name = given.trim();
    if (!isAgent(name)) throw new CommandError(`Unknown agent "${name}". Use ${AGENTS.join(", ")}.`, "bad_agent");
    return name;
  });
}

export function detectAgents(): AgentCommand[] {
  return AGENTS.filter(onPath);
}

/** The name of the MCP server: "codesk", or "codesk-<profile>" for other profiles. */
export const serverName = (): string => nameIn("codesk");
/** What an agent knew it by up to 0.10. */
const oldServerName = (): string => nameIn("artifact");

const nameIn = (name: string): string => (profileName() === "default" ? name : `${name}-${profileName()}`);

/** The folder of commands that npx, or a project's script, has on the PATH only while it runs. */
const FOR_NOW = /[\\/]node_modules[\\/]\.bin[\\/]/;
/** Where npx, pnpm dlx and bunx keep what they fetch to run it once. */
const FETCHED = /[\\/](_npx|dlx|bunx-[^\\/]+)[\\/]/;

/**
 * How agents are to start the MCP server: `codesk mcp` when that is on the PATH to stay, else node with this script.
 * There are other programs called `codesk`. Where one of them is found first, it is `artifact mcp`, our other name.
 */
export function launchCommand(): string[] {
  const args = [...(profileName() === "default" ? [] : ["--profile", profileName()]), "mcp"];
  const script = realpathSync(process.argv[1]!);
  const installed = (name: string) => filesOf(name).find((file) => !FOR_NOW.test(file));
  const names = ["codesk", "artifact"].filter(installed);
  // The script that runs, by a link; what starts it in another way cannot be told from another program.
  const own = names.find((name) => realpathSync(installed(name)!) === script);
  // On Windows it is a .cmd file there, which not every agent can start.
  if (names.includes("codesk") && process.platform !== "win32") return [own ?? "codesk", ...args];
  if (FETCHED.test(script))
    throw new CommandError(
      "Your agents will start `codesk` by themselves, so it has to be installed: run `npm i -g @keyhole-koro/codesk`, then `codesk setup` again. What npx fetches is only there while npx runs.",
      "not_installed",
    );
  return [process.execPath, script, ...args];
}

interface Outcome {
  ok: boolean;
  /** What the agent's command printed, or why it could not be started. */
  output: string;
  started: boolean;
}

async function mcp(agent: AgentCommand, ...args: string[]): Promise<Outcome> {
  try {
    const { code, stdout, stderr } = await runProgram(agent, ["mcp", ...args]);
    return { ok: code === 0, output: `${stdout}${stderr}`.trim(), started: true };
  } catch (e) {
    return { ok: false, output: (e as Error).message, started: false };
  }
}

/** Codex has one place for its servers; for the others, all projects of this user are named. */
const scope = (agent: AgentCommand) => (agent === "codex" ? [] : ["--scope", "user"]);

/**
 * Registers the MCP server with the agent's own command, in the place of an older registration. `renamed` is there when
 * that had the old name: Claude Code has the permissions of tools under the name of their server, so they do not count now.
 */
export async function registerMcp(
  agent: AgentCommand,
  launch: string[],
): Promise<Outcome & { renamed?: { from: string; to: string } }> {
  const added = await addMcp(agent, launch);
  if (!added.ok) return added;
  const { ok: hadOne } = await removeMcp(agent, oldServerName());
  // Codex says the same whether it had one or not, and keeps no permissions by name.
  return hadOne && agent === "claude" ? { ...added, renamed: { from: oldServerName(), to: serverName() } } : added;
}

async function addMcp(agent: AgentCommand, launch: string[]): Promise<Outcome> {
  const add = () => mcp(agent, "add", ...scope(agent), serverName(), ...(agent === "gemini" ? [] : ["--"]), ...launch);
  const added = await add();
  // Claude Code refuses a name that it has already. Only then the older one is taken out first: it works until then.
  if (added.ok || !(await removeMcp(agent, serverName())).ok) return added;
  return add();
}

const removeMcp = (agent: AgentCommand, name: string) => mcp(agent, "remove", ...scope(agent), name);

/** Takes the MCP server away under both names. What it says is about the one that was there. */
export async function unregisterMcp(agent: AgentCommand): Promise<Outcome> {
  const old = await removeMcp(agent, oldServerName());
  const now = await removeMcp(agent, serverName());
  return old.ok ? old : now;
}

/** Codex and Gemini CLI both read ~/.agents/skills; Claude Code reads ~/.claude/skills. */
export function skillDirsFor(agents: readonly AgentCommand[]): string[] {
  return [...new Set(agents.map((a) => join(homedir(), a === "claude" ? ".claude" : ".agents", "skills")))];
}
