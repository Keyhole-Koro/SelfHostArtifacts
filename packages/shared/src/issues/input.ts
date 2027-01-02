/** What the site takes about issues, from agents and from the forms of its pages. */
import { z } from "zod";
import { HOSTNAME, oneLine, projectSchema } from "../manifest.ts";
import {
  body,
  branch,
  checkedBy,
  choice,
  choosing,
  day,
  deck,
  isAboutNothing,
  isAChoice,
  issueCommentBody,
  issueKey,
  issueKeys,
  labels,
  links,
  milestone,
  milestoneName,
  NO_CHOICE,
  NO_QUESTION,
  priority,
  pullState,
  state,
  title,
  trackerKeySchema,
  tries,
  webAddress,
  workAgent,
  workName,
  workSession,
  written,
} from "./fields.ts";
import { MAX_ISSUE_BODY } from "./limits.ts";
import { isRunName, RUN_NAME_IS, STEP_NAME_IS } from "./runs.ts";
import { MAX_WORK } from "./work.ts";

export const issueCreateSchema = z
  .object({
    project: projectSchema,
    /** Starts the project's issues when it has none yet: HAR for HAR-1, HAR-2, … */
    key: trackerKeySchema.optional(),
    title,
    body: body.optional(),
    state: state.optional(),
    priority: priority.optional(),
    labels: labels.optional(),
    parent: issueKey.optional(),
    milestone: milestone.optional(),
    branch: branch.optional(),
    blocks: issueKeys.optional(),
    blocked_by: issueKeys.optional(),
    related: issueKeys.optional(),
    links: links.optional(),
    /** What the owner has to decide before it can go on, and what there is to choose from. */
    decision: issueCommentBody.optional(),
    ...choosing,
  })
  .refine((issue) => !isAboutNothing(issue, issue.decision !== undefined), NO_QUESTION)
  .refine(isAChoice, NO_CHOICE);
export type IssueCreate = z.infer<typeof issueCreateSchema>;

/** Some of the boxes, by their texts. */
const boxes = z.array(z.string().trim().min(1).max(1000)).max(100);

export const issueUpdateSchema = z
  .object({
    title: title.optional(),
    body: body.optional(),
    /** The body the new one was written from. When it changed since, both changes are merged, or refused if they clash. */
    base: written.pipe(z.string().max(MAX_ISSUE_BODY)).optional(),
    state: state.optional(),
    priority: priority.optional(),
    /** All of its labels, or some to add and to take off. */
    labels: labels.optional(),
    add_labels: labels.optional(),
    remove_labels: labels.optional(),
    parent: issueKey.nullable().optional(),
    milestone: milestone.nullable().optional(),
    branch: branch.nullable().optional(),
    /** Start it although somebody works on it on another branch. */
    take: z.boolean().optional(),
    blocks: issueKeys.optional(),
    blocked_by: issueKeys.optional(),
    related: issueKeys.optional(),
    duplicate_of: issueKey.optional(),
    /** Issues it is no longer linked with, whatever the link was. */
    unlink: issueKeys.optional(),
    links: links.optional(),
    remove_links: z.array(webAddress).max(50).optional(),
    /** Task boxes of the description to tick, or to clear. */
    check: boxes.optional(),
    uncheck: boxes.optional(),
    /** A question for the owner, and what there is to choose from; null: nothing is left to decide, whatever was asked. */
    decision: issueCommentBody.nullable().optional(),
    ...choosing,
    /** The owner puts it among what they have to decide, without a question. */
    waiting: z.literal(true).optional(),
    /** Hands over what was made: the issue is in review, and whoever receives it reads this. It is kept as a comment. */
    report: issueCommentBody.optional(),
    /** With a report: that somebody else has looked at it before, and what came of that. */
    checked: checkedBy.optional(),
    /**
     * What only a person can tell of what was made, all of it, in the order in which they try it. What was there in the same
     * words keeps what was said of it. What was not right is to be tried anew with the next report.
     */
    tries: tries.optional(),
  })
  .refine(
    (update) => Object.entries(update).some(([k, v]) => k !== "base" && k !== "take" && v !== undefined),
    "there is nothing to change",
  )
  .refine((update) => !isAboutNothing(update, typeof update.decision === "string"), NO_QUESTION)
  .refine(isAChoice, NO_CHOICE)
  .refine(
    (update) => update.checked === undefined || update.report !== undefined,
    "checked goes with a report: it says who has looked at what the report hands over",
  );
export type IssueUpdate = z.infer<typeof issueUpdateSchema>;

