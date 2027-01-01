import type { IssueChangeResponse, IssueCreate } from "@codesk/shared";
import { session, signedJson } from "../client.ts";
import { badArgs, CommandError } from "../error.ts";
import { command, tool } from "../operation.ts";
import { flag, orEmpty, value, values } from "../options.ts";
import { detectProject } from "../project.ts";
import { changeIssue, type Written } from "./edit.ts";
import { formatChange, USER } from "./format.ts";
import { answers, keys, links, pictures, priority } from "./input.ts";
import { BODY, bodyOf, each, given, usage } from "./line.ts";
import { readPicture, uploadPictures, withPictures } from "./pictures.ts";

type NewIssue = Written<Omit<IssueCreate, "project" | "title">> & {
  title: string;
  project?: string;
  pictures?: string[];
};

interface Made {
  made: IssueChangeResponse;
  /** The description as it was sent: with the addresses of pictures. */
  body: string;
}

async function createIssue({ pictures: files = [], ...input }: NewIssue): Promise<Made> {
  const project = input.project ?? detectProject();
  if (!project)
    throw new CommandError(
      "Name the project the issue belongs to: this is not a git repository with one.",
      "no_project",
    );
  const { body = "" } = input;
  const make = (more: { body?: string } = {}) =>
    signedJson<IssueChangeResponse>(session(), "POST", "/api/v1/issues", { ...input, project, ...more });
  if (!files.length) return { made: await make(), body };
  if (input.key === undefined) {
    const shown = withPictures(body, await uploadPictures(project, files));
    return { made: await make({ body: shown }), body: shown };
  }
  // The site keeps pictures for a project that keeps issues, and with a key this may be the first one.
  files.forEach(readPicture);
  const made = await make();
  try {
    const { changed, pictures } = await changeIssue(made.issue.key, { body, base: body, pictures: files });
    return {
      made: { ...changed, notes: [...made.notes, ...changed.notes] },
      body: withPictures(body, pictures),
    };
  } catch (e) {
    const why = (e as Error).message;
    throw new CommandError(`${made.issue.key} is made, but its pictures are not in it yet: ${why}`, "no_pictures");
  }
}

export const create = {
  command: command({
    name: "issue new",
    help: `  codesk issue new <title…> [--body <text> | --body-file <file|->] [--project <name>] [--state <s>] [--priority <p>]
                      [--labels <a,b>] [--parent <key>] [--milestone <m>] [--branch <b>] [--blocks|--blocked-by|--related <key>]…
                      [--link <url>]… [--picture <file>]… [--ask <question> [--choice <c>]… [--recommend <c>] [--owner]] [--key <KEY>]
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
      recommend: value,
      owner: flag,
    },
    run: async ({ words, options: o }) => {
      const said = words.join(" ").trim();
      if (o.title !== undefined && said) throw badArgs("Give the title once: as words, or with --title.");
      const title = o.title ?? said;
      if (!title.trim()) throw usage("new <title…>");
      const { made } = await createIssue(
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
          recommended: o.recommend,
          for_owner: o.owner,
        }),
      );
      return made;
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
      question: z
        .string()
        .optional()
        .describe("What the user has to decide before anybody can start, and what you would do and why"),
      ...answers(z),
      pictures: pictures(z),
    }),
    run: async ({ question, ...input }, agent) => {
      const { made, body } = await createIssue({ ...input, ...(question ? { decision: question } : {}) });
      agent.descriptions.set(made.issue.key, body);
      return formatChange(made, "Made", USER);
    },
  }),
};
