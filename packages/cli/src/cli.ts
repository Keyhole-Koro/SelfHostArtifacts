import { issueCommand } from "./commands/issue.ts";
import { login, openBrowser, workingPairing } from "./commands/login.ts";
import {
  AGENTS,
  type Agent,
  detectAgents,
  installSkills,
  registerMcp,
  serverName,
  skillDirsFor,
  uninstallSkills,
  unregisterMcp,
} from "./commands/setup.ts";
import { runCommand } from "./commands.ts";
import { ArtifactError, formatError } from "./error.ts";
import { helpAsked, helpFor } from "./help.ts";
import { serveMcp } from "./mcp.ts";
import { loginLink } from "./operations.ts";
import { OPTIONS, parseCommand, parseLine } from "./options.ts";
import { originFor, profileDir } from "./profile.ts";
import { VERSION } from "./version.ts";

function agentsFrom(option: string | undefined, fallback: Agent[]): Agent[] {
  if (!option) return fallback;
  const picked = option.split(",").map((a) => a.trim()) as Agent[];
  for (const a of picked)
    if (!AGENTS.includes(a)) throw new ArtifactError(`Unknown agent "${a}". Use ${AGENTS.join(", ")}.`, "bad_agent");
  return picked;
}

/** Where the command stands among the arguments: options that go for all commands may come before it. */
function commandAt(args: string[]): number {
  let at = 0;
  while (args[at]?.startsWith("--")) at += args[at] === "--profile" ? 2 : 1;
  return at;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const help = helpAsked(args);
  if (help !== undefined) return console.log(help);

  // Issues have options of their own.
  const at = commandAt(args);
  if (args[at] === "issue" || args[at] === "issues") return issueCommand([...args.slice(0, at), ...args.slice(at + 1)]);

  if (await runCommand(parseLine(args, OPTIONS))) return;
  const { values: o, positionals } = parseCommand(args);
  if (o.profile) process.env["ARTIFACT_PROFILE"] = o.profile;
  const [command, ...rest] = positionals;
  const out = (human: string, json: unknown) => console.log(o.json ? JSON.stringify(json, null, 2) : human);

  switch (command) {
    case undefined:
    case "help":
      console.log(helpFor(rest));
      return;

    case "version":
      console.log(VERSION);
      return;

    case "mcp":
      await serveMcp();
      return;

    case "login":
      await login({ host: o.host, name: o.name, browser: !o["no-browser"], browserChoice: o.browser });
      return;

    case "setup": {
      const agents = agentsFrom(o.agent, detectAgents());
      const paired = o["skip-login"] ? undefined : await workingPairing(o.host);
      if (paired) {
        console.log(`✓ already paired with ${originFor(paired.host)} as "${paired.device_name ?? paired.device_id}"`);
        if (o.name && o.name !== paired.device_name)
          console.log(
            "! It keeps that name. `artifact login --name <name>` pairs it again under another one, as a new device that can open nothing in the vault.",
          );
      } else if (!o["skip-login"])
        await login({ host: o.host, name: o.name, browser: !o["no-browser"], browserChoice: o.browser });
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
      for (const dir of skillDirsFor(agents)) {
        const r = installSkills(dir);
        if (r.removedLegacy.length) console.log(`✓ removed old skill names ${r.removedLegacy.join(", ")} from ${dir}`);
        if (r.installed.length) console.log(`✓ skills ${r.installed.join(", ")} → ${dir}`);
        for (const s of r.skipped) console.log(`! ${dir}/${s} exists and was not installed by artifact; left as is`);
      }
      console.log("\nRestart your agents so they pick up the new MCP server and skills.");
      return;
    }

    case "install-skills": {
      for (const dir of skillDirsFor(agentsFrom(o.agent, AGENTS))) {
        const r = installSkills(dir);
        if (r.removedLegacy.length) console.log(`✓ removed old skill names ${r.removedLegacy.join(", ")} from ${dir}`);
        console.log(`✓ ${r.installed.join(", ") || "nothing"} → ${dir}`);
        for (const s of r.skipped) console.log(`! ${dir}/${s} exists and was not installed by artifact; left as is`);
      }
      return;
    }

    case "uninstall": {
      const agents = agentsFrom(o.agent, detectAgents());
      for (const agent of agents) {
        const r = unregisterMcp(agent);
        console.log(r.ok ? `✓ ${agent}: MCP server removed` : `- ${agent}: ${r.output || "not registered"}`);
      }
      for (const dir of skillDirsFor(agentsFrom(o.agent, AGENTS))) {
        const removed = uninstallSkills(dir);
        if (removed.length) console.log(`✓ removed ${removed.join(", ")} from ${dir}`);
      }
      console.log(
        `Your device key is still in ${profileDir()}. Revoke the device in Settings and delete that folder to remove it.`,
      );
      return;
    }

    case "open": {
      const link = await loginLink(rest[0]);
      if (!o["no-browser"]) openBrowser(link, o.browser);
      out(`Opening ${link}\n(works once, for two minutes)`, { url: link });
      return;
    }

    default:
      throw new ArtifactError(`Unknown command "${command}". Run \`artifact help\`.`, "bad_args");
  }
}

main().catch((e: unknown) => {
  console.error(formatError(e));
  process.exit(1);
});
