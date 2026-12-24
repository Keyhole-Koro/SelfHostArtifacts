/** The MCP tools for the user's issues. */

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { ArtifactError } from "./client.ts";
import {
  changeIssue,
  commentOnIssue,
  createIssue,
  editIssueComment,
  formatChange,
  formatCounts,
  formatIssue,
  formatIssues,
  formatTracker,
  issue,
  issueLine,
  issues,
  keyOf,
  milestone,
  noIssuesIn,
  savePictures,
  trackers,
  withEdits,
} from "./issues.ts";

/** What an agent is told before it does anything: how work and issues go together. */
export const ISSUE_INSTRUCTIONS =
  "It also keeps the issues of the user's projects (HAR-12). Look with issue_list before you make one. When you start on one, call issue_update with " +
  "state in_progress and your branch, whose name has the key in it; when it is refused because another branch has the issue, leave it and tell the user. " +
  'Write "Closes HAR-12" in the pull request ("Part of HAR-12" when more remains): opening it moves the issue to In Review, merging it to Done. ' +
  "When only the user can decide how to go on, ask with issue_comment, ask and choices: the issue then waits at the top of their list.";

const USER = "the user";
type Run = (fn: () => Promise<string>) => Promise<{ content: { type: "text"; text: string }[]; isError?: boolean }>;

const key = z.string().describe('Its key ("HAR-12") or address');
const keys = z.array(z.string()).optional();
const links = z.array(z.object({ url: z.string(), title: z.string().optional() })).optional();
const pictures = z
  .array(z.string())
  .optional()
  .describe(
    "Absolute paths of local PNG, JPEG, WebP or GIF files to show in the text: write ![what it shows](file name) where each goes, or it goes to the end",
  );
const state = z.string().optional();
const priority = z.enum(["none", "urgent", "high", "medium", "low"]).optional();
const choices = z.array(z.string()).max(8).optional();

