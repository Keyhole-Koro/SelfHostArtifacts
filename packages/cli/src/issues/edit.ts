import { type IssueChangeResponse, type IssueUpdate, setBoxes } from "@codesk/shared";
import type { Agent } from "../agent.ts";
import { session, signedJson } from "../client.ts";
import { badArgs, CommandError } from "../error.ts";
import { workingBranch } from "../git.ts";
import { command, tool } from "../operation.ts";
import { fileOf, flag, type Given, orEmpty, value, values } from "../options.ts";
import { formatChange, USER } from "./format.ts";
import { key, keys, links, pictures, priority } from "./input.ts";
import { issue, keyOf } from "./issue.ts";
import { BODY, bodyOf, each, given, onlyIssue, orNone, usage } from "./line.ts";
import { type Picture, uploadPictures, withPictures } from "./pictures.ts";

/** What is sent, as it is written: keys as text ("HAR-12"), states and priorities by name. */
export type Written<T> = {
  [K in keyof T]?: K extends "parent" | "duplicate_of"
    ? string | null
    : K extends "blocks" | "blocked_by" | "related" | "unlink"
      ? string[]
      : K extends "state" | "priority"
        ? string | number
        : T[K];
};
type IssueChange = Written<IssueUpdate> & { pictures?: string[] };

interface Changed {
  changed: IssueChangeResponse;
  /** Those that were put into its description. */
  pictures: Picture[];
}

export async function changeIssue(key: string, { pictures: files, ...change }: IssueChange): Promise<Changed> {
  const k = await keyOf(key);
  let pictures: Picture[] = [];
  if (files?.length) {
    const now = await issue(k);
    pictures = await uploadPictures(now.project, files);
    change.base ??= now.body;
    change.body = withPictures(change.body ?? now.body, pictures);
  }
  const changed = await signedJson<IssueChangeResponse>(session(), "PATCH", `/api/v1/issues/${k}`, change);
  // A site before 1.2.0 drops what it does not know, and says nothing of it.
  if ((change.tries || change.checked !== undefined) && changed.issue.tries === undefined)
    changed.notes.push(
      "This site is older than CoDesk 1.2.0: it has kept neither what there is to try nor who has checked it. Write that in the report, or have the site updated.",
    );
  return { changed, pictures };
}

/** What can be changed of an issue, by `issue edit`, and by `issue start` and `issue done` in one go with their own. */
export const CHANGES = {
  title: value,
  ...BODY,
  state: value,
  priority: value,
  labels: orEmpty(values),
  "add-label": values,
  "remove-label": values,
  parent: value,
  milestone: value,
  branch: value,
  take: flag,
  check: values,
  uncheck: values,
  blocks: values,
  "blocked-by": values,
  related: values,
  unlink: values,
  "duplicate-of": value,
  link: values,
  "unlink-url": values,
  picture: values,
  ask: value,
  choice: values,
  recommend: value,
  owner: flag,
};
const { state: _, ...CHANGES_BUT_STATE } = CHANGES;

/** What an agent has made, for whoever looks at it, and what only they can tell of it. */
const REPORT = { report: value, "report-file": value, checked: value, "tries-file": value };

/** What there is to try, as the file has it. The site says what is wrong with one of them. */
function triesOf({ "tries-file": file }: Given<typeof REPORT>): IssueUpdate["tries"] {
  const text = fileOf(file, "tries-file");
  if (text === undefined) return undefined;
  try {
    const tries: unknown = JSON.parse(text);
    if (Array.isArray(tries)) return tries as IssueUpdate["tries"];
  } catch {
    // It is told below.
  }
  throw badArgs(
    '--tries-file takes a file with JSON: [{"title": "Turn the phone", "expect": "The map fills the screen", "device": "iPhone", "url": "https://…"}]; device and url can be left out, and [] leaves nothing to try.',
  );
}

function reportOf(o: Given<typeof REPORT>): string | undefined {
  if (o.report !== undefined && o["report-file"] !== undefined)
    throw badArgs("Give the report with --report or with --report-file, not both.");
  return o.report ?? fileOf(o["report-file"], "report-file");
}

