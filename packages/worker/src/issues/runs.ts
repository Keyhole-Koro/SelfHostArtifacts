/**
 * Runs of a workflow on GitHub make issues, for the workflows that the owner has said yes to (run-rules.ts): one that looks
 * into an alert, say. That it began makes the issue, and that it ended asks the owner what is to be done. A check that has
 * found something can say later, with a run of another name, that it finds that no more, which closes the issue. Until then
 * runs can say how far it is: that it goes on by itself, that it is the owner's turn, or that it cannot go on.
 *
 * Agents read these issues and change code by them. So an issue says of a run only what GitHub itself has set, and its
 * title. That comes from the name of the run, hence only from one that nobody outside of the repository can start.
 *
 * GitHub may tell of a run twice, late, in the wrong order or not at all. Whatever comes first makes the issue, and
 * issue_runs keeps, by the id in the name of the run, that it is there and that the owner was asked.
 */
import { isClosed, type Run, type RunName, type RunStep, runNamed, runSchema } from "@codesk/shared";
import { URGENT } from "../alarms/alarms.ts";
import { raise } from "../alarms/store.ts";
import { daysBefore } from "../core/days.ts";
import { randomId } from "../core/encoding.ts";
import { all, allOf, batchIf, first, type Sql, sql } from "../core/sql.ts";
import { shortened } from "../core/text.ts";
import type { Work } from "../core/work.ts";
import { planIssue } from "./changes.ts";
import { question, remark } from "./comments.ts";
import { event, onGitHub } from "./history.ts";
import type { HookRow } from "./hooks.ts";
import { openQuestions, settle, waitAgain } from "./questions.ts";
import { ISSUE, ISSUES_BY_KEY, type IssueRow, keyOf, OPEN } from "./rows.ts";
import { type RunRuleRow, rulesFor } from "./run-rules.ts";
import { moveTo } from "./states.ts";
import { asItIs, issueById } from "./store.ts";
import { changing, untilWritten } from "./writing.ts";

interface Repo {
  id?: number;
  full_name?: string;
  default_branch?: string;
}

export interface RunEvent {
  action?: string;
  workflow_run?: { path?: string; event?: string; head_branch?: string | null; head_repository?: Repo | null };
  repository?: Repo;
}

/**
 * What starts a run that counts: the clock, or somebody who may write to the repository. The others can be somebody from
 * outside, who opens an issue or a pull request, and whose words the run may then be named after; or a push, which names
 * it after a commit.
 */
export const STARTS: readonly string[] = ["workflow_dispatch", "repository_dispatch", "schedule"];
/** So many runs a day are taken in for a project. Whatever rings without end is not to bury its other issues, nor an alarm. */
const MOST_A_DAY = 30;
const LONGEST_TITLE = 200;

/** A run by its rule: what an issue says of it, and what it is known by. */
interface Told {
  rule: RunRuleRow;
  run: Run;
  repository: Repo;
  /** "stg-142" */
  number: string;
  title: string;
  /** Its row in issue_runs, or that of the run that it says something of. */
  key: string;
  /** Without one, it has begun to look, or has found something. */
  says?: RunStep | "over";
  /** The address of the pull request that it is about. */
  pull?: string;
}

/** Without what is not seen, such as signs that turn the direction of writing or hide words. */
const seen = (text: string): string => text.replace(/\p{C}/gu, "");

/** By this issue_runs knows a run, and all that is said of it later. */
export const keyOfRun = ({ source, workflow }: RunRuleRow, { env, id }: Pick<RunName, "env" | "id">): string =>
  JSON.stringify([source.toLowerCase(), workflow, env ?? null, id]);

function toldBy(rule: RunRuleRow, run: Run, repository: Repo): Told | undefined {
  const called = (form: string | null) => (form === null ? undefined : runNamed(form, run.display_title));
  const over = called(rule.over_name);
  const name: RunName | undefined = over ?? called(rule.step_name) ?? called(rule.run_name);
  const title = name && shortened(seen(name.title), LONGEST_TITLE);
  if (!name || !title) return undefined;
  const { env, is, pull } = name;
  return {
    rule,
    run,
    repository,
    number: env ? `${env}-${run.run_number}` : `#${run.run_number}`,
    title,
    key: keyOfRun(rule, name),
    says: over ? "over" : is,
    // The one of its repository: nobody can lead the owner to another.
    pull: pull === undefined ? undefined : run.html_url.replace(/\/actions\/runs\/\d+$/, `/pull/${pull}`),
  };
}

/** The same words in every language. The number is code, so that PRD-142 is not taken for an issue. */
const about = ({ number, run }: Told): string =>
  `\`${number}\` · ${run.created_at.slice(0, 16).replace("T", " ")} UTC · ${run.html_url}`;

const itsRow = ({ rule, key }: Told): Sql => sql`project = ${rule.project} and run = ${key}`;

