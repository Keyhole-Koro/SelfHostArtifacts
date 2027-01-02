/**
 * Which runs of a workflow on GitHub make issues (runs.ts), and what the owner is asked about each. A computer asks for it
 * with `codesk issue connect --workflow …`, and the owner says yes to all of it: until then no run counts. GitHub tells of
 * runs through the hook that tells of pull requests (hooks.ts); a rule opens no other way in.
 */
import type { RunRule, RunRuleSummary } from "@codesk/shared";
import { audit } from "../core/audit.ts";
import { daysBefore } from "../core/days.ts";
import { randomId } from "../core/encoding.ts";
import { Refusal } from "../core/refusal.ts";
import { all, batch, first, run, type Sql, sql } from "../core/sql.ts";
import type { Work } from "../core/work.ts";
import { authorOf } from "./history.ts";
import type { HookRow } from "./hooks.ts";

export interface RunRuleRow {
  id: string;
  project: string;
  /** The repository, and the file of the workflow in it. */
  source: string;
  workflow: string;
  /** How the name of a run is read (runNamed). */
  run_name: string;
  /** The same of a run that says that an earlier one is over. */
  over_name: string | null;
  /** The same of a run that says how far it is with an earlier one. Without, the end of a run asks the owner. */
  step_name: string | null;
  /** Of its issues; URGENT: they are alarms. */
  priority: number;
  /** JSON, as the choices. */
  labels: string;
  question: string;
  choices: string;
  /** What the page is called that a run of `page_workflow` may write about each (run-pages.ts). Null: there is none. */
  page_name: string | null;
  page_workflow: string | null;
  /** JSON: where the links of that page may lead. */
  page_hosts: string | null;
  created_at: string;
  device_id: string;
  /** The computer that asked for it. */
  device_name: string | null;
  approved_at: string | null;
}

/** What such a rule says of the page. */
export const pageOfRule = ({ page_name, page_workflow, page_hosts }: RunRuleRow): RunRuleSummary["page"] =>
  page_name && page_workflow
    ? { title: page_name, workflow: page_workflow, hosts: JSON.parse(page_hosts ?? "[]") }
    : null;

const RULES = sql`select r.*, d.name as device_name from issue_run_rules r left join devices d on d.id = r.device_id`;

/** The rules about the same runs: there is one of them in force. GitHub does not tell my-org from My-Org. */
const aboutThe = ({ project, source, workflow }: Pick<RunRuleRow, "project" | "source" | "workflow">): Sql =>
  sql`project = ${project} and lower(source) = lower(${source}) and workflow = ${workflow}`;

/** What waits for the owner first. */
export const listRunRules = (db: D1Database): Promise<RunRuleRow[]> =>
  all(db, sql`${RULES} order by r.approved_at is not null, r.created_at`);

/** Those in force for the runs of a workflow, as far as the hook that tells of them may touch the project's issues. */
export const rulesFor = (
  db: D1Database,
  { project }: Pick<HookRow, "project">,
  source: string,
  workflow: string,
): Promise<RunRuleRow[]> =>
  all(
    db,
    sql`${RULES} where r.approved_at is not null and lower(r.source) = lower(${source}) and r.workflow = ${workflow}
      and ${project === null ? sql`true` : sql`r.project = ${project}`} order by r.project`,
  );

/** Those in force by which a run of this workflow may write pages. */
export const pageRulesFor = (db: D1Database, source: string, workflow: string): Promise<RunRuleRow[]> =>
  all(
    db,
    sql`${RULES} where r.approved_at is not null and lower(r.source) = lower(${source})
      and r.page_workflow = ${workflow} order by r.project, r.workflow`,
  );

/**
 * A computer asks for one. Asked again, it is the same request, or the rule that the owner has said yes to. Another wish
 * of the computer's about the same runs takes the place of the one that nobody has answered, under an id of its own: the
 * owner's yes is to what they have read.
 */
export async function askForRuns(work: Work, wanted: RunRule): Promise<{ rule: RunRuleRow; asked: boolean }> {
  const { db } = work;
  const { deviceId } = authorOf(work);
  const { project, source, workflow, run_name, over_name = null, step_name = null } = wanted;
  const { priority = 0, question, page } = wanted;
  const [page_name, page_workflow] = [page?.title ?? null, page?.workflow ?? null];
  const page_hosts = page ? JSON.stringify(page.hosts) : null;
  const [labels, choices] = [wanted.labels, wanted.choices].map((all = []) => JSON.stringify(all)) as [string, string];
  const before = await first<RunRuleRow>(
    db,
    sql`${RULES} where ${aboutThe(wanted)} and run_name = ${run_name} and over_name is ${over_name}
      and step_name is ${step_name} and priority = ${priority} and labels = ${labels} and question = ${question} and choices = ${choices}
      and page_name is ${page_name} and page_workflow is ${page_workflow} and page_hosts is ${page_hosts}
      order by r.approved_at is null, r.created_at limit 1`,
  );
  if (before) return { rule: before, asked: false };
  const [id, now] = [randomId(), new Date().toISOString()];
  await batch(db, [
    sql`delete from issue_run_rules where ${aboutThe(wanted)} and approved_at is null and device_id = ${deviceId}`,
    sql`insert into issue_run_rules (id, project, source, workflow, run_name, over_name, step_name, priority, labels, question,
        choices, page_name, page_workflow, page_hosts, created_at, device_id)
      values (${id}, ${project}, ${source}, ${workflow}, ${run_name}, ${over_name}, ${step_name}, ${priority}, ${labels},
        ${question}, ${choices}, ${page_name}, ${page_workflow}, ${page_hosts}, ${now}, ${deviceId})`,
  ]);
  await audit(work, "issue.runs_ask", { type: "runs", id }, { metadata: { source, project, workflow } });
  return { rule: (await first<RunRuleRow>(db, sql`${RULES} where r.id = ${id}`))!, asked: true };
}

/** The owner says yes. To the runs of which workflow. What was in force for them before is over. */
export async function approveRuns(work: Work, id: string): Promise<string> {
  const { db } = work;
  const rule = await first<Pick<RunRuleRow, "project" | "source" | "workflow">>(
    db,
    sql`select project, source, workflow from issue_run_rules where id = ${id} and approved_at is null`,
  );
  if (!rule) throw new Refusal(404, "no_hook", "Nobody asks for that any more.");
  await batch(db, [
    sql`update issue_run_rules set approved_at = ${new Date().toISOString()} where id = ${id}`,
    sql`delete from issue_run_rules where ${aboutThe(rule)} and approved_at is not null and id <> ${id}`,
  ]);
  await audit(work, "issue.runs_create", { type: "runs", id }, { metadata: { ...rule } });
  return rule.workflow;
}

export async function removeRuns(work: Work, id: string): Promise<void> {
  await run(work.db, sql`delete from issue_run_rules where id = ${id}`);
  await audit(work, "issue.runs_delete", { type: "runs", id });
}

/** So long a run is known: GitHub starts none again that is older than a month. */
const KNOWN_DAYS = 90;

/**
 * A request that the owner has not answered for a day is forgotten, and so are runs of long ago. But an alarm waits for a
 * run that says that it is over, however long that takes.
 */
export const expireRuns = (now: Date): Sql[] => [
  sql`delete from issue_run_rules where approved_at is null and created_at <= ${daysBefore(now, 1)}`,
  sql`delete from issue_runs where at <= ${daysBefore(now, KNOWN_DAYS)}
    and not (over_at is null and issue_id in (select issue_id from alarms))`,
];
