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

// Reading zod takes longer than all that is ours, and only the MCP server and a set of pages need it: they load it
// themselves. What makes a schema when it is loaded brings zod along, such as some files of @artifact/shared.
const early = readAtStart("dist/cli.js").filter((path) => metafile.inputs[path].imports.some((i) => isZod(i.path)));
if (early.length) throw new Error(`Every command would load zod, because of ${early.join(" and ")}.`);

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

/** What stands in this file of dist/ and in those that it imports before it runs, but for zod itself. */
function readAtStart(output, seen = new Set()) {
  if (seen.has(output)) return [];
  seen.add(output);
  const { inputs, imports } = metafile.outputs[output];
  const needed = imports.filter(({ kind, external }) => kind === "import-statement" && !external);
  const files = [...Object.keys(inputs), ...needed.flatMap(({ path }) => readAtStart(path, seen))];
  return files.filter((path) => !isZod(path));
}

function isZod(path) {
  return path.includes("/node_modules/zod/");
}
