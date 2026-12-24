/**
 * Issues: what is to be done in a project, and where each thing stands. The words and rules that the
 * Worker, the CLI and the pages share: states, priorities, keys (HAR-12), task boxes, and which issues a
 * pull request is for.
 */
import { z } from "zod";
import { projectSchema } from "./manifest.ts";

export const ISSUE_STATES = ["backlog", "todo", "in_progress", "in_review", "done", "canceled"] as const;
export type IssueState = (typeof ISSUE_STATES)[number];
export const STATE_NAMES: Record<IssueState, string> = {
  backlog: "Backlog",
  todo: "Todo",
  in_progress: "In Progress",
  in_review: "In Review",
  done: "Done",
  canceled: "Canceled",
};
/** Nobody works on it any more. */
export const isClosed = (state: IssueState): boolean => state === "done" || state === "canceled";
export const OPEN_STATES = ISSUE_STATES.filter((state) => !isClosed(state));
export const CLOSED_STATES = ISSUE_STATES.filter(isClosed);

const STATE_ALIASES: Record<string, IssueState> = {
  cancelled: "canceled",
  wont_do: "canceled",
  duplicate: "canceled",
  completed: "done",
  closed: "done",
  merged: "done",
  doing: "in_progress",
  started: "in_progress",
  progress: "in_progress",
  review: "in_review",
  triage: "backlog",
  later: "backlog",
  to_do: "todo",
  open: "todo",
};

/** "In Progress", "in-progress" and "in_progress" are the same state; undefined when there is none of that name. */
export function stateFrom(text: string): IssueState | undefined {
  const s = text
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
  return (ISSUE_STATES as readonly string[]).includes(s) ? (s as IssueState) : STATE_ALIASES[s];
}

/** By number: 0 none, 1 urgent, 2 high, 3 medium, 4 low. */
export const PRIORITY_NAMES = ["none", "urgent", "high", "medium", "low"] as const;

export const MAX_ISSUE_TITLE = 300;
export const MAX_ISSUE_BODY = 100_000;
export const MAX_ISSUE_COMMENT = 50_000;
export const MAX_ISSUE_LABELS = 20;
/** Pictures in issues. */
export const MAX_ISSUE_FILE_BYTES = 15 * 1024 * 1024;
/** What a picture in an issue may be: kinds that a browser draws and that hold no scripts (so no SVG). */
export const ISSUE_FILE_TYPES: Readonly<Record<string, string>> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
};

// --- Keys ---

export const TRACKER_KEY = /^[A-Z][A-Z0-9]{1,9}$/;
export const trackerKeySchema = z
  .string()
  .transform((k) => k.trim().toUpperCase())
  .pipe(z.string().regex(TRACKER_KEY, "a key is 2 to 10 letters and digits, starting with a letter, e.g. HAR"));

/** A key for a project that has none yet: the initials of three or more words, else its first three letters. */
export function suggestKey(project: string): string {
  const words = project
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .split(/[^A-Za-z0-9]+/)
    .filter((w) => /^[A-Za-z]/.test(w));
  const key = words.length >= 3 ? words.map((w) => w[0]).join("") : words.join("").slice(0, 3);
  return key.length >= 2 ? key.toUpperCase().slice(0, 10) : "ISS";
}

export interface IssueRef {
  key: string;
  number: number;
}

