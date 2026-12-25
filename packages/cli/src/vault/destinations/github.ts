import { runProgram } from "../../program.ts";
import { toolFailed } from "../printed.ts";
import { cutBy, type Destination, listed } from "./destination.ts";

/**
 * An Actions secret of a repository or of one of its environments, through gh. GitHub gives it to nobody again,
 * and only says when it was set.
 */
export const github = {
  async deliver({ owner, repo, name, environment }, value) {
    const where = ["--repo", `${owner}/${repo}`, ...(environment ? ["--env", environment] : [])];
    const set = await runProgram("gh", ["secret", "set", name, ...where], { input: value });
    if (set.code !== 0) throw toolFailed(`gh secret set ${name}`, set, value);
    const cut = value.at(-1) === 10 || value.at(-1) === 13 ? cutBy("gh", "line breaks") : undefined;
    const list = await runProgram("gh", ["secret", "list", ...where, "--json", "name,updatedAt"]);
    if (list.code !== 0)
      return { verified: false, note: ["set, but the list could not be read", cut].filter(Boolean).join("; ") };
    const updated = listed<{ name: string; updatedAt: string }>(list, name)?.updatedAt;
    return { remoteRef: updated && `updated ${updated}`, verified: false, note: cut };
  },
} satisfies Destination<"github">;
