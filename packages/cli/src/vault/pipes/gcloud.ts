import type { Pipe } from "./pipe.ts";

/** A new version of a secret in Google's Secret Manager. */
export const gcloud: Pipe = {
  tool: "gcloud",
  words: ["secrets", "versions", "add"],
  positionals: [[{ hint: "a Secret Manager secret id", pattern: /^[A-Za-z0-9_][A-Za-z0-9_-]{0,254}$/ }]],
  fixed: ["--data-file=-"],
  flags: [
    { names: ["--data-file"], value: /^-$/, hint: "--data-file=-", implied: true },
    { names: ["--project"], value: /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/, hint: "--project PROJECT_ID" },
    { names: ["--location"], value: /^[a-z][a-z0-9-]{1,62}$/, hint: "--location LOCATION" },
    {
      names: ["--account"],
      value: /^[A-Za-z0-9._%+][A-Za-z0-9._%+-]*@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/,
      hint: "--account ACCOUNT",
    },
    { names: ["--quiet", "-q"], hint: "--quiet" },
  ],
  usage:
    "gcloud secrets versions add SECRET_ID --data-file=- [--project PROJECT_ID] [--location LOCATION] [--account ACCOUNT]",
};