/**
 * The issue of a run: the one that it has already, an open one with the same title, which is told of the run, or a new one.
 * Undefined: there were too many today.
 */
function issueOf(work: Work, told: Told): Promise<string | undefined> {
  const { db, config } = work;
  const { rule, title, repository } = told;
  const { project, priority } = rule;
  const isAlarm = priority === URGENT;
  const isOpen = sql`i.project = ${project} and i.title = ${title} and i.deleted_at is null and i.state in ${OPEN}`;
  return untilWritten<string | undefined>(async () => {
    const [[known], [open], [today]] = await allOf(db, [
      sql<{ issue_id: string }>`select issue_id from issue_runs where ${itsRow(told)}`,
      sql<IssueRow>`select ${ISSUE} from ${ISSUES_BY_KEY} where ${isOpen} order by i.number desc limit 1`,
      sql<{ n: number }>`select count(*) as n from issue_runs where project = ${project}
        and at > ${daysBefore(new Date(), 1)} and ${isAlarm ? sql`issue_id in (select issue_id from alarms)` : sql`true`}`,
    ]);
    if (known) return { result: known.issue_id };
    if (today!.n >= MOST_A_DAY) return { result: undefined };
    const by = onGitHub(work);
    const [issueId, at] = [open?.id ?? randomId(), new Date().toISOString()];
    // An issue that is there already becomes as urgent as what was found now.
    const rises = open && isAlarm && open.priority !== URGENT;
    const writes = open
      ? [
          sql`update issues set updated_at = ${at}, priority = ${rises ? URGENT : sql`priority`} where id = ${issueId}`,
          ...(rises ? [event({ issueId, by, at }, "priority", { from: open.priority, to: URGENT })] : []),
          ...remark(config.origins, { issueId, by, at }, about(told)),
        ]
      : await planIssue(
          work,
          issueId,
          project,
          { project, title, body: about(told), priority, labels: JSON.parse(rule.labels) },
          by,
        );
    // Two runs can come in the same moment: one of them is then planned again, and finds what the other has made.
    const done = await batchIf(
      db,
      sql`not exists (select 1 from issue_runs where ${itsRow(told)}) and ${
        open
          ? sql`exists (select 1 from issues i where i.id = ${issueId} and ${isOpen})`
          : sql`not exists (select 1 from issues i where ${isOpen})`
      }`,
      [
        ...writes,
        ...(isAlarm ? [raise(issueId, at, { watched: rule.over_name !== null })] : []),
        sql`insert into issue_runs (project, run, issue_id, at, repo_id, branch) values (${project}, ${told.key},
          ${issueId}, ${at}, ${repository.id ? String(repository.id) : null}, ${repository.default_branch ?? null})`,
      ],
    );
    return done && { result: issueId };
  }, `The issues of ${project} are being changed all the time. Try again.`);
}

/** Asks the owner about a run that has ended, once, and not while the same is being asked about the issue. */
async function askAbout(work: Work, told: Told, issue: IssueRow): Promise<void> {
  const { rule } = told;
  const by = onGitHub(work);
  await changing(
    work,
    issue,
    async (change) => {
      const { issue, fields, statements, at } = change;
      const waits = await first(work.db, sql`select 1 from issue_runs where ${itsRow(told)} and asked_at is null`);
      if (!waits || isClosed(issue.state)) return;
      statements.push(sql`update issue_runs set asked_at = ${at} where ${itsRow(told)}`);
      const open = await openQuestions(work.db, issue.id);
      if (open.some((q) => q.body === rule.question && !q.author_user && !q.author_device)) return;
      fields.decision_at = issue.decision_at ?? at;
      statements.push(...question(work.config.origins, change, rule.question, { choices: JSON.parse(rule.choices) }));
    },
    by,
  );
}

async function takeRun(work: Work, told: Told, hasEnded: boolean): Promise<string> {
  const id = await issueOf(work, told);
  if (!id) return `${told.number}: left out, as there were ${MOST_A_DAY} within a day`;
  const issue = await issueById(work.db, id);
  if (!issue) return `${told.number}: its issue was deleted`;
  // One that was cancelled has found out nothing, and another one often runs in its place.
  // Where runs say how far it is, those ask.
  if (hasEnded && told.run.conclusion !== "cancelled" && told.rule.step_name === null)
    await askAbout(work, told, issue);
  return `${told.number}: ${keyOf(await asItIs(work.db, id))}`;
}

