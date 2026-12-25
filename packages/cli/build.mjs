// Makes what npm gets: the command with all that it needs but the keyring in dist/, and the skills beside it.

import { cpSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { build } from "esbuild";

const { version } = JSON.parse(readFileSync("package.json", "utf8"));

rmSync("dist", { recursive: true, force: true });
const { metafile } = await build({
  entryPoints: ["src/cli.ts"],
  outdir: "dist",
  bundle: true,
  // The MCP server gets a file of its own, so that no other command reads it.
  splitting: true,
  platform: "node",
  format: "esm",
  target: "node22",
  // It brings a program for each system along. npm may leave it out, and the vault's key is then kept in a file.
  external: ["@napi-rs/keyring"],
  define: { __ARTIFACT_VERSION__: JSON.stringify(version) },
  metafile: true,
});
const bundled = Object.values(metafile.outputs).flatMap((file) => Object.keys(file.inputs));
writeFileSync("dist/LICENSES.txt", licencesOf(bundled));

rmSync("skills", { recursive: true, force: true });
cpSync("../../skills", "skills", { recursive: true });
cpSync("../../LICENSE", "LICENSE");

/** The licences of the packages that these files are from. Each asks to go along with its code. */
function licencesOf(files) {
  const folders = new Set(files.flatMap((path) => /.*\/node_modules\/(@[^/]+\/)?[^/]+/.exec(path)?.[0] ?? []));
  const licences = [...folders].map((folder) => {
    const { name, version } = JSON.parse(readFileSync(`${folder}/package.json`, "utf8"));
    const file = readdirSync(folder).find((file) => /^licen[cs]e/i.test(file));
    if (!file) throw new Error(`${name} is bundled, and has no licence.`);
    return `${name} ${version}\n\n${readFileSync(`${folder}/${file}`, "utf8").trim()}\n`;
  });
  return `The command has code of these packages in it.\n\n${licences.sort().join(`\n${"-".repeat(80)}\n\n`)}`;
}
