import { valueAsText } from "../value.ts";
import { type Pipe, VARIABLE } from "./pipe.ts";

const SLUG = /^[A-Za-z0-9_.][A-Za-z0-9_.-]{0,99}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A variable of a CircleCI context. */
export const circleci: Pipe = {
  tool: "circleci",
  words: ["context", "store-secret"],
  positionals: [
    [
      { hint: "a context name", pattern: SLUG },
      { hint: "a variable name", pattern: VARIABLE },
    ],
    [
      { hint: "github or bitbucket", pattern: /^(github|bitbucket|gh|bb)$/ },
      { hint: "an organization name", pattern: SLUG },
      { hint: "a context name", pattern: SLUG },
      { hint: "a variable name", pattern: VARIABLE },
    ],
  ],
  flags: [
    { names: ["--org-id"], value: UUID, hint: "--org-id ORGANIZATION_ID" },
    { names: ["--skip-update-check"], hint: "--skip-update-check" },
  ],
  check: (has, positionals) =>
    (has("--org-id") ? positionals === 2 : positionals === 4)
      ? undefined
      : "Name the context as --org-id ORGANIZATION_ID CONTEXT NAME, or as github|bitbucket ORG CONTEXT NAME.",
  checkValue: (value) => void valueAsText(value, "circleci"),
  usage: "circleci context store-secret (--org-id ORGANIZATION_ID CONTEXT | github|bitbucket ORG CONTEXT) NAME",
};
