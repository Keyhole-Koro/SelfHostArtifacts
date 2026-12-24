import type { ListResponse } from "@artifact/shared";
import { session, signedJson } from "../client.ts";
import { operation } from "../operation.ts";
import { flag, numberOf, value } from "../options.ts";

export const list = operation({
  name: "list",
  command: {
    help: "  artifact list [--limit n] [--project <name> | --none] [--label <label>]",
    options: { limit: value, project: value, none: flag, label: value },
    input: ({ options: o }) => ({
      limit: numberOf(o.limit, "limit"),
      // "" asks for the pages that are in no project.
      project: o.none ? "" : o.project,
      label: o.label,
    }),
  },
  tool: {
    title: "List published pages",
    description: "List published pages, most recently updated first, optionally of one project or with one label.",
    input: (z) => ({
      limit: z.number().int().min(1).max(200).optional(),
      project: z.string().optional().describe("Only pages in this project"),
      label: z.string().optional().describe("Only pages with this label"),
    }),
  },
  run: ({ limit = 25, project, label }) => {
    const inProject = project === undefined ? "" : `&project=${encodeURIComponent(project)}`;
    const labeled = label ? `&label=${encodeURIComponent(label)}` : "";
    return signedJson<ListResponse>(session(), "GET", `/api/v1/artifacts?limit=${limit}${inProject}${labeled}`);
  },
  text: {
    person: ({ artifacts }) =>
      artifacts
        .map(
          (a) =>
            `${a.url}  v${a.version}  ${a.project ? `[${a.project}] ` : ""}${a.title}${a.labels?.length ? `  #${a.labels.join(" #")}` : ""}`,
        )
        .join("\n") || "Nothing here.",
    agent: ({ artifacts }, { project, label }) =>
      artifacts
        .map(
          (a) =>
            `${a.title} — ${a.url} (v${a.version}, updated ${a.updated_at}${a.project ? `, ${a.project}` : ""}${a.labels?.length ? `, labels: ${a.labels.join(", ")}` : ""})${a.description ? `\n  ${a.description}` : ""}`,
        )
        .join("\n") ||
      (label ? `No page labeled ${label}.` : project ? `No page in ${project}.` : "Nothing is published yet."),
  },
});
