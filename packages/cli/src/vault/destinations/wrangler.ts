import { devNull } from "node:os";
import { resolve } from "node:path";
import { valueAsText } from "../value.ts";
import type { Destination } from "./destination.ts";
import { cutBy, listed, runTool, toolFailed } from "./tool.ts";

/** A secret of a Cloudflare Worker, through wrangler, which deploys the Worker again with it. Whether one of that name is there is all that can be known. */
export const wrangler = {
  async deliver({ worker, name, config, cwd: folder }, value) {
    const text = valueAsText(value, "wrangler");
    const cut = text !== text.trimEnd() ? cutBy("wrangler", "white space") : undefined;
    // wrangler loads .env and .env.local from where it runs into its own environment, and a
    // CLOUDFLARE_API_BASE_URL there would send the value and the login to another host. An explicit
    // --env-file replaces that list, so nothing is read from the working directory.
    const where = [...(config ? ["--config", config] : ["--name", worker]), "--env-file", devNull];
    const cwd = folder && resolve(folder);
    const put = await runTool("wrangler", ["secret", "put", name, ...where], { input: value, cwd });
    if (put.code !== 0) throw toolFailed(`wrangler secret put ${name}`, put, value);
    const list = await runTool("wrangler", ["secret", "list", ...where], { cwd });
    return {
      remoteRef: "put",
      verified: listed(list, name) !== undefined && !cut,
      note: ["the Worker was redeployed with the new secret", cut].filter(Boolean).join("; "),
    };
  },
} satisfies Destination<"wrangler">;