/** "har-12", "HAR-12" or an address that ends in /issues/HAR-12 (or Linear's /issue/HAR-12/…). */
export function issueRef(text: string): IssueRef | undefined {
  const t = text.trim();
  const m =
    /^#?([A-Za-z][A-Za-z0-9]{1,9})-(\d{1,7})$/.exec(t) ??
    /^https?:\/\/[^\s]+\/issues?\/([A-Za-z][A-Za-z0-9]{1,9})-(\d{1,7})(?:[/?#][^\s]*)?$/.exec(t);
  return m ? { key: m[1]!.toUpperCase(), number: Number(m[2]) } : undefined;
}

export const issueRefSchema = z.string().transform((t, ctx) => {
  const r = issueRef(t);
  if (!r) {
    ctx.addIssue({ code: "custom", message: `"${t.slice(0, 40)}" is not an issue; write one as HAR-12` });
    return z.NEVER;
  }
  return r;
});

// --- What is sent ---

export const issueStateSchema = z.string().transform((t, ctx) => {
  const s = stateFrom(t);
  if (!s) {
    ctx.addIssue({
      code: "custom",
      message: `there is no state "${t.slice(0, 40)}"; use ${Object.values(STATE_NAMES).join(", ")}`,
    });
    return z.NEVER;
  }
  return s;
});

export const prioritySchema = z.union([z.number(), z.string()]).transform((p, ctx) => {
  const n =
    typeof p === "number"
      ? p
      : /^\d$/.test(p.trim())
        ? Number(p)
        : (PRIORITY_NAMES as readonly string[]).indexOf(p.trim().toLowerCase());
  if (!Number.isInteger(n) || n < 0 || n > 4) {
    ctx.addIssue({ code: "custom", message: `a priority is ${PRIORITY_NAMES.join(", ")}` });
    return z.NEVER;
  }
  return n;
});

/** A label of an issue: a word or a few, as written ("Bug", "監視・運用"). */
export const issueLabelSchema = z
  .string()
  .transform((l) => l.replace(/\s+/g, " ").trim())
  .pipe(
    z
      .string()
      .min(1, "a label is empty")
      .max(40, "a label is at most 40 characters")
      .regex(/^[^,\u0000-\u001f\u007f]+$/, "a label has no commas"),
  );

const labels = z.array(issueLabelSchema).max(MAX_ISSUE_LABELS, `at most ${MAX_ISSUE_LABELS} labels`);
const refs = z.array(issueRefSchema).max(50);
const title = z
  .string()
  .transform((t) => t.replace(/\s+/g, " ").trim())
  .pipe(
    z
      .string()
      .min(1, "an issue needs a title")
      .max(MAX_ISSUE_TITLE, `a title is at most ${MAX_ISSUE_TITLE} characters`),
  );
/** Line ends as this site keeps them, whatever computer the text was written on. */
const written = z.string().transform((t) => t.replace(/\r\n?/g, "\n"));
const body = written.pipe(z.string().max(MAX_ISSUE_BODY, `a description is at most ${MAX_ISSUE_BODY} characters`));
const branch = z
  .string()
  .trim()
  .max(250)
  .regex(/^[^\s~^:?*[\\]*$/, "that is not a branch's name");
export const issueCommentBody = written.pipe(
  z
    .string()
    .trim()
    .min(1, "the comment is empty")
    .max(MAX_ISSUE_COMMENT, `a comment is at most ${MAX_ISSUE_COMMENT} characters`),
);
/** What the owner can pick from when something is to be decided: there is nothing to pick without a question. */
const choices = z
  .array(
    z
      .string()
      .transform((t) => t.replace(/\s+/g, " ").trim())
      .pipe(z.string().min(1, "a choice is empty").max(300, "a choice is at most 300 characters")),
  )
  .max(8, "at most 8 choices");
export const webAddress = z
  .string()
  .trim()
  .max(2000)
  .regex(/^https?:\/\/[^\s<>"]+$/i, "a link is an http or https address");
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "a day is written 2027-01-31");
const NO_QUESTION = "choices are for a question; there is none";

export const issueCreateSchema = z
  .object({
    project: projectSchema,
    /** Starts the project's issues when it has none yet: HAR for HAR-1, HAR-2, … */
    key: trackerKeySchema.optional(),
    title,
    body: body.optional(),
    state: issueStateSchema.optional(),
    priority: prioritySchema.optional(),
    labels: labels.optional(),
    parent: issueRefSchema.optional(),
    milestone: z.string().trim().min(1).max(100).optional(),
    branch: branch.optional(),
    blocks: refs.optional(),
    blocked_by: refs.optional(),
    related: refs.optional(),
    /** Pages, documents and other addresses that belong to it. */
    links: z
      .array(z.object({ url: webAddress, title: z.string().trim().max(300).optional() }))
      .max(50)
      .optional(),
    /** What the owner has to decide before it can go on, and what there is to choose from. */
    decision: issueCommentBody.optional(),
    choices: choices.optional(),
  })
  .refine((i) => !i.choices?.length || i.decision !== undefined, NO_QUESTION);
export type IssueCreate = z.infer<typeof issueCreateSchema>;

export const issueUpdateSchema = z
  .object({
    title: title.optional(),
    body: body.optional(),
    /** The body the new one was written from. When it changed since, both changes are merged, or refused if they clash. */
    base: written.pipe(z.string().max(MAX_ISSUE_BODY)).optional(),
    state: issueStateSchema.optional(),
    priority: prioritySchema.optional(),
    /** All of its labels, or some to add and to take off. */
    labels: labels.optional(),
    add_labels: labels.optional(),
    remove_labels: labels.optional(),
    parent: issueRefSchema.nullable().optional(),
    milestone: z.string().trim().min(1).max(100).nullable().optional(),
    branch: branch.nullable().optional(),
    /** Start it although somebody works on it on another branch. */
    take: z.boolean().optional(),
    blocks: refs.optional(),
    blocked_by: refs.optional(),
    related: refs.optional(),
    duplicate_of: issueRefSchema.optional(),
    /** Issues it is no longer linked with, whatever the link was. */
    unlink: refs.optional(),
    links: z
      .array(z.object({ url: webAddress, title: z.string().trim().max(300).optional() }))
      .max(50)
      .optional(),
    remove_links: z.array(webAddress).max(50).optional(),
    /** Task boxes of the description to tick, or to clear, by their text. */
    check: z.array(z.string().trim().min(1).max(1000)).max(100).optional(),
    uncheck: z.array(z.string().trim().min(1).max(1000)).max(100).optional(),
    /** A question for the owner, and what there is to choose from; null: nothing is left to decide, whatever was asked. */
    decision: issueCommentBody.nullable().optional(),
    choices: choices.optional(),
    /** The owner puts it among what they have to decide, without a question. */
    waiting: z.literal(true).optional(),
  })
  .refine(
    (u) => Object.entries(u).some(([k, v]) => k !== "base" && k !== "take" && v !== undefined),
    "there is nothing to change",
  )
  .refine((u) => !u.choices?.length || typeof u.decision === "string", NO_QUESTION);
export type IssueUpdate = z.infer<typeof issueUpdateSchema>;

export const issueCommentSchema = z
  .object({
    body: issueCommentBody,
    reply_to: z.string().max(40).optional(),
    /** It asks the owner to decide something: the issue waits for them, at the top of the list. */
    ask: z.boolean().optional(),
    choices: choices.optional(),
    /** The person whose computer this is wrote it (in Agent Deck, or with --as-me), not an agent. */
    as_me: z.boolean().optional(),
    /**
     * With as_me, by the owner: it decides the question that `reply_to` names. `as_of` tells which text of the question
     * was read (IssueQuestion), so that a Yes never falls on another question, or on one that was rewritten meanwhile.
     */
    decides: z.boolean().optional(),
    as_of: z.string().max(40).optional(),
    /** An agent tells what was decided elsewhere: the question it replies to is settled; without reply_to, all that is asked. */
    settles: z.boolean().optional(),
  })
  .refine((c) => !c.choices?.length || c.ask === true, NO_QUESTION);
export type IssueCommentInput = z.infer<typeof issueCommentSchema>;

export const issueFileSchema = z.object({
  project: projectSchema,
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  name: z.string().trim().min(1).max(200),
});

export const milestoneSchema = z.object({
  project: projectSchema,
  name: z
    .string()
    .transform((t) => t.replace(/\s+/g, " ").trim())
    .pipe(z.string().min(1, "a milestone needs a name").max(100)),
  rename: z.string().trim().min(1).max(100).optional(),
  body: body.optional(),
  due: day.nullable().optional(),
  closed: z.boolean().optional(),
});
export type MilestoneInput = z.infer<typeof milestoneSchema>;

/** What a webhook of GitHub's listens to: a repository ("my-org/app", or its address), or all those of an owner ("my-org"). */
export const hookSourceSchema = z
  .string()
  .transform((t) =>
    t
      .trim()
      .replace(/^https:\/\/github\.com\//i, "")
      .replace(/\/$/, "")
      .replace(/\.git$/, ""),
  )
  .pipe(
    z
      .string()
      .max(200)
      .regex(
        /^[A-Za-z0-9][A-Za-z0-9-]*(?:\/[\w.-]+)?$/,
        "name a repository (my-org/app), or whose repositories (my-org)",
      ),
  );

/** A pull request as GitHub describes it, down to what issues need; from its webhook or from `gh`. */
export const pullSchema = z.object({
  url: z.string().regex(/^https:\/\/[^\s/]+\/[^\s/]+\/[^\s/]+\/pull\/\d+$/, "that is not a pull request's address"),
  title: z.string().max(1000),
  body: z.string().max(300_000).nullable().optional(),
  branch: z.string().max(300),
  state: z.enum(["draft", "open", "merged", "closed"]),
  /** Who did it, for the history: "GitHub" when unknown. */
  by: z.string().max(100).optional(),
  /** When GitHub last changed it, so that news that arrives late does not undo newer news. */
  at: z.string().max(40).optional(),
  /** When it was opened, merged or closed, for one told of long after: what somebody has set by hand since then stays. */
  since: z.string().max(40).optional(),
  /** False when it goes into a branch other than the repository's default one: merging it there ends nothing. */
  into_default: z.boolean().optional(),
});
export type Pull = z.infer<typeof pullSchema>;

/** Issues brought from another tracker, with their numbers, times and authors: in batches, then what links them. */
export const issueImportSchema = z.object({
  project: projectSchema,
  key: trackerKeySchema,
  /** The tracker they are from: "linear". */
  from: z.string().regex(/^[a-z]{2,20}$/),
  /** The highest number that comes: an issue made here meanwhile gets a higher one. */
  highest: z.number().int().positive().max(9_999_999).optional(),
  milestones: z
    .array(
      z.object({
        id: z.string().max(100),
        name: z.string().trim().min(1).max(100),
        body: body.optional(),
        due: day.nullable().optional(),
        closed_at: z.string().nullable().optional(),
        created_at: z.string(),
      }),
    )
    .max(200)
    .optional(),
  issues: z
    .array(
      z.object({
        id: z.string().min(1).max(100),
        number: z.number().int().positive().max(9_999_999),
        title: z.string().min(1).max(1000),
        body,
        state: issueStateSchema,
        priority: prioritySchema,
        labels,
        decision_at: z.string().nullable().optional(),
        milestone: z.string().max(100).nullable().optional(),
        branch: z.string().max(250).nullable().optional(),
        author: z.string().max(200),
        created_at: z.string(),
        updated_at: z.string(),
        started_at: z.string().nullable().optional(),
        closed_at: z.string().nullable().optional(),
        refs: z
          .array(
            z.object({
              url: webAddress,
              kind: z.enum(["pull", "commit", "page", "link"]),
              title: z.string().max(1000).nullable().optional(),
              state: z.enum(["draft", "open", "merged", "closed"]).nullable().optional(),
              closes: z.boolean().optional(),
            }),
          )
          .max(200),
        comments: z
          .array(
            z.object({
              id: z.string().min(1).max(100),
              reply_to: z.string().max(100).nullable().optional(),
              author: z.string().max(200),
              body: z.string().max(MAX_ISSUE_BODY),
              created_at: z.string(),
              edited_at: z.string().nullable().optional(),
            }),
          )
          .max(500),
      }),
    )
    // Each is a batch of its own, and Cloudflare's free plan lets a request ask the database 50 times.
    .max(20)
    .optional(),
  /** Once all issues are there: all that hold between them, by their ids there. What was brought before and is not among them goes. */
  relations: z
    .object({
      parents: z.array(z.object({ child: z.string().max(100), parent: z.string().max(100) })).max(5000),
      links: z
        .array(
          z.object({
            from: z.string().max(100),
            to: z.string().max(100),
            kind: z.enum(["blocks", "related", "duplicate"]),
          }),
        )
        .max(5000),
    })
    .optional(),
});
export type IssueImport = z.infer<typeof issueImportSchema>;

/** What came of a portion of an import. */
export interface IssueImportReport {
  issues: number;
  comments: number;
  milestones: number;
  links: number;
  /** Issues changed here since they were brought, left as they are. */
  kept: string[];
  /** Keys that another issue has here already: those there were left out. */
  taken: string[];
}

// --- What is answered ---

export interface IssuePull {
  url: string;
  title: string | null;
  state: "draft" | "open" | "merged" | "closed" | null;
  /** Merging it ends the issue. */
  closes: boolean;
}

/** Something the owner has to decide. */
export interface IssueQuestion {
  /** The comment that asks it. */
  id: string;
  body: string;
  choices: string[];
  author: string;
  asked_at: string;
  /** Changes with its text: an answer names it. */
  as_of: string;
}

export interface IssueSummary {
  key: string;
  url: string;
  project: string;
  title: string;
  state: IssueState;
  /** 1 urgent … 4 low, 0 none. */
  priority: number;
  labels: string[];
  /** Since when it waits for the owner's decision, and what is asked: none when they put it on top themselves. */
  decision_since: string | null;
  questions: IssueQuestion[];
  milestone: string | null;
  parent: string | null;
  branch: string | null;
  /** The issues that have to be done first and are not. */
  blocked_by: string[];
  pulls: IssuePull[];
  /** Task boxes in the description. */
  boxes: { done: number; total: number } | null;
  /** The issues it is made of. */
  parts: { done: number; total: number } | null;
  comments: number;
  created_at: string;
  updated_at: string;
  closed_at: string | null;
}

export interface IssueLinked {
  key: string;
  url: string;
  title: string;
  state: IssueState;
}

export interface IssueCommentView {
  id: string;
  reply_to: string | null;
  author: string;
  /** Written by an agent, not a person. */
  by_agent: boolean;
  /** Written by the owner of the site. */
  by_owner: boolean;
  /** For a person's comment that came through their computer (not this site's pages): its name. */
  via: string | null;
  /** For an agent's comment: the person whose agent it is. */
  agent_of: string | null;
  body: string;
  /** It asks the owner to decide something, what they can choose from, and whether that is settled. */
  asks: boolean;
  choices: string[];
  settled: boolean;
  /** The owner decided with it. */
  answers: boolean;
  created_at: string;
  edited_at: string | null;
}

export interface IssueDetail extends IssueSummary {
  body: string;
  author: string;
  by_agent: boolean;
  started_at: string | null;
  parent_issue: IssueLinked | null;
  parts_list: IssueLinked[];
  blocks: IssueLinked[];
  blocked_by_list: IssueLinked[];
  related: IssueLinked[];
  duplicate_of: IssueLinked[];
  duplicates: IssueLinked[];
  /** Pages of this site, and other addresses, that belong to it. */
  links: { url: string; title: string | null; kind: "commit" | "page" | "link" }[];
  comment_list: IssueCommentView[];
}

/** What a change answers: the issue as it stands now, and what else there is to say. */
export interface IssueChangeResponse {
  issue: IssueSummary;
  notes: string[];
}

export interface IssueListResponse {
  issues: IssueSummary[];
  /** How many there are in each state, with the same filters but for the state. */
  counts: Record<IssueState, number>;
  /** More than `limit` match. */
  more: boolean;
}

export interface TrackerSummary {
  project: string;
  key: string;
  url: string;
  open: number;
  /** How many of them wait for the owner's decision. */
  deciding: number;
  milestones: { name: string; due: string | null; closed: boolean; done: number; total: number }[];
  labels: string[];
}

/** Where GitHub tells the site what happens to pull requests, and whose issues that moves. */
export interface HookSummary {
  id: string;
  /** A repository (my-org/app), or whose repositories (my-org). */
  source: string;
  /** Null: every project's. */
  project: string | null;
  /** What GitHub's webhook is given as its address. */
  url: string;
  /** Where the owner says yes. Null: they did. */
  approve_url: string | null;
  /** What GitHub signs with: only for the computer that asked, once the owner said yes. */
  secret?: string;
  /** The last thing that GitHub sent, and what came of it. */
  last_at: string | null;
  last_result: string | null;
}

// --- Task boxes ---

const BOX = /^(\s*(?:[-*+]|\d{1,9}[.)])\s+\[)([ xX])(\]\s+)([^]*)$/;
const FENCE = /^\s{0,3}(`{3,}|~{3,})[^`]*$/;

export interface TaskBox {
  /** Its line in the text, from 0. */
  line: number;
  text: string;
  done: boolean;
}

/** The task boxes of a Markdown text, but for what only looks like one inside a code block. */
export function taskBoxes(md: string): TaskBox[] {
  const out: TaskBox[] = [];
  let fence = "";
  md.split("\n").forEach((l, line) => {
    const f = FENCE.exec(l)?.[1];
    if (fence) {
      if (f && f[0] === fence[0] && f.length >= fence.length && l.trim() === f) fence = "";
      return;
    }
    if (f) {
      fence = f;
      return;
    }
    const m = BOX.exec(l);
    if (m) out.push({ line, text: m[4]!.trim(), done: m[2] !== " " });
  });
  return out;
}

const plain = (s: string): string =>
  s
    .replace(/[*_`~\\]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

/** Ticks (or clears) the boxes that have these texts, or the start or a part of one. What fits no box, or several, is told. */
export function setBoxes(md: string, wanted: string[], done: boolean): { md: string; problems: string[] } {
  const lines = md.split("\n");
  const boxes = taskBoxes(md).map((b) => ({ ...b, plain: plain(b.text) }));
  const problems: string[] = [];
  for (const w of wanted) {
    const q = plain(w);
    const same = boxes.filter((b) => b.plain === q);
    const fit = same.length ? same : boxes.filter((b) => b.plain.includes(q));
    if (fit.length === 1) lines[fit[0]!.line] = withBox(lines[fit[0]!.line]!, done);
    else
      problems.push(
        fit.length
          ? `"${w}" fits ${fit.length} task boxes; write more of the one you mean`
          : `no task box says "${w}"${
              boxes.length
                ? `; there are: ${boxes
                    .map((b) => b.text)
                    .join(" / ")
                    .slice(0, 600)}`
                : ", and the description has none"
            }`,
      );
  }
  return { md: lines.join("\n"), problems };
}

/** A line with its task box ticked or cleared. */
export function withBox(line: string, done: boolean): string {
  const m = BOX.exec(line);
  return m ? `${m[1]}${done ? "x" : " "}${m[3]}${m[4]}` : line;
}

// --- Which issues a pull request (or a commit) is for ---

/** closes: merging ends the issue. contributes: it belongs to the issue, which goes on after it. relates: it is only linked. */
export type PullRelation = "closes" | "contributes" | "relates";

const CLOSING =
  "close[sd]?|closing|fix(?:e[sd])?|fixing|resolve[sd]?|resolving|complete[sd]?|completing|implement(?:s|ed|ing)?|linear issue";
const CONTRIBUTING = "refs?|references|part of|contributes to|towards?";
const RELATING = "relates to|related to";
const SKIPPING = "skip|ignore";
/** "har-2.3.1" is a version. */
const KEY = "[a-z][a-z0-9]{1,9}-\\d{1,7}(?![a-z0-9]|\\.\\d)";
/** What an address is made of. A bracket or a letter of another script ends it, as in "…/HAR-6（HAR-7 is another）". */
const IN_ADDRESS = "[\\w\\-.~:/?#@!$&'*+;=%]";
/** An issue's address. Only its /issue/<KEY> names one: what comes after is a title, which may name others. */
const issueAddress = (group: "(" | "(?:"): string =>
  `https?:\\/\\/${IN_ADDRESS}{1,300}?\\/issues?\\/${group}${KEY})(?:[/?#]${IN_ADDRESS}{0,2000})?`;
/** An issue as a text names it: a link whose words begin with it, "[HAR-6: Pay](https://…)", its address, or "HAR-6". */
const oneIssue = (group: "(" | "(?:"): string =>
  `(?:\\[${group}${KEY})[^\\]\\n]{0,300}\\]\\([^)\\s]{0,2000}\\)|[[#]?(?:${issueAddress(group)}|${group}${KEY})))`;
/** On one line: a heading "What this fixes" says nothing about the issue that the next paragraph begins with. */
const GAP = "[^\\S\\n]{0,20}";
const NAMED = new RegExp(
  `(?<![\\w-])(${CLOSING}|${CONTRIBUTING}|${RELATING}|${SKIPPING})(?![\\w-])${GAP}[:：]?${GAP}(${oneIssue("(?:")}(?:${GAP}(?:,${GAP}and\\b|and\\b|[,，、・&/と])${GAP}${oneIssue("(?:")})*)`,
  "gi",
);
const EACH = new RegExp(oneIssue("("), "gi");
const KEYS = new RegExp(`(?<![a-z0-9])(${KEY})`, "gi");
const ADDRESS = new RegExp(`https?:\\/\\/${IN_ADDRESS}*`, "gi");
const ISSUE_ADDRESS = new RegExp(issueAddress("("), "i");

/** "har-012" → "HAR-12" */
const normal = (key: string): string => {
  const dash = key.lastIndexOf("-");
  return `${key.slice(0, dash).toUpperCase()}-${Number(key.slice(dash + 1))}`;
};

/** The keys that stand in a title: by themselves, or as an issue's address. */
function keysIn(text: string): string[] {
  const keys: string[] = [];
  const rest = text.replace(ADDRESS, (url) => {
    const key = ISSUE_ADDRESS.exec(url)?.[1];
    if (key) keys.push(normal(key));
    return " ";
  });
  for (const m of rest.matchAll(KEYS)) keys.push(normal(m[1]!));
  return keys;
}

const relationOf = (word: string): PullRelation | "skip" => {
  const is = (words: string) => new RegExp(`^(?:${words})$`, "i").test(word);
  return is(CLOSING) ? "closes" : is(CONTRIBUTING) ? "contributes" : is(RELATING) ? "relates" : "skip";
};
const STRENGTH = { relates: 1, contributes: 2, closes: 3, skip: 4 } as const;

/** "This does not close HAR-1" */
const NOT = /(?:\b(?:not|never|without)|n['’]t)(?:\s(?:yet|fully|completely))?\s$/i;
/** A pull request (or commit) that takes another one back. */
const REVERT = /^\s*Revert "/;

/** A Markdown text without its comments (a template's "<!-- Closes HAR-1 -->"), its code and its bold marks. */
function proseOf(text: string): string {
  let shown = "";
  for (let at = 0; at < text.length; ) {
    const open = text.indexOf("<!--", at);
    if (open < 0) {
      shown += text.slice(at);
      break;
    }
    shown += `${text.slice(at, open)} `;
    const close = text.indexOf("-->", open);
    if (close < 0) break;
    at = close + 3;
  }
  let fence = "";
  const lines: string[] = [];
  for (const l of shown.split("\n")) {
    const f = FENCE.exec(l)?.[1];
    if (fence) {
      if (f && f[0] === fence[0] && f.length >= fence.length && l.trim() === f) fence = "";
    } else if (f) fence = f;
    else lines.push(l.replace(/`[^`]*`/g, " ").replace(/\*\*|__/g, ""));
  }
  return lines.join("\n");
}

/** What a text says about issues in so many words ("Closes HAR-1, HAR-2", "Part of HAR-26"), by key. */
function namedIssues(text: string): Map<string, PullRelation | "skip"> {
  const out = new Map<string, PullRelation | "skip">();
  const prose = proseOf(text);
  for (const m of prose.matchAll(NAMED)) {
    const said = relationOf(m[1]!.replace(/\s+/g, " "));
    const relation =
      said === "closes" && NOT.test(prose.slice(Math.max(0, m.index - 24), m.index)) ? "contributes" : said;
    for (const k of m[2]!.matchAll(EACH)) {
      const key = normal(k[1] ?? k[2] ?? k[3]!);
      const was = out.get(key);
      if (!was || STRENGTH[relation] > STRENGTH[was]) out.set(key, relation);
    }
  }
  return out;
}

/**
 * The issues a pull request is for, as Linear reads them: one in the branch's name or the title ends when it is
 * merged; the title and the description can say otherwise ("Closes", "Part of", "Related to", "Skip"), and what they
 * say counts. One that takes another back names that one's issues in its branch and title, and ends none of them.
 * `known`: the keys that projects have, so that "utf-8" and "fix-2" are not taken for issues.
 */
export function pullIssues(
  pull: { title: string; body?: string | null; branch: string },
  known: Iterable<string>,
): Map<string, PullRelation> {
  const keys = new Set(known);
  const said = namedIssues(`${pull.title}\n${pull.body ?? ""}`);
  const out = new Map<string, PullRelation>();
  const isKnown = (key: string) => keys.has(key.slice(0, key.lastIndexOf("-")));
  const revert = REVERT.test(pull.title) || /^revert-\d+-/.test(pull.branch);
  for (const key of [...keysIn(pull.branch), ...keysIn(pull.title)])
    if (isKnown(key) && !said.has(key)) out.set(key, revert ? "relates" : "closes");
  for (const [key, relation] of said) if (relation !== "skip" && isKnown(key)) out.set(key, relation);
  return out;
}

/** The issues a commit's message names in so many words; a bare number in it is not enough. */
export function commitIssues(message: string, known: Iterable<string>): Map<string, PullRelation> {
  const keys = new Set(known);
  const out = new Map<string, PullRelation>();
  if (REVERT.test(message)) return out;
  for (const [key, relation] of namedIssues(message))
    if (relation !== "skip" && keys.has(key.slice(0, key.lastIndexOf("-")))) out.set(key, relation);
  return out;
}

/** The ids of this site's pages that a text links to. */
export function pageIdsIn(text: string, origin: string): string[] {
  const host = origin.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return [
    ...new Set(
      [...text.matchAll(new RegExp(`(?:${host}|\\]\\(<?)/a/([0-9a-z]{16})(?![0-9a-z])`, "g"))].map((m) => m[1]!),
    ),
  ].slice(0, 100);
}
