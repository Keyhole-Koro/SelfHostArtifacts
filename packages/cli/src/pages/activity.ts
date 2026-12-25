import type { ActivityResponse } from "@artifact/shared";
import { session, signedJson } from "../client.ts";
import { utcMinute } from "../format.ts";
import { operation } from "../operation.ts";
import { numberOf, value } from "../options.ts";
import { writtenBy } from "../words.ts";

const VERBS = {
  created: "made",
  updated: "changed",
  commented: "commented on",
  replied: "replied on",
  resolved: "resolved a thread on",
};

export const activity = operation({
  name: "activity",
  command: {
    help: `  artifact activity [--project <name>] [--limit n]
                                    What changed lately: new pages, changes, comments`,
    options: { project: value, limit: value },
    input: ({ options: { project, limit } }) => ({ project, limit: numberOf(limit, "limit") }),
  },
  tool: {
    title: "What changed lately",
    description:
      "New pages, changes and comments, newest first, everywhere or in one project. Use it to catch up before working on a project's pages.",
    input: (z) => ({
      project: z.string().optional().describe("Only this project"),
      limit: z.number().int().positive().max(200).optional(),
    }),
  },
  run: ({ project, limit = 30 }) => {
    const inProject = project ? `&project=${encodeURIComponent(project)}` : "";
    return signedJson<ActivityResponse>(session(), "GET", `/api/v1/activity?limit=${limit}${inProject}`);
  },
  text: (r) =>
    r.activity
      .map(
        (a) =>
          `${utcMinute(a.at)}  ${writtenBy({ ...a, author: a.actor })} ${VERBS[a.kind]} ${a.page.title}${a.version ? ` v${a.version}` : ""}  ${a.page.url}`,
      )
      .join("\n") || "Nothing happened yet.",
});
