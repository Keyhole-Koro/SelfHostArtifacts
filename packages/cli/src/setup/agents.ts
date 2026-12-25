import { spawnSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { ArtifactError } from "../error.ts";
import { profileName } from "../profile.ts";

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

function onPath(command: string): boolean {
  const probe =
    process.platform === "win32" ? spawnSync("where", [command]) : spawnSync("sh", ["-c", `command -v ${command}`]);
  return probe.status === 0;
}

export function detectAgents(): AgentCommand[] {
  return AGENTS.filter(onPath);
}

/** MCP server name: "artifact", or "artifact-<profile>" for other profiles. */
export function serverName(): string {
  const profile = profileName();
  return profile === "default" ? "artifact" : `artifact-${profile}`;
}

/** How agents should start this CLI: `artifact mcp` when it is on PATH, else node + this script. */
function launchCommand(): string[] {
  const profileArgs = profileName() === "default" ? [] : ["--profile", profileName()];
  if (onPath("artifact")) return ["artifact", ...profileArgs, "mcp"];
  return [process.execPath, realpathSync(process.argv[1]!), ...profileArgs, "mcp"];
}

interface Outcome {
  ok: boolean;
  /** What the agent's command printed. */
  output: string;
}

function mcp(agent: AgentCommand, ...args: string[]): Outcome {
  const r = spawnSync(agent, ["mcp", ...args], { encoding: "utf8" });
  return { ok: r.status === 0, output: `${r.stdout ?? ""}${r.stderr ?? ""}`.trim() };
}

/** Codex has one place for its servers; for the others, all projects of this user are named. */
const scope = (agent: AgentCommand) => (agent === "codex" ? [] : ["--scope", "user"]);

/** Registers the MCP server with the agent's own command, replacing an older registration. */
export function registerMcp(agent: AgentCommand): Outcome {
  const launch = launchCommand();
  unregisterMcp(agent);
  return mcp(agent, "add", ...scope(agent), serverName(), ...(agent === "gemini" ? [] : ["--"]), ...launch);
}

export function unregisterMcp(agent: AgentCommand): Outcome {
  return mcp(agent, "remove", ...scope(agent), serverName());
}

/** Codex and Gemini CLI both read ~/.agents/skills; Claude Code reads ~/.claude/skills. */
export function skillDirsFor(agents: readonly AgentCommand[]): string[] {
  return [...new Set(agents.map((a) => join(homedir(), a === "claude" ? ".claude" : ".agents", "skills")))];
}