export function registerIssueTools(server: McpServer, run: Run): void {
  // The description of each issue as this agent knows it: what it rewrites is told apart from what others changed meanwhile.
  const known = new Map<string, string>();
  /** Where the pictures of the issues it reads are put. */
  let dir: string | undefined;

  server.registerTool(
    "issue_list",
    {
      title: "List issues",
      description:
        "The issues of the current git repository's project (or another's, or all), with state, priority, labels, branch and pull requests; " +
        "then the project's milestones and labels. Look here for what to do next, and with query before you make an issue.",
      inputSchema: {
        project: z.string().optional().describe('Another project\'s name, or "all"'),
        state: state.describe(
          '"open" (the default), "closed", "all", or some of backlog, todo, in_progress, in_review, done, canceled: "todo,in_progress"',
        ),
        query: z.string().optional().describe("Words of its title, description or comments"),
        labels: z.array(z.string()).optional().describe("Those that have all of these"),
        milestone: z.string().optional().describe('"none" for those in none'),
        parent: z.string().optional().describe("Only the parts of this issue"),
        waiting: z.boolean().optional().describe("Only those that wait for the user's decision"),
        limit: z.number().int().positive().max(500).optional().describe("50 unless given"),
      },
      annotations: { readOnlyHint: true },
    },
    ({ project, query, waiting, labels, ...q }) =>
      run(async () => {
        const [r, all] = await Promise.all([
          issues({ ...q, labels, project: project === "all" ? null : project, text: query, deciding: waiting }),
          trackers(),
        ]);
        const none = r.project !== null && noIssuesIn(r.project, all);
        if (none) return none;
        const of = all.find((t) => t.project.toLowerCase() === r.project?.toLowerCase());
        return [
          formatIssues(r, USER) || "No issue matches.",
          "",
          `In all: ${formatCounts(r.counts)}.`,
          ...(of ? [formatTracker(of)] : all.map((t) => `${t.project} (${t.key}): ${t.open} open`)),
        ].join("\n");
      }),
  );

  server.registerTool(
    "issue_read",
    {
      title: "Read an issue",
      description:
        "An issue whole: its description, what it hangs together with, pull requests and comments. Read it before you work on it or rewrite its description.",
      inputSchema: {
        issue: key,
        all_comments: z.boolean().optional().describe("Also the oldest ones, when there are very many"),
      },
      annotations: { readOnlyHint: true },
    },
    (input) =>
      run(async () => {
        const d = await issue(input.issue);
        dir ??= mkdtempSync(join(tmpdir(), "artifact-issue-"));
        const text = formatIssue(d, { who: USER, all: input.all_comments, pictures: await savePictures(d, dir) });
        // Only now: what the agent was not shown it has not read.
        known.set(d.key, d.body);
        return text;
      }),
  );

  server.registerTool(
    "issue_create",
    {
      title: "Make an issue",
      description:
        "Make an issue in the current git repository's project, once you have looked that there is none for it (issue_list with query). The description is Markdown: " +
        "what is wrong or wanted, how to tell that it is done, and - [ ] boxes for steps. No secrets.",
      inputSchema: {
        title: z.string(),
        body: z.string().optional().describe("The description"),
        project: z.string().optional().describe("When it is not the current git repository's"),
        key: z
          .string()
          .optional()
          .describe(
            "Only to start the issues of a project that keeps none, once the user agreed: HAR makes HAR-1, HAR-2, …",
          ),
        state: state.describe("todo unless given; backlog for what nobody is to start on yet"),
        priority,
        labels: z.array(z.string()).optional().describe("Those the project uses already, where they fit"),
        parent: z.string().optional().describe("The issue it is a part of"),
        milestone: z.string().optional(),
        blocks: keys.describe("Issues that have to wait for it"),
        blocked_by: keys.describe("Issues it has to wait for"),
        related: keys,
        links: links.describe("Pages and other addresses that belong to it"),
        question: z.string().optional().describe("What the user has to decide before anybody can start"),
        choices: choices.describe("What the user can pick from"),
        pictures,
      },
    },
    ({ question, ...input }) =>
      run(async () => {
        const r = await createIssue({ ...input, ...(question ? { decision: question } : {}) });
        known.set(r.issue.key, input.body ?? "");
        return formatChange(r, "Made", USER);
      }),
  );

  server.registerTool(
    "issue_update",
    {
      title: "Change an issue",
      description:
        "Change an issue: its state, branch, description, labels and links. What you leave out stays. For a small change of the description use check, uncheck or edits; " +
        "body replaces all of it. A pull request moves the state by itself; set done only for work that has none.",
      inputSchema: {
        issue: key,
        state: state.describe("backlog, todo, in_progress, in_review, done or canceled"),
        branch: z.string().nullable().optional().describe("The branch you work on; give it when you start"),
        take: z
          .boolean()
          .optional()
          .describe("Start it although it is in progress on another branch. Only when the user says so"),
        title: z.string().optional(),
        body: z.string().optional().describe("The whole new description, after you read the issue"),
        edits: z
          .array(z.object({ old: z.string(), new: z.string() }))
          .optional()
          .describe("Parts of the description to replace; each old text must stand in it exactly once"),
        check: keys.describe("Task boxes to tick, by their text or a part of it"),
        uncheck: keys,
        priority,
        add_labels: keys,
        remove_labels: keys,
        parent: z.string().nullable().optional().describe("The issue it is a part of; null: none"),
        milestone: z.string().nullable().optional(),
        blocks: keys,
        blocked_by: keys,
        related: keys,
        unlink: keys.describe("Issues it is no longer linked with"),
        duplicate_of: z.string().optional().describe("The issue that says the same; this one is closed"),
        links,
        remove_links: keys,
        pictures,
      },
    },
    ({ issue: named, edits, ...change }) =>
      run(async () => {
        const k = await keyOf(named);
        if (edits && change.body !== undefined) throw new ArtifactError("Give body or edits, not both.", "bad_args");
        let { body } = change;
        let base: string | undefined;
        if (edits) {
          base = (await issue(k)).body;
          body = withEdits(base, edits);
        } else if (body !== undefined) {
          base = known.get(k);
          if (base === undefined) {
            base = (await issue(k)).body;
            if (base.trim())
              throw new ArtifactError(
                `Read ${k} first (issue_read), or change parts of its description with edits: you would replace a description that you have not seen.`,
                "unread",
              );
          }
        }
        const r = await changeIssue(k, { ...change, ...(body !== undefined ? { body, base } : {}) });
        if (edits) {
          const was = known.get(k);
          if (was !== undefined) {
            try {
              known.set(k, withEdits(was, edits));
            } catch {
              // The edited place reads otherwise than when this agent read it: what it knows stays as old as it is.
            }
          }
        } else if (body !== undefined) known.set(k, body);
        return formatChange(r, "Now", USER);
      }),
  );

  server.registerTool(
    "issue_comment",
    {
      title: "Comment on an issue",
      description:
        "Write under an issue: what you found or did, or a question. With ask, it asks the user for a decision that only they can make: the issue waits at the top of their list, " +
        "with the choices as buttons. With settles, it records what the user decided in this conversation: the question in reply_to, or all that is asked, waits no more.",
      inputSchema: {
        issue: key,
        body: z
          .string()
          .describe("Markdown. For a question: what is to be decided, what it depends on, and what you would do"),
        reply_to: z.string().optional().describe("The id of the comment it answers"),
        ask: z.boolean().optional(),
        choices: choices.describe("With ask: what the user can pick from, the one you would take first"),
        settles: z.boolean().optional(),
        edit: z.string().optional().describe("The id of a comment you wrote: replaces its text"),
        pictures,
      },
    },
    ({ issue: named, edit, ...input }) =>
      run(async () => {
        if (edit) {
          if (input.ask || input.choices?.length || input.reply_to || input.settles)
            throw new ArtifactError(
              "An edit only replaces the comment's text: leave ask, choices, reply_to and settles out.",
              "bad_args",
            );
          return formatChange(
            await editIssueComment(named, edit, input.body, input.pictures),
            "Changed the comment on",
            USER,
          );
        }
        const r = await commentOnIssue(named, input);
        return `Commented: ${r.url}\n${issueLine(r.issue, USER)}`;
      }),
  );

  server.registerTool(
    "issue_milestone",
    {
      title: "Make or change a milestone",
      description:
        "A milestone groups a project's issues under an aim, and perhaps a day. Make one before you put issues in it; closed when it is reached or given up.",
      inputSchema: {
        name: z.string(),
        project: z.string().optional().describe("When it is not the current git repository's"),
        rename: z.string().optional(),
        body: z.string().optional().describe("What it is for, in Markdown"),
        due: z.string().nullable().optional().describe("A day: 2027-01-31"),
        closed: z.boolean().optional(),
      },
    },
    (input) =>
      run(async () => {
        const m = await milestone(input);
        return `${m.created ? "Made" : "Now"}: the milestone "${m.name}" of ${m.project}${m.due ? `, due ${m.due}` : ""}${m.closed ? ", closed" : ""}.`;
      }),
  );
}
