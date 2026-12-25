import { type Pipe, VARIABLE } from "./pipe.ts";

/**
 * An Actions secret of a repository or of one of its environments, as vault push's github:// targets: not organization,
 * user or Copilot secrets, whose readers reach further.
 */
export const gh: Pipe = {
  tool: "gh",
  words: ["secret", "set"],
  positionals: [[{ hint: "a secret name", pattern: VARIABLE }]],
  flags: [
    {
      names: ["--repo", "-R"],
      value: /^[A-Za-z0-9_.][A-Za-z0-9_.-]{0,99}\/[A-Za-z0-9_.][A-Za-z0-9_.-]{0,99}$/,
      hint: "--repo OWNER/REPO",
    },
    { names: ["--env", "-e"], value: /^[A-Za-z0-9_.][A-Za-z0-9_. -]{0,99}$/, hint: "--env ENVIRONMENT" },
  ],
  check: (has) =>
    has("--repo")
      ? undefined
      : "Name the repository with --repo OWNER/REPO: the command runs outside your project, so gh cannot guess it.",
  usage: "gh secret set NAME --repo OWNER/REPO [--env ENVIRONMENT]",
};
