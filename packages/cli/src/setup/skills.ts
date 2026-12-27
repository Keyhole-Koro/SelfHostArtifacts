import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { command } from "../operation.ts";
import { value } from "../options.ts";
import { AGENTS, type AgentCommand, agentsFrom, skillDirsFor } from "./agents.ts";

/** Marks a skill folder as installed by this command, which only ever replaces or removes its own. */
const MARKER = ".installed-by-rolltop";
const isOwn = (skill: string): boolean =>
  [MARKER, ".installed-by-artifact"].some((marker) => existsSync(join(skill, marker)));

/** What our skills were called up to 0.10, and in 0.1.0. Those that are ours go whenever the skills are installed. */
const LEGACY_SKILLS = ["selfhost-artifact-design", "selfhost-artifact-publish", "artifact-design", "artifact-publish"];

function removeOwn(targetDir: string, names: string[]): string[] {
  const own = names.filter((name) => isOwn(join(targetDir, name)));
  for (const name of own) rmSync(join(targetDir, name), { recursive: true, force: true });
  return own;
}

/** The skills shipped with this package (dist/../skills), or the repo's skills/ in development. */
function bundledSkillsDir(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  for (const candidate of [join(here, "..", "skills"), join(here, "..", "..", "..", "..", "skills")])
    if (existsSync(join(candidate, "rolltop-design", "SKILL.md"))) return candidate;
  throw new Error("The bundled skills are missing from this installation.");
}

interface SkillInstall {
  installed: string[];
  /** Somebody else's, with the same name. */
  skipped: string[];
  /** Skills installed under an old name and removed. */
  removedLegacy: string[];
}

export function installSkills(targetDir: string): SkillInstall {
  const source = bundledSkillsDir();
  const result: SkillInstall = { installed: [], skipped: [], removedLegacy: removeOwn(targetDir, LEGACY_SKILLS) };
  mkdirSync(targetDir, { recursive: true });
  for (const skill of readdirSync(source)) {
    const dest = join(targetDir, skill);
    if (existsSync(dest) && !isOwn(dest)) {
      result.skipped.push(skill);
      continue;
    }
    rmSync(dest, { recursive: true, force: true });
    cpSync(join(source, skill), dest, { recursive: true });
    writeFileSync(
      join(dest, MARKER),
      "Installed by `rolltop install-skills`. Reinstalled on update; removed by `rolltop uninstall`.\n",
    );
    result.installed.push(skill);
  }
  return result;
}

/** Installs the skills for these agents and prints what came of it, in `words` for those that are there now. */
export function installSkillsFor(agents: readonly AgentCommand[], words: (installed: string) => string): void {
  for (const dir of skillDirsFor(agents)) {
    const { installed, skipped, removedLegacy } = installSkills(dir);
    if (removedLegacy.length) console.log(`✓ removed old skill names ${removedLegacy.join(", ")} from ${dir}`);
    const now = words(installed.join(", "));
    if (now) console.log(`✓ ${now} → ${dir}`);
    for (const s of skipped) console.log(`! ${dir}/${s} exists and was not installed by rolltop; left as is`);
  }
}

export function uninstallSkills(targetDir: string): string[] {
  if (!existsSync(targetDir)) return [];
  return removeOwn(targetDir, [...readdirSync(bundledSkillsDir()), ...LEGACY_SKILLS]);
}

export const skills = command({
  name: "install-skills",
  help: "  rolltop install-skills            (Re)install the skills",
  options: { agent: value },
  run: async ({ options: { agent } }) => installSkillsFor(agentsFrom(agent, AGENTS), (names) => names || "nothing"),
});
