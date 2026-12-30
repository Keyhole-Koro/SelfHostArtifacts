import type { IssueListResponse } from "@codesk/shared";
import { session, signedJson } from "../client.ts";
import { withNote } from "../format.ts";
import { command, tool } from "../operation.ts";
import { flag, numberOf, orEmpty, value, values } from "../options.ts";
import { detectProject } from "../project.ts";
import { formatCounts, formatIssues, USER } from "./format.ts";
import { keyOf } from "./issue.ts";
import { each, usage } from "./line.ts";
import { formatTracker, noIssuesIn, same, trackers } from "./projects.ts";

interface IssueQuery {
  /** Undefined: the project of the git repository this runs in. Null: every project. */
  project?: string | null;
  /** "open" (the default), "closed", "all", or states: "in_progress,in_review". */
  state?: string;
  /** It has all of these. */
  labels?: string[];
  /** A milestone's name; "none": those in none. */
  milestone?: string;
  parent?: string;
  text?: string;
  /** Only those that wait for the owner's decision. */
  deciding?: boolean;
  /** Only those that the owner has reviewed and nobody has begun. */
  reviewed?: boolean;
  /** Only those that were received, and wait for their pull requests to be merged. */
  accepted?: boolean;
  since?: string;
  limit?: number;
}

export async function issues(q: IssueQuery): Promise<IssueListResponse & { project: string | null }> {
  const project = q.project === undefined ? (detectProject() ?? null) : q.project;
  const p = new URLSearchParams();
  const set = (name: string, value: string | undefined | null) => value && p.set(name, value);
  set("project", project);
  set("state", q.state);
  set("label", q.labels?.join(","));
  set("milestone", q.milestone);
  set("parent", q.parent && (await keyOf(q.parent)));
  set("q", q.text);
  set("deciding", q.deciding ? "1" : undefined);
  set("reviewed", q.reviewed ? "1" : undefined);
  set("accepted", q.accepted ? "1" : undefined);
  set("since", q.since);
  set("limit", q.limit ? String(q.limit) : undefined);
  return { ...(await signedJson<IssueListResponse>(session(), "GET", `/api/v1/issues?${p}`)), project };
}

export const list = {
  command: command({
    name: "issue list",
    help: `  codesk issue list [words…] [--project <name> | --everywhere] [--state open|closed|all|<state,…>] [--label <l>]…
                      [--milestone <m>|none] [--parent <key>] [--waiting] [--reviewed] [--accepted]
                      [--since <time>] [--limit n]
                                    The issues of this git repository's project; --waiting: those that wait for your decision;
                                    --reviewed: those that you have reviewed, which an agent takes up by itself;
                                    --accepted: those that were received, whose pull requests can be merged`,
    words: [0, Infinity],
    options: {
      project: value,
      everywhere: flag,
      state: value,
      all: flag,
      label: values,
      labels: orEmpty(values),
      milestone: value,
      parent: value,
      waiting: flag,
      reviewed: flag,
      accepted: flag,
      since: value,
      limit: value,
    },
    run: async ({ words, options: o }) => {
      if (o.everywhere && o.project) throw usage("list takes --project or --everywhere");
      if (o.all && o.state) throw usage("list takes --state or --all, which is --state all");
      const found = await issues({
        project: o.everywhere ? null : o.project,
        state: o.all ? "all" : o.state,
        labels: each(o.label, o.labels),
        milestone: o.milestone,
        parent: o.parent,
        text: words.join(" ").trim(),
        deciding: o.waiting,
        reviewed: o.reviewed,
        accepted: o.accepted,
        since: o.since,
        limit: numberOf(o.limit, "limit"),
      });
      const none = !found.issues.length && found.project !== null && noIssuesIn(found.project, await trackers());
      return { found, none };
    },
    text: ({ found, none }) =>
      withNote(
        none ||
          `${formatIssues(found) || "No issue matches."}\n\n${found.project ?? "Everywhere"}: ${formatCounts(found.counts)}.`,
        found,
      ),
    json: ({ found }) => found,
  }),

  tool: tool({
    name: "issue_list",
    title: "List issues",
    description:
      "The issues of the current git repository's project (or another's, or all), with state, priority, labels, branch and pull requests; " +
      "then the project's milestones and labels. Look here for what to do next, and with query before you make an issue.",
    annotations: { readOnlyHint: true },
    input: (z) => ({
      project: z.string().optional().describe('Another project\'s name, or "all"'),
      state: z
        .string()
        .optional()
        .describe(
          '"open" (the default), "closed", "all", or some of backlog, todo, in_progress, in_review, done, canceled: "todo,in_progress"',
        ),
      query: z.string().optional().describe("Words of its title, description or comments"),
      labels: z.array(z.string()).optional().describe("Those that have all of these"),
      milestone: z.string().optional().describe('"none" for those in none'),
      parent: z.string().optional().describe("Only the parts of this issue"),
      waiting: z.boolean().optional().describe("Only those that wait for the user's decision"),
      reviewed: z
        .boolean()
        .optional()
        .describe("Only those that the user has reviewed, which an agent may take up by itself"),
      accepted: z
        .boolean()
        .optional()
        .describe("Only those that were received, and wait for their pull requests to be merged"),
      limit: z.number().int().positive().max(500).optional().describe("50 unless given"),
    }),
    run: async ({ project, query, waiting, ...q }) => {
      const [r, all] = await Promise.all([
        issues({ ...q, project: project === "all" ? null : project, text: query, deciding: waiting }),
        trackers(),
      ]);
      const none = r.project !== null && noIssuesIn(r.project, all);
      if (none) return withNote(none, r);
      const of = all.find((t) => r.project !== null && same(t.project, r.project));
      const lines = [
        formatIssues(r, USER) || "No issue matches.",
        "",
        `In all: ${formatCounts(r.counts)}.`,
        ...(of ? [formatTracker(of)] : all.map((t) => `${t.project} (${t.key}): ${t.open} open`)),
      ];
      return withNote(lines.join("\n"), r);
    },
  }),
};
