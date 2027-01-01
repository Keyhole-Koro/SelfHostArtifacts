import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

/**
 * The licences of the packages whose code esbuild has put into these outputs (`metafile.outputs`), one after the other.
 * Each asks to go along with its code. Where a package has it in a comment of its files instead, esbuild leaves that in,
 * and it is not told here again. `root` is the folder from which esbuild names the files.
 *
 * @param {import("esbuild").Metafile["outputs"]} outputs
 * @param {string} root
 */
export function licencesIn(outputs, root) {
  const files = Object.values(outputs).flatMap(({ inputs }) => Object.keys(inputs));
  const folders = new Set(files.flatMap((path) => /.*\/node_modules\/(@[^/]+\/)?[^/]+/.exec(path)?.[0] ?? []));
  const isInside = (path) =>
    files.some((file) => file.startsWith(`${path}/`) && readFileSync(resolve(root, file), "utf8").includes("@license"));
  const licences = [...folders].flatMap((path) => {
    const folder = resolve(root, path);
    const { name, version } = JSON.parse(readFileSync(`${folder}/package.json`, "utf8"));
    const file = readdirSync(folder).find((file) => /^licen[cs]e/i.test(file));
    if (!file && isInside(path)) return [];
    if (!file) throw new Error(`${name} is bundled, and has no licence.`);
    return `${name} ${version}\n\n${readFileSync(`${folder}/${file}`, "utf8").trim()}\n`;
  });
  return licences.sort().join(`\n${"-".repeat(80)}\n\n`);
}
