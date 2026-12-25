import { realpathSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { ArtifactError } from "../error.ts";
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
    if (!isAgent(name)) throw new ArtifactError(`Unknown agent "${name}". Use ${AGENTS.join(", ")}.`, "bad_agent");
    return name;
  });
}

export function detectAgents(): AgentCommand[] {
  return AGENTS.filter(onPath);
}

/** MCP server name: "artifact", or "artifact-<profile>" for other profiles. */
export function serverName(): string {
  const profile = profileName();
  return profile === "default" ? "artifact" : `artifact-${profile}`;
}

/** The folder of commands that npx, or a project's script, has on the PATH only while it runs. */
const FOR_NOW = /[\\/]node_modules[\\/]\.bin[\\/]/;
/** Where npx, pnpm dlx and bunx keep what they fetch to run it once. */
const FETCHED = /[\\/](_npx|dlx|bunx-[^\\/]+)[\\/]/;

/** How agents are to start the MCP server: `artifact mcp` when that is on the PATH to stay, else node with this script. */
export function launchCommand(): string[] {
  const args = [...(profileName() === "default" ? [] : ["--profile", profileName()]), "mcp"];
  const isInstalled = filesOf("artifact").some((file) => !FOR_NOW.test(file));
  // On Windows it is a .cmd file there, which not every agent can start.
  if (isInstalled && process.platform !== "win32") return ["artifact", ...args];
  const script = realpathSync(process.argv[1]!);
  if (FETCHED.test(script))
    throw new ArtifactError(
      "Your agents will start `artifact` by themselves, so it has to be installed: run `npm i -g @keyhole-koro/artifacts`, then `artifact setup` again. What npx fetches is only there while npx runs.",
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

/** Registers the MCP server with the agent's own command, in the place of an older registration. */
export async function registerMcp(agent: AgentCommand, launch: string[]): Promise<Outcome> {
  const add = () => mcp(agent, "add", ...scope(agent), serverName(), ...(agent === "gemini" ? [] : ["--"]), ...launch);
  const added = await add();
  // Claude Code refuses a name that it has already. Only then the older one is taken out first: it works until then.
  if (added.ok || !(await unregisterMcp(agent)).ok) return added;
  return add();
}

export const unregisterMcp = (agent: AgentCommand): Promise<Outcome> =>
  mcp(agent, "remove", ...scope(agent), serverName());

/** Codex and Gemini CLI both read ~/.agents/skills; Claude Code reads ~/.claude/skills. */
export function skillDirsFor(agents: readonly AgentCommand[]): string[] {
  return [...new Set(agents.map((a) => join(homedir(), a === "claude" ? ".claude" : ".agents", "skills")))];
}
