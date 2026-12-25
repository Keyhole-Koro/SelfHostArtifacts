import { WORKER_NAME } from "@artifact/shared";
import { ArtifactError } from "../../error.ts";
import { cutByWrangler } from "../destinations/wrangler.ts";
import { valueAsText } from "../value.ts";
import { type Pipe, VARIABLE } from "./pipe.ts";

/** A secret of a Cloudflare Worker. */
export const wrangler: Pipe = {
  tool: "wrangler",
  words: ["secret", "put"],
  positionals: [[{ hint: "a secret name", pattern: VARIABLE }]],
  flags: [
    { names: ["--name"], value: WORKER_NAME, hint: "--name WORKER" },
    { names: ["--env", "-e"], value: /^[A-Za-z0-9_][A-Za-z0-9_-]{0,63}$/, hint: "--env ENVIRONMENT" },
    {
      names: ["--config", "-c"],
      // An absolute path on this computer: not //host/… or \\host\…, which Windows reads as a network share.
      value: /^(\/(?![\\/])|[A-Za-z]:[\\/])([^\0]*[\\/])?wrangler\.(toml|json|jsonc)$/,
      hint: "--config /absolute/path/wrangler.toml",
    },
  ],
  check: (has) =>
    has("--name") || has("--config")
      ? undefined
      : "Name the Worker with --name WORKER (or --config /absolute/path/wrangler.toml): the command runs outside your project, so wrangler cannot find its config.",
  checkValue(value) {
    if (cutByWrangler(valueAsText(value, "wrangler")))
      throw new ArtifactError(
        "This value ends with white space, and wrangler leaves that out. Put a version without it into the vault first: `artifact vault put <collection> <name>`.",
        "bad_value",
      );
  },
  usage: "wrangler secret put NAME (--name WORKER | --config /absolute/path/wrangler.toml) [--env ENVIRONMENT]",
};
