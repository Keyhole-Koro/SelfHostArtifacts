import { command } from "../operation.ts";
import { flag, value } from "../options.ts";
import { originFor, profileDir } from "../profile.ts";
import { AGENTS, agentsFrom, detectAgents, registerMcp, serverName, skillDirsFor, unregisterMcp } from "./agents.ts";
import { LOGIN_OPTIONS, pair, workingPairing } from "./login.ts";
import { installSkillsFor, uninstallSkills } from "./skills.ts";

export const setup = command({
  name: "setup",
  help: `  artifact setup --host <host>      Log in, register the MCP server with Codex / Gemini CLI / Claude Code, install skills
                                    (--skip-login: only the last two)`,
  options: { ...LOGIN_OPTIONS, "skip-login": flag, agent: value },
  run: async ({ options: o }) => {
    const agents = agentsFrom(o.agent, detectAgents());
    if (!o["skip-login"]) {
      const paired = await workingPairing(o.host);
      if (!paired) await pair(o);
      else {
        console.log(`✓ already paired with ${originFor(paired.host)} as "${paired.device_name ?? paired.device_id}"`);
        if (o.name && o.name !== paired.device_name)
          console.log(
            "! It keeps that name. `artifact login --name <name>` pairs it again under another one, as a new device that can open nothing in the vault.",
          );
      }
    }
    if (agents.length === 0) {
      console.log(
        "\nNo Codex, Gemini CLI or Claude Code found on PATH. Install one and run `artifact setup --skip-login` again.",
      );
      return;
    }
    console.log("");
    for (const agent of agents) {
      const r = registerMcp(agent);
      console.log(
        r.ok
          ? `✓ ${agent}: MCP server "${serverName()}" registered`
          : `✗ ${agent}: could not register the MCP server\n  ${r.output}`,
      );
    }
    installSkillsFor(agents, (names) => names && `skills ${names}`);
    console.log("\nRestart your agents so they pick up the new MCP server and skills.");
  },
});

export const uninstall = command({
  name: "uninstall",
  help: "  artifact uninstall                Remove the MCP registrations and skills",
  options: { agent: value },
  run: async ({ options: { agent: option } }) => {
    for (const agent of agentsFrom(option, detectAgents())) {
      const r = unregisterMcp(agent);
      console.log(r.ok ? `✓ ${agent}: MCP server removed` : `- ${agent}: ${r.output || "not registered"}`);
    }
    for (const dir of skillDirsFor(agentsFrom(option, AGENTS))) {
      const removed = uninstallSkills(dir);
      if (removed.length) console.log(`✓ removed ${removed.join(", ")} from ${dir}`);
    }
    console.log(
      `Your device key is still in ${profileDir()}. Revoke the device in Settings and delete that folder to remove it.`,
    );
  },
});