/** Words in Markdown that are only words: what would be a mark or an address there is read as itself. */
const plain = (text: string): string => text.replace(/[\\`*_[\]<>]|:(?=\/\/)/g, "\\$&");

/**
 * How far it is with what a run has found. Each step is written down on the issue. One after which the owner has something
 * to do asks them, and the next takes that back: it goes on. GitHub may tell of an earlier step later; that changes nothing.
 */
async function takeStep(work: Work, told: Told): Promise<string> {
  const { db, config } = work;
  const { number, rule, run, title, says, pull = null } = told;
  const itsIssue = sql<{ issue_id: string }>`select issue_id from issue_runs where ${itsRow(told)}`;
  const known = await first(db, itsIssue);
  const issue = known && (await issueById(db, known.issue_id));
  if (!issue) return `${number}: a step, but there is no issue of it`;
  const by = onGitHub(work);
  await changing(
    work,
    issue,
    async (change) => {
      const { issue, issueId, statements, at } = change;
      const before = await first<{ asks: string | null }>(
        db,
        sql`select asks from issue_runs where ${itsRow(told)} and over_at is null and coalesce(step_n, 0) < ${run.run_number}`,
      );
      if (!before || isClosed(issue.state)) return;
      const asked = (await openQuestions(db, issue.id)).filter(({ id }) => id === before.asks);
      if (asked.length) statements.push(settle(asked, at));
      if (says !== "stuck" && issue.state !== "in_progress") moveTo(change, "in_progress");
      const [id, stamp] = [randomId(), { issueId, by, at }];
      const words = [plain(title), pull].filter(Boolean).join("\n\n");
      if (says === "on") statements.push(...remark(config.origins, stamp, `${words}\n\n${about(told)}`, id));
      else {
        // What is to be done is done elsewhere, or is a question with its answers.
        const [body, asks] =
          says === "stuck"
            ? [`${words}\n\n${rule.question}`, { choices: JSON.parse(rule.choices) }]
            : [words, { for_owner: true }];
        statements.push(...question(config.origins, stamp, body, asks, id));
      }
      if (asked.length || says !== "on") statements.push(waitAgain(issueId));
      statements.push(
        // Where it cannot go on, the owner goes to the question and not to the pull request.
        sql`update issue_runs set step = ${title}, step_n = ${run.run_number}, pull = ${says === "stuck" ? null : pull},
          asks = ${says === "on" ? null : id} where ${itsRow(told)}`,
      );
    },
    by,
  );
  return `${number}: ${keyOf(await asItIs(db, issue.id))}`;
}

/** What a run had found is over. Its issue is done with that, once the same is so of all runs that were noted on it. */
async function takeOver(work: Work, told: Told): Promise<string> {
  const { db, config } = work;
  const { number } = told;
  const known = await first<{ issue_id: string }>(db, sql`select issue_id from issue_runs where ${itsRow(told)}`);
  const issue = known && (await issueById(db, known.issue_id));
  if (!issue) return `${number}: over, but there is no issue of it`;
  const by = onGitHub(work);
  await changing(
    work,
    issue,
    async (change) => {
      const { issue, issueId, statements, at } = change;
      const going = await all<{ run: string }>(
        db,
        sql`select run from issue_runs where project = ${told.rule.project} and issue_id = ${issueId} and over_at is null`,
      );
      if (!going.some(({ run }) => run === told.key)) return;
      statements.push(sql`update issue_runs set over_at = ${at} where ${itsRow(told)}`);
      if (isClosed(issue.state)) return;
      statements.push(...remark(config.origins, { issueId, by, at }, about(told)));
      if (going.length === 1) moveTo(change, "done");
    },
    by,
  );
  return `${number}: ${keyOf(await asItIs(db, issue.id))} is over`;
}

/** Takes in what GitHub tells of a run, and says what came of it. */
export async function onRun(
  work: Work,
  hook: HookRow,
  { action, workflow_run, repository }: RunEvent,
): Promise<string> {
  const its = workflow_run ?? {};
  if (!repository?.full_name || its.head_repository?.full_name !== repository.full_name)
    return "a run from a fork: left out";
  if (!its.head_branch || its.head_branch !== repository.default_branch) return "a run on another branch: left out";
  const parsed = runSchema.safeParse(its);
  if (!parsed.success) return "a run that says too little";
  const run = parsed.data;
  // GitHub also writes it with the branch: .github/workflows/alerts.yml@refs/heads/main
  const rules = await rulesFor(work.db, hook, repository.full_name, run.path.replace(/@.*$/, ""));
  if (!rules.length) return "a run of a workflow that makes no issues: left out";
  if (!STARTS.includes(its.event ?? "")) return `a run started by ${(its.event ?? "nothing").slice(0, 40)}: left out`;
  const those = rules.flatMap((rule) => toldBy(rule, run, repository) ?? []);
  if (!those.length) return `run ${run.run_number}, whose name has another form: left out`;
  const results: string[] = [];
  for (const told of those)
    results.push(
      await (told.says === "over"
        ? takeOver(work, told)
        : told.says
          ? takeStep(work, told)
          : takeRun(work, told, action === "completed")),
    );
  return results.join("; ");
}
