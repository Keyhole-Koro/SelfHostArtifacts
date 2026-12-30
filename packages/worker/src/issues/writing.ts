/**
 * How changes of issues are written. People, agents and GitHub change one issue at the same moment. So a change is planned
 * from the issue as it was read, and written as one batch that holds only while the issue is still of the version that was
 * read. When somebody was faster, none of it is written, and it is planned again from what they left.
 */
import { Refusal } from "../core/refusal.ts";
import { batchUnless, joined, Sql, sql } from "../core/sql.ts";
import type { Work } from "../core/work.ts";
import { authorOf, event, type Happening, type Stamp } from "./history.ts";
import { type IssueRow, keyOf } from "./rows.ts";
import { issueById } from "./store.ts";

/** Columns of an issue, and what to put into them. */
export type Fields = Partial<Omit<IssueRow, "id" | "project" | "number" | "version" | "tracker_key">>;

const column = (name: string): Sql => new Sql(name, []);

/** `number`, a piece of SQL: the next one of the project's row in issue_trackers, or that which the issue brings along. */
export function newIssue(id: string, project: string, number: Sql, fields: Fields): Sql {
  const [names, values] = [Object.keys(fields).map(column), Object.values(fields).map((value) => sql`${value}`)];
  return sql`insert into issues (id, project, number, ${joined(names, ", ")})
    select ${id}, project, ${number}, ${joined(values, ", ")} from issue_trackers where project = ${project}`;
}

/** What no issue tells by its own time: a milestone has changed, or an import has brought something. */
export const newsIn = (project: string | Sql, now: string): Sql =>
  sql`update issue_trackers set changed_at = ${now} where project = ${project}`;

const STALE = "NOT NULL constraint failed: issues.version";

/** Changes an issue that is still as it was read. When it is not, the whole batch fails, and `written` tells. */
export function setIssue({ id, version }: Pick<IssueRow, "id" | "version">, fields: Fields): Sql {
  const set = Object.entries(fields).map(([name, value]) => sql`${column(name)} = ${value}, `);
  return sql`update issues set ${joined(set, "")}version = case when version = ${version} then version + 1 end
    where id = ${id}`;
}

/** Runs statements as one. False: nothing was written, as an issue among them has changed since it was read. */
export async function written(db: D1Database, statements: Sql[]): Promise<boolean> {
  return !statements.length || (await batchUnless(db, STALE, statements)) !== undefined;
}

/** How often a change is planned anew. Each time somebody else's went through. */
const TRIES = 8;

/** Runs `attempt` until it is written: it says so by returning a result, and asks for another try with undefined. */
export async function untilWritten<T>(attempt: () => Promise<{ result: T } | undefined>, busy: string): Promise<T> {
  for (let n = 0; n < TRIES; n++) {
    const done = await attempt();
    if (done) return done.result;
  }
  throw new Refusal(409, "busy", busy);
}

/** A change of an issue while it is planned: a plan fills in `fields` and `statements`. */
export interface Change extends Stamp {
  /** The issue as it was read. */
  readonly issue: IssueRow;
  readonly fields: Fields;
  /** What is written with the fields, after them. */
  readonly statements: Sql[];
}

/** Has the history tell something about a change. */
export const tell = (change: Change, kind: Happening, detail: object): void => {
  change.statements.push(event(change, kind, detail));
};

/** Changes an issue as `plan` says from what the issue is. When it plans nothing, nothing is written. */
export async function changing<T>(
  work: Work,
  issue: IssueRow,
  plan: (change: Change) => Promise<T>,
  by = authorOf(work),
): Promise<T> {
  let current: IssueRow | undefined = issue;
  return untilWritten(
    async () => {
      if (!current) throw new Refusal(404, "not_found", `${keyOf(issue)} was deleted.`);
      const at = new Date().toISOString();
      const change: Change = { issueId: issue.id, by, at, issue: current, fields: {}, statements: [] };
      const result = await plan(change);
      const { fields, statements } = change;
      if (!statements.length && !Object.keys(fields).length) return { result };
      if (await written(work.db, [setIssue(current, { ...fields, updated_at: at }), ...statements])) return { result };
      current = await issueById(work.db, issue.id);
      return undefined;
    },
    `${keyOf(issue)} is being changed all the time. Try again.`,
  );
}
