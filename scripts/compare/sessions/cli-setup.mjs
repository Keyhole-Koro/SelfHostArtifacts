// A new computer: it is let in, its agents get the MCP server and the skills, and all of that is taken away again.

import { rmSync } from "node:fs";
import { join } from "node:path";
import { Terminal } from "../commands.mjs";
import { PUBLIC } from "../site.mjs";

export default async function setup(open, version) {
  const site = open(PUBLIC);
  const alex = await site.owner("Alex Kim");
  const at = new Terminal(site, version, "new-laptop");
  /** The owner answers the computer that asks to be let in. */
  const answers = (decision) => ({
    meanwhile: [["POST /api/v1/devices/pair", ({ code }) => alex.post(`/pair/${code}`, { decision })]],
  });

  // Nothing is set up yet.
  await at.run("");
  await at.runAll(`
    help
    version
    nothing
    status
    login
    open
    list --nothing
    list --limit
    projects of mine
    --profile "a b" status`);

  // The owner says no, says nothing, cannot be asked, and says yes.
  const login = "login --host pages.example.com";
  await at.run(login, answers("deny"));
  await at.run(`${login} --no-browser`);
  await at.run("login --host localhost:8787"); // where nothing answers
  await at.run(login, { meanwhile: [["POST /api/v1/devices/pair", () => Response.json({}, { status: 502 })]] });
  await at.run(`login --host https://pages.example.com/ --name ${"x".repeat(200)}`);
  await at.run("login --host https://pages.example.com/", {
    ...answers("approve"),
    env: { ARTIFACT_BROWSER: "" },
    opens: "xdg-open",
  });
  await at.runAll(`
    status
    --json status
    open https://pages.example.com/settings
    open https://example.org/
    open --json`);
  await at.run("open /activity --browser firefox", { opens: "firefox" });
  at.says["flatpak info org.chromium.Chromium"] = "Chromium\n";
  await at.run("open /activity --browser chrome", { opens: "flatpak run" });
  await at.run('open /activity --browser "firefox --private-window"', { opens: "firefox" });
  await at.run(`--profile work ${login} --name work`, answers("approve"));
  await at.run("--profile work status");

  // The agents on it: all of them, one whose own command fails, and none.
  at.says = {
    "codex mcp": "Added.\n",
    "codex mcp remove": { err: "No MCP server named artifact.\n", code: 1 },
    "gemini mcp": "",
    "claude mcp": { err: "Not signed in.\n", code: 1 },
  };
  await at.run("setup --host pages.example.com", answers("approve"));
  at.write({
    ".claude/skills/artifact-design/.installed-by-artifact": "",
    ".claude/skills/artifact-publish/SKILL.md": "Somebody else's\n",
    ".agents/skills/selfhost-artifact-design/SKILL.md": "Somebody else's\n",
  });
  rmSync(join(at.home, ".claude/skills/selfhost-artifact-publish/.installed-by-artifact")); // it is theirs now
  at.has("claude", "artifact");
  at.says["claude mcp"] = "Added.\n";
  await at.runAll(`
    setup --skip-login
    setup --skip-login --profile work --agent claude
    setup --skip-login --agent claude,other`);
  at.has();
  await at.runAll(`
    setup --skip-login
    install-skills --agent "claude, codex"`);
  at.has("codex", "claude");
  at.says["codex mcp remove"] = "Removed.\n";
  at.says["claude mcp remove"] = { code: 1 };
  await at.runAll(`
    uninstall --agent claude
    uninstall`);
  at.write({
    ".claude/skills/selfhost-artifact-design/SKILL.md": "Somebody else's\n",
    ".claude/skills/selfhost-artifact-publish/SKILL.md": "Somebody else's\n",
    ".agents/skills/artifact-publish/.installed-by-artifact": "",
  });
  await at.run("install-skills");

  // The owner takes away what they gave.
  const { text } = await alex.get("/settings/devices");
  for (const [path] of text.matchAll(/\/settings\/devices\/\w+\/revoke/g)) await alex.post(path, {});
  await at.run("list");
  for (const config of ['{"host": "pages.example.com"}', "{"]) {
    at.write({ ".config/artifact/default/config.json": config });
    await at.run("status");
  }
  await site.noteTables("at the end");
}