export const issueCommentSchema = z
  .object({
    body: issueCommentBody,
    reply_to: z.string().max(40).optional(),
    /** It asks for a decision of whoever receives the issue, or of the owner alone (for_owner): it waits at the top of their list. */
    ask: z.boolean().optional(),
    ...choosing,
    /** The person whose computer this is wrote it (with --as-me, or in a program that shows the issues), not an agent. */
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
  .refine((comment) => !isAboutNothing(comment, comment.ask === true), NO_QUESTION)
  .refine(isAChoice, NO_CHOICE);
export type IssueCommentInput = z.infer<typeof issueCommentSchema>;

/**
 * What a comment says from now on and, for a question, what one can pick from and whether only the owner can. What is not there stays as it is, so
 * only the site can tell whether something that is recommended alone is one of the choices.
 */
export const issueCommentEditSchema = z
  .object({ body: issueCommentBody.optional(), ...choosing })
  .refine((edit) => Object.values(edit).some((it) => it !== undefined), "there is nothing to change")
  .refine((edit) => !edit.choices || isAChoice(edit), NO_CHOICE);
export type IssueCommentEdit = z.infer<typeof issueCommentEditSchema>;

/** A picture whose file has been uploaded. */
export const issueFileSchema = z.object({
  project: projectSchema,
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  name: z.string().trim().min(1).max(200),
});

/** Makes a milestone, or changes the one of that name. */
export const milestoneSchema = z.object({
  project: projectSchema,
  name: milestoneName,
  rename: milestone.optional(),
  body: body.optional(),
  due: day.nullable().optional(),
  closed: z.boolean().optional(),
});
export type MilestoneInput = z.infer<typeof milestoneSchema>;

/**
 * What a program tells of one of its conversations that works on an issue. What is not there stays as it was told
 * before, and null takes it away.
 */
export const issueWorkSchema = z.object({
  session: workSession,
  /** asking, waiting, working or idle; ended: the conversation is closed. The site says what is wrong with another word. */
  state: z.string().max(40),
  name: workName.nullable().optional(),
  agent: workAgent.nullable().optional(),
  branch: branch.nullable().optional(),
  /** Where other devices open the program: its origin. */
  deck: deck.nullable().optional(),
  /** The project of the folder that the conversation is in: a report for an issue of another project is a mistake. */
  project: projectSchema.optional(),
  /**
   * When the program saw this state, in milliseconds: an older report that arrives later changes nothing. A time in seconds
   * would be a day of January 1970, and is refused.
   */
  at: z.number().int().min(1e12, "at is a time in milliseconds, as Date.now() gives it").max(8e15).optional(),
});
export type IssueWorkInput = z.infer<typeof issueWorkSchema>;

/** One of all conversations of a computer: what is told of it, and the key of its issue. */
export const issueWorkOfAllSchema = issueWorkSchema.extend({ key: issueKey });
export type IssueWorkOfAll = z.infer<typeof issueWorkOfAllSchema>;

/**
 * All conversations of a computer that work on issues, for one Deck: those that it had told and that are not here end.
 * Each of them is read by itself (issueWorkOfAllSchema): one that is of the wrong form is left out, and the others count.
 * So here each only has to say which conversation it is: the answer names it by that.
 */
export const issueWorkAllSchema = z.object({
  deck: deck.nullable().optional(),
  sessions: z
    .array(z.looseObject({ key: z.string(), session: z.string() }))
    .max(MAX_WORK, `at most ${MAX_WORK} conversations of a computer are on issues`),
});
export type IssueWorkAll = z.infer<typeof issueWorkAllSchema>;

/** Where one starts work on an issue on this computer: its Deck's address, or null for none. */
export const issueDeckSchema = z.object({ url: deck.nullable() });

/** So many projects can be named at a time. */
const projects = z.array(projectSchema).min(1).max(100);

/**
 * Of which projects the next issue may be; of any, when it does not say. `request`: a name for the question, of the
 * computer's own making. Asked again under the same name, as the answer was lost, it is given the same issue.
 */
export const issueNextSchema = z.object({
  projects: projects.optional(),
  request: z.string().min(1).max(100).optional(),
});

/** Of which projects a computer takes up reviewed issues by itself; null: of none. */
export const issueTakesSchema = z.object({ projects: projects.nullable() });

/** What a webhook of GitHub's listens to: a repository ("my-org/app", or its address), or all those of an owner ("my-org"). */
export const hookSourceSchema = z
  .string()
  .transform((text) =>
    text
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

const size = z.number().int().nonnegative();

/** A pull request as GitHub describes it, down to what issues need; from its webhook or from `gh`. */
export const pullSchema = z.object({
  url: z.string().regex(/^https:\/\/[^\s/]+\/[^\s/]+\/[^\s/]+\/pull\/\d+$/, "that is not a pull request's address"),
  title: oneLine.pipe(z.string().max(1000)),
  body: z.string().max(300_000).nullable().optional(),
  branch: z.string().max(300),
  state: pullState,
  /** Who did it, for the history: "GitHub" when unknown. */
  by: z.string().max(100).optional(),
  /** When GitHub last changed it, so that news that arrives late does not undo newer news. */
  at: z.string().max(40).optional(),
  /** When it was opened, merged or closed, for one told of long after: what somebody has set by hand since then stays. */
  since: z.string().max(40).optional(),
  /** False when it goes into a branch other than the repository's default one: merging it there ends nothing. */
  into_default: z.boolean().optional(),
  /** Its newest commit: what is pushed to it after somebody has received the issue, they have not seen. */
  head: z
    .string()
    .regex(/^[0-9a-f]{7,64}$/)
    .optional(),
  /** How much it changes: files, and the lines that come and go. */
  files: size.optional(),
  additions: size.optional(),
  deletions: size.optional(),
});
export type Pull = z.infer<typeof pullSchema>;

const runName = oneLine.pipe(
  z
    .string()
    .max(200)
    .refine((name) => isRunName(name), RUN_NAME_IS),
);
const stepName = oneLine.pipe(
  z
    .string()
    .max(200)
    .refine((name) => isRunName(name, { steps: true }), STEP_NAME_IS),
);

/** The file of a workflow, from the root of the repository; its name alone will do. */
const workflowFile = z
  .string()
  .trim()
  .max(200)
  .regex(
    /^(?:\.github\/workflows\/)?[\w-][\w.-]*\.ya?ml$/,
    "name the file of a workflow (.github/workflows/alerts.yml)",
  )
  .transform((file) => (file.includes("/") ? file : `.github/workflows/${file}`));

const RUN_PAGE_TITLE_IS =
  "a page about a run is called with {title}, which is the title of the issue: {title}: explained";
/** The page that a run of a workflow may write about what another one has found. */
const runPage = z.object({
  /** What it is called. What the run itself says is in the page only, as agents read the names of pages on an issue. */
  title: oneLine.pipe(
    z
      .string()
      .max(100)
      .regex(/^[^{}]*\{title\}[^{}]*$/, RUN_PAGE_TITLE_IS),
  ),
  /** The workflow that writes it, which may be the same one. */
  workflow: workflowFile,
  /** Where its links may lead. */
  hosts: z
    .array(
      z
        .string()
        .trim()
        .toLowerCase()
        .max(253)
        .refine((host) => HOSTNAME.test(host) && !host.startsWith("*"), "name each host by itself (github.com)"),
    )
    .max(20)
    .transform((hosts) => [...new Set(hosts)])
    .default([]),
});

/** Whose runs make issues, and what the owner is asked about each: they say yes to all of this, or no. */
export const runRuleSchema = z.object({
  project: projectSchema,
  source: hookSourceSchema.refine((source) => source.includes("/"), "name one repository (my-org/app)"),
  workflow: workflowFile,
  run_name: runName,
  /** What a run of the same workflow is called that says of an earlier one, by its {env} and {id}, that it is over. */
  over_name: runName.optional(),
  /** The same of one that says how far it is with it. Then the owner is asked once it cannot go on, not when a run ends. */
  step_name: stepName.optional(),
  /** How urgent its issues are. Those that are "urgent" are alarms (docs/issues.md). */
  priority: priority.optional(),
  labels: labels.optional(),
  question: choice,
  choices: choosing.choices,
  page: runPage.optional(),
});
export type RunRule = z.infer<typeof runRuleSchema>;

/** A page that a run sends, with the token by which GitHub says which run it is. */
export const runPageSchema = z.object({
  /** What the run is called whose issue the page is for. */
  run: oneLine.pipe(z.string().min(1).max(2000)),
  markdown: z.string().trim().min(1, "the page is empty"),
});
export type RunPage = z.infer<typeof runPageSchema>;

/** A run as GitHub tells of it, down to what an issue says of it. Nothing that a log, a commit or an agent says is in it. */
export const runSchema = z.object({
  path: z.string().max(500),
  run_number: z.number().int().positive(),
  display_title: oneLine.pipe(z.string().max(2000)),
  created_at: z.iso.datetime(),
  html_url: z
    .string()
    .max(500)
    .regex(/^https:\/\/[\w.-]+\/[\w.-]+\/[\w.-]+\/actions\/runs\/\d+$/, "that is not a run's address"),
  /** How it ended; null while it goes on. */
  conclusion: z.string().max(40).nullable(),
});
export type Run = z.infer<typeof runSchema>;