const changeFrom = (o: Given<typeof CHANGES>): IssueChange =>
  given({
    title: o.title,
    body: bodyOf(o),
    state: o.state,
    priority: o.priority,
    labels: each(o.labels),
    add_labels: o["add-label"],
    remove_labels: o["remove-label"],
    parent: orNone(o.parent),
    milestone: orNone(o.milestone),
    branch: orNone(o.branch),
    take: o.take,
    check: o.check,
    uncheck: o.uncheck,
    blocks: o.blocks,
    blocked_by: o["blocked-by"],
    related: o.related,
    unlink: o.unlink,
    duplicate_of: o["duplicate-of"],
    links: o.link?.map((url) => ({ url })),
    remove_links: o["unlink-url"],
    pictures: o.picture,
    decision: o.ask,
    choices: o.choice,
    recommended: o.recommend,
    for_owner: o.owner,
  });

const editCommand = command({
  name: "issue edit",
  help: `  codesk issue edit <key> [--title <t>] [--body … | --body-file …] [--state <s>] [--priority <p>] [--labels <a,b>]
                      [--add-label <l>]… [--remove-label <l>]… [--parent <key>|none] [--milestone <m>|none] [--branch <b>|none] [--take]
                      [--check <box>]… [--uncheck <box>]… [--blocks|--blocked-by|--related|--unlink <key>]… [--duplicate-of <key>]
                      [--link <url>]… [--unlink-url <url>]… [--picture <file>]…
                      [--ask <question> [--choice <c>]… [--recommend <c>] [--owner]] [--report <text> | --report-file <file>]
                      [--checked <who looked at it, and what came of it>] [--tries-file <file.json>]
                                    --report hands over what you made: the issue is in review, and its receiver reads this.
                                    --tries-file names what only a person can tell of it, such as how it is on a phone:
                                    [{"title": what to do, "expect": what is right then, "device"?: "iPhone", "url"?: …}]`,
  words: [0, Infinity],
  options: { ...CHANGES, ...REPORT },
  run: async ({ words, options }) => {
    const key = onlyIssue("edit", words, " --state in_progress, or what else is to change");
    const change = given({
      ...changeFrom(options),
      report: reportOf(options),
      checked: options.checked,
      tries: triesOf(options),
    });
    if (!Object.keys(change).length) throw usage("edit <key> with what to change, e.g. --state in_progress");
    return (await changeIssue(key, change)).changed;
  },
  text: (r) => formatChange(r),
});

export const start = command({
  name: "issue start",
  help: `  codesk issue start <key> [--branch <b>] [--take]
                                    In Progress on the branch you are on; refused when another branch has it, unless --take`,
  words: [0, Infinity],
  options: CHANGES_BUT_STATE,
  run: async ({ words, options }) => {
    const key = onlyIssue("start", words);
    const branch = options.branch === undefined ? workingBranch() : orNone(options.branch);
    const { changed } = await changeIssue(key, given({ ...changeFrom(options), state: "in_progress", branch }));
    if (branch === undefined)
      changed.notes.push(
        "You are on no branch of its own; start it again once you are, so that others see where it is worked on.",
      );
    return changed;
  },
  text: (r) => formatChange(r),
});

export const done = command({
  name: "issue done",
  help: "  codesk issue done <key>           Done (--state canceled: given up). Like start, it takes what edit takes too",
  words: [0, Infinity],
  options: CHANGES,
  run: async ({ words, options }) => {
    const key = onlyIssue("done", words);
    // One that says the same as another is not done, but given up: the site knows.
    const state = options["duplicate-of"] ? {} : { state: "done" };
    return (await changeIssue(key, { ...state, ...changeFrom(options) })).changed;
  },
  text: (r) => formatChange(r),
});

/**
 * A description with parts of it replaced. Each old text must stand in it exactly once, so that nothing else is hit.
 */
export function withEdits(body: string, edits: { old: string; new: string }[]): string {
  let out = body;
  for (const e of edits) {
    const n = e.old ? out.split(e.old).length - 1 : 0;
    if (n !== 1) {
      const which = e.old ? `"${e.old.slice(0, 80)}${e.old.length > 80 ? "…" : ""}"` : "an empty text";
      throw new CommandError(
        n
          ? `The description has ${which} ${n} times; give more of the text around the one you mean.`
          : `The description does not have ${which}. Read the issue again for what it says now.`,
        "bad_edit",
      );
    }
    out = out.replace(e.old, () => e.new);
  }
  return out;
}

