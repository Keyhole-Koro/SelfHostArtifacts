import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { IssueDetail } from "@codesk/shared";
import type { Agent } from "../agent.ts";
import { command, tool } from "../operation.ts";
import { flag } from "../options.ts";
import { formatIssue, USER } from "./format.ts";
import { key } from "./input.ts";
import { issue } from "./issue.ts";
import { onlyIssue } from "./line.ts";
import { savePictures } from "./pictures.ts";

const pictureFolder = () => mkdtempSync(join(tmpdir(), "codesk-issue-"));

/** An issue as an agent reads it, with its pictures. From then on the agent knows its description. */
export async function readTo(agent: Agent, d: IssueDetail, all?: boolean): Promise<string> {
  agent.pictures ??= pictureFolder();
  const text = formatIssue(d, { who: USER, all, pictures: await savePictures(d, agent.pictures) });
  // Only now: what the agent was not shown it has not read.
  agent.descriptions.set(d.key, d.body);
  return text;
}

export const show = {
  command: command({
    name: "issue show",
    help: `  codesk issue <key> [--all] [--pictures]
                                    One issue whole, as HAR-12 (or 12): description, links, pull requests, comments;
                                    --all: all comments, however long; --pictures saves its pictures and says where`,
    words: [0, Infinity],
    options: { all: flag, pictures: flag },
    run: async ({ words, options }) => {
      const d = await issue(onlyIssue("show", words));
      return options.pictures ? { ...d, pictures: await savePictures(d, pictureFolder()) } : d;
    },
    text: (d, { options: { all } }) => formatIssue(d, { all, pictures: "pictures" in d ? d.pictures : [] }),
  }),

  tool: tool({
    name: "issue_read",
    title: "Read an issue",
    description:
      "An issue whole: its description, what it hangs together with, pull requests and comments. Read it before you work on it or rewrite its description.",
    annotations: { readOnlyHint: true },
    input: (z) => ({
      issue: key(z),
      all_comments: z.boolean().optional().describe("Also the oldest ones, when there are very many"),
    }),
    run: async ({ issue: named, all_comments: all }, agent) => readTo(agent, await issue(named), all),
  }),
};
