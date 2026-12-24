import type { IssueChangeResponse, IssueCreate } from "@artifact/shared";
import { session, signedJson } from "../client.ts";
import { ArtifactError } from "../error.ts";
import { command, tool } from "../operation.ts";
import { orEmpty, value, values } from "../options.ts";
import { detectProject } from "../project.ts";
import type { Written } from "./edit.ts";
import { formatChange, USER } from "./format.ts";
import { choices, keys, links, pictures, priority } from "./input.ts";
import { BODY, bodyOf, each, given, usage } from "./line.ts";
import { withPictures } from "./pictures.ts";

type NewIssue = Written<Omit<IssueCreate, "project" | "title">> & {
  title: string;
  project?: string;
  pictures?: string[];
};

async function createIssue(input: NewIssue): Promise<IssueChangeResponse> {
  const { pictures, ...rest } = input;
  const project = input.project ?? detectProject();
  if (!project)
    throw new ArtifactError(
      "Name the project the issue belongs to: this is not a git repository with one.",
      "no_project",
    );
  const body = pictures?.length ? await withPictures(project, input.body ?? "", pictures) : input.body;
  return signedJson<IssueChangeResponse>(session(), "POST", "/api/v1/issues", {
    ...rest,
    project,
    ...(body !== undefined ? { body } : {}),
  });
}

export const create = {
  command: command({
    name: "issue new",
    help: `  artifact issue new <title…> [--body <text> | --body-file <file|->] [--project <name>] [--state <s>] [--priority <p>]
                      [--labels <a,b>] [--parent <key>] [--milestone <m>] [--branch <b>] [--blocks|--blocked-by|--related <key>]…
                      [--link <url>]… [--picture <file>]… [--ask <question> [--choice <c>]…] [--key <KEY>]
                                    --key starts the issues of a project that has none: HAR makes HAR-1, HAR-2, …`,
    words: [0, Infinity],
    options: {
      project: value,
      key: value,
      title: value,
      ...BODY,
      state: value,
      priority: value,
      labels: orEmpty(values),
      label: values,
      "add-label": values,
      parent: value,
      milestone: value,
      branch: value,
      blocks: values,
      "blocked-by": values,
      related: values,
      link: values,
      picture: values,
      ask: value,
      choice: values,
    },
    run: async ({ words, options: o }) => {
      const said = words.join(" ").trim();
      if (o.title !== undefined && said)
        throw new ArtifactError("Give the title once: as words, or with --title.", "bad_args");
      const title = o.title ?? said;
      if (!title.trim()) throw usage("new <title…>");
      return createIssue(
        given({
          title,
          project: o.project,
          key: o.key,
          body: bodyOf(o),
          state: o.state,
          priority: o.priority,
          labels: each(o.labels, o.label, o["add-label"]),
          parent: o.parent,
          milestone: o.milestone,
          branch: o.branch,
          blocks: o.blocks,
          blocked_by: o["blocked-by"],
          related: o.related,
          links: o.link?.map((url) => ({ url })),
          pictures: o.picture,
          decision: o.ask,
          choices: o.choice,
        }),
      );
    },
    text: (r) => formatChange(r, "Made"),
  }),

  tool: tool({
    name: "issue_create",
    title: "Make an issue",
    description:
      "Make an issue in the current git repository's project, once you have looked that there is none for it (issue_list with query). The description is Markdown: " +
      "what is wrong or wanted, how to tell that it is done, and - [ ] boxes for steps. No secrets.",
    input: (z) => ({
      title: z.string(),
      body: z.string().optional().describe("The description"),
      project: z.string().optional().describe("When it is not the current git repository's"),
      key: z
        .string()
        .optional()
        .describe(
          "Only to start the issues of a project that keeps none, once the user agreed: HAR makes HAR-1, HAR-2, …",
        ),
      state: z.string().optional().describe("todo unless given; backlog for what nobody is to start on yet"),
      priority: priority(z),
      labels: z.array(z.string()).optional().describe("Those the project uses already, where they fit"),
      parent: z.string().optional().describe("The issue it is a part of"),
      milestone: z.string().optional(),
      blocks: keys(z).describe("Issues that have to wait for it"),
      blocked_by: keys(z).describe("Issues it has to wait for"),
      related: keys(z),
      links: links(z).describe("Pages and other addresses that belong to it"),
      question: z.string().optional().describe("What the user has to decide before anybody can start"),
      choices: choices(z).describe("What the user can pick from"),
      pictures: pictures(z),
    }),
    run: async ({ question, ...input }, agent) => {
      const r = await createIssue({ ...input, ...(question ? { decision: question } : {}) });
      agent.descriptions.set(r.issue.key, input.body ?? "");
      return formatChange(r, "Made", USER);
    },
  }),
};
