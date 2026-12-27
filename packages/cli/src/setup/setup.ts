import { triedLately } from "../moved.ts";
import { command } from "../operation.ts";
import { flag, value } from "../options.ts";
import { originFor, profileDir } from "../profile.ts";
import {
  AGENTS,
  type AgentCommand,
  agentsFrom,
  detectAgents,
  launchCommand,
  registerMcp,
  serverName,
  skillDirsFor,
  unregisterMcp,
} from "./agents.ts";
import { hostOf, LOGIN_OPTIONS, pair, workingPairing } from "./login.ts";
import { installSkillsFor, uninstallSkills } from "./skills.ts";

export const setup = command({
  name: "setup",
  help: `  rolltop setup --host <host>       Log in, register the MCP server with Codex / Gemini CLI / Claude Code, install skills
                                    (--skip-login: only the last two)`,
  options: { ...LOGIN_OPTIONS, "skip-login": flag, agent: value },
  /** Returns the agents that do not have the MCP server now. */
  run: async ({ options: o }): Promise<AgentCommand[]> => {
    const agents = agentsFrom(o.agent, detectAgents());
    const launch = agents.length ? launchCommand() : [];
    if (!o["skip-login"]) {
      const paired = await workingPairing(o.host);
      if (!paired) await pair(o);
      else {
        console.log(`✓ already paired with ${originFor(paired.host)} as "${paired.device_name ?? paired.device_id}"`);
        const asked = o.host && hostOf(o.host);
        if (asked && triedLately(asked))
          console.log(
            `! ${originFor(asked)} does not answer this computer yet. It goes on there by itself as soon as it does.`,
          );
        if (o.name && o.name !== paired.device_name)
          console.log(
            "! It keeps that name. `rolltop login --name <name>` pairs it again under another one, as a new device that can open nothing in the vault.",
          );
      }
    }
    if (agents.length === 0) {
      console.log(
        "\nNo Codex, Gemini CLI or Claude Code found on PATH. Install one and run `rolltop setup --skip-login` again.",
      );
      return [];
    }
    console.log("");
    const without: AgentCommand[] = [];
    for (const agent of agents) {
      const r = await registerMcp(agent, launch);
      if (!r.ok) without.push(agent);
      console.log(
        r.ok
          ? `✓ ${agent}: MCP server "${serverName()}" registered`
          : `✗ ${agent}: could not register the MCP server\n  ${r.output}`,
      );
      if (r.renamed)
        console.log(
          `! It was called "${r.renamed.from}". What you allowed as mcp__${r.renamed.from}__… has to be allowed again as mcp__${r.renamed.to}__…`,
        );
    }
    installSkillsFor(agents, (names) => names && `skills ${names}`);
    console.log("\nRestart your agents so they pick up the new MCP server and skills.");
    return without;
  },
  failed: (without) => without.length > 0,
});

export const uninstall = command({
  name: "uninstall",
  help: "  rolltop uninstall                 Remove the MCP registrations and skills",
  options: { agent: value },
  /** Returns the agents that could not be asked: they may have the MCP server still. */
  run: async ({ options: { agent: option } }): Promise<AgentCommand[]> => {
    const unasked: AgentCommand[] = [];
    for (const agent of agentsFrom(option, detectAgents())) {
      const r = await unregisterMcp(agent);
      if (!r.started) unasked.push(agent);
      console.log(r.ok ? `✓ ${agent}: MCP server removed` : `- ${agent}: ${r.output || "not registered"}`);
    }
    for (const dir of skillDirsFor(agentsFrom(option, AGENTS))) {
      const removed = uninstallSkills(dir);
      if (removed.length) console.log(`✓ removed ${removed.join(", ")} from ${dir}`);
    }
    console.log(
      `Your device key is still in ${profileDir()}. Revoke the device in Settings and delete that folder to remove it.`,
    );
    return unasked;
  },
  failed: (unasked) => unasked.length > 0,
});
