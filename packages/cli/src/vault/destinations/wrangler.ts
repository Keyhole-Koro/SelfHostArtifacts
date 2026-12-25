import { readFileSync } from "node:fs";
import { devNull } from "node:os";
import { resolve } from "node:path";
import { formatVaultTarget, type VaultTargetSpec } from "@artifact/shared";
import { ArtifactError } from "../../error.ts";
import { runProgram } from "../../program.ts";
import { toolFailed } from "../printed.ts";
import { valueAsText } from "../value.ts";
import { cutBy, type Destination, listed } from "./destination.ts";

/**
 * A secret of a Cloudflare Worker, through wrangler, which deploys the Worker again with it. Whether one of that name
 * is there is all that can be known.
 */

/**
 * JSON as wrangler reads it, with comments and commas at the end of a list, made plain. Strings are matched first, so
 * that nothing in them is taken for either.
 */
const plainJson = (text: string) =>
  text
    .replace(/"(?:\\.|[^"\\])*"|\/\/.*|\/\*[\s\S]*?\*\//g, (found) => (found.startsWith('"') ? found : ""))
    .replace(/"(?:\\.|[^"\\])*"|,(?=\s*[}\]])/g, (found) => (found === "," ? "" : found));

/**
 * The Worker that a configuration is for: the name at its top. Nothing when it has none or cannot be read, which
 * wrangler tells better.
 */
function workerIn(config: string): string | undefined {
  try {
    const text = readFileSync(config, "utf8");
    if (config.endsWith(".toml")) {
      const [beforeTables] = text.split(/^\s*\[/m);
      return /^\s*name\s*=\s*(["'])(.*?)\1/m.exec(beforeTables!)?.[2];
    }
    const { name } = JSON.parse(plainJson(text)) as { name?: unknown };
    return typeof name === "string" ? name : undefined;
  } catch {
    return undefined;
  }
}

/** The list and the ledger show the Worker of the address, so the value goes there or nowhere. */
function refuseOtherWorker(spec: VaultTargetSpec<"wrangler">): void {
  const { worker, config, cwd = "" } = spec;
  if (!config) return;
  const file = resolve(cwd, config);
  const configured = workerIn(file);
  if (!configured || configured === worker) return;
  const there = formatVaultTarget({ ...spec, worker: configured });
  const here = formatVaultTarget({ ...spec, config: undefined });
  throw new ArtifactError(
    `The address names the Worker ${worker}, but ${file} is the configuration of ${configured}. Write ${there} to deliver to ${configured}, or ${here} to deliver to ${worker}.`,
    "bad_target",
  );
}

/** Whether wrangler would shorten a value: it leaves out white space at the end. */
export const cutByWrangler = (text: string): boolean => text !== text.trimEnd();

export const wrangler = {
  check: refuseOtherWorker,

  async deliver(spec, value) {
    refuseOtherWorker(spec);
    const { worker, name, config, cwd: folder } = spec;
    const text = valueAsText(value, "wrangler");
    const cut = cutByWrangler(text) ? cutBy("wrangler", "white space") : undefined;
    // wrangler loads .env and .env.local from where it runs into its own environment, and a
    // CLOUDFLARE_API_BASE_URL there would send the value and the login to another host. An explicit
    // --env-file replaces that list, so nothing is read from the working directory.
    const where = ["--name", worker, ...(config ? ["--config", config] : []), "--env-file", devNull];
    const cwd = folder && resolve(folder);
    const put = await runProgram("wrangler", ["secret", "put", name, ...where], { input: value, cwd });
    if (put.code !== 0) throw toolFailed(`wrangler secret put ${name}`, put, value);
    const list = await runProgram("wrangler", ["secret", "list", ...where], { cwd });
    return {
      remoteRef: "put",
      verified: listed(list, name) !== undefined && !cut,
      note: ["the Worker was redeployed with the new secret", cut].filter(Boolean).join("; "),
    };
  },
} satisfies Destination<"wrangler">;