/** The description that an agent rewrites: as it knows it, so that the site can tell what others changed meanwhile. */
async function rewritten(key: string, agent: Agent): Promise<string> {
  const known = agent.descriptions.get(key);
  if (known !== undefined) return known;
  const { body } = await issue(key);
  if (body.trim())
    throw new CommandError(
      `Read ${key} first (issue_read), or change parts of its description with edits: you would replace a description that you have not seen.`,
      "unread",
    );
  return body;
}

const editTool = tool({
  name: "issue_update",
  title: "Change an issue",
  description:
    "Change an issue: its state, branch, description, labels and links. What you leave out stays. For a small change of the description use check, uncheck or edits; " +
    "body replaces all of it. A pull request moves the state by itself; set done only for work that has none.",
  input: (z) => ({
    issue: key(z),
    state: z.string().optional().describe("backlog, todo, in_progress, in_review, done or canceled"),
    branch: z.string().nullable().optional().describe("The branch you work on; give it when you start"),
    take: z
      .boolean()
      .optional()
      .describe("Start it although it is in progress on another branch. Only when the user says so"),
    title: z.string().optional(),
    body: z.string().optional().describe("The whole new description, after you read the issue"),
    edits: z
      .array(z.strictObject({ old: z.string(), new: z.string() }))
      .optional()
      .describe("Parts of the description to replace; each old text must stand in it exactly once"),
    check: keys(z).describe("Task boxes to tick, by their text or a part of it"),
    uncheck: keys(z),
    priority: priority(z),
    add_labels: keys(z),
    remove_labels: keys(z),
    parent: z.string().nullable().optional().describe("The issue it is a part of; null: none"),
    milestone: z.string().nullable().optional(),
    blocks: keys(z),
    blocked_by: keys(z),
    related: keys(z),
    unlink: keys(z).describe("Issues it is no longer linked with"),
    duplicate_of: z.string().optional().describe("The issue that says the same; this one is closed"),
    links: links(z),
    remove_links: keys(z),
    pictures: pictures(z),
    report: z
      .string()
      .optional()
      .describe(
        "Hands over what you made, in Markdown, and sets the issue to in_review: what is other now for whoever uses it, how you checked it, and what is left. " +
          "A person reads it to receive the work or give it back, so write it for somebody who has seen none of it",
      ),
    checked: z
      .string()
      .optional()
      .describe("With a report: who else has looked at what you made, and what came of it, in a sentence or two"),
    tries: z
      .array(
        z.strictObject({
          title: z.string().describe("What to do, in a few words"),
          expect: z.string().describe("What it is like when all is well, so that they can tell"),
          device: z.string().nullable().optional().describe('On what, if it matters: "iPhone", "PC"'),
          url: z
            .string()
            .nullable()
            .optional()
            .describe("Where it begins. Not one that is a key by itself: it is shown"),
        }),
      )
      .optional()
      .describe(
        "What only a person can tell of what you made, such as how it is on a real phone; two or three at most, and nothing that you or another agent can check. " +
          "It waits for them with a button for right and one for wrong, also once the issue is done. Names all there is to try: what you leave out is gone. What was not right is asked again with your next report",
      ),
  }),
  run: async ({ issue: named, edits, ...change }, agent) => {
    const k = await keyOf(named);
    if (edits && change.body !== undefined) throw badArgs("Give body or edits, not both.");
    let description: { body: string; base: string } | undefined;
    if (edits) {
      const base = (await issue(k)).body;
      description = { body: withEdits(base, edits), base };
    } else if (change.body !== undefined) description = { body: change.body, base: await rewritten(k, agent) };
    const { changed, pictures } = await changeIssue(k, { ...change, ...description });

    // What the agent did it knows. What others did meanwhile it still does not, so its next text does not undo that.
    const known = change.body ?? agent.descriptions.get(k);
    if (known !== undefined) {
      try {
        const written = withPictures(edits ? withEdits(known, edits) : known, pictures);
        const ticked = setBoxes(written, change.check ?? [], true).md;
        agent.descriptions.set(k, setBoxes(ticked, change.uncheck ?? [], false).md);
      } catch {
        // The edited place reads otherwise than when this agent read it: what it knows stays as old as it is.
      }
    }
    return formatChange(changed, "Now", USER);
  },
});

export const edit = { command: editCommand, tool: editTool };
