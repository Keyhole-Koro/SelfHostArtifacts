/** What the table of 0037_sprints.sql holds, and how it is asked. In all queries a sprint is `s` and an issue `i`. */
import type { SprintState } from "@codesk/shared";
import { projectVisibleTo } from "../access/access.ts";
import { randomId } from "../core/encoding.ts";
import { all, first, type Sql, sql } from "../core/sql.ts";
import type { Reader } from "../core/work.ts";
import { ISSUES_BY_KEY, type IssueRow, OPEN } from "../issues/rows.ts";

export interface SprintRow {
  id: string;
  project: string;
  /** The first of the project is 1. */
  n: number;
  goal: string;
  /** JSON: goals that agents have proposed, the latest first. */
  ideas: string;
  created_at: string;
  started_at: string | null;
  ended_at: string | null;
}

export const PLANNED = sql`s.started_at is null`;
export const RUNNING = sql`s.started_at is not null and s.ended_at is null`;

/** The issue `i` of a query is in the plan for the next one. */
export const isPlanned = sql`exists (select 1 from sprints s where s.id = i.sprint and ${PLANNED})`;

export const stateOf = ({ started_at, ended_at }: Pick<SprintRow, "started_at" | "ended_at">): SprintState =>
  !started_at ? "planned" : ended_at ? "ended" : "running";
export const ideasOf = ({ ideas }: Pick<SprintRow, "ideas">): string[] => JSON.parse(ideas);

/** The one that is planned and the one that runs, as far as there are any. */
export interface Sprints {
  planned: SprintRow | undefined;
  running: SprintRow | undefined;
}
export const sprintsQuery = ({ actor }: Pick<Reader, "actor">, project: string): Sql<SprintRow> =>
  sql`select s.* from sprints s where s.project = ${project} and s.ended_at is null
    and ${projectVisibleTo(actor, sql`s.project`)}`;
export const sprintsIn = (rows: readonly SprintRow[]): Sprints => ({
  planned: rows.find((one) => stateOf(one) === "planned"),
  running: rows.find((one) => stateOf(one) === "running"),
});
export const sprintsOf = async (reader: Reader, project: string): Promise<Sprints> =>
  sprintsIn(await all(reader.db, sprintsQuery(reader, project)));

export const sprintCalled = (reader: Pick<Reader, "actor">, project: string, n: number): Sql<SprintRow> =>
  sql`select s.* from sprints s where s.project = ${project} and s.n = ${n}
    and ${projectVisibleTo(reader.actor, sql`s.project`)}`;

/** Begins a plan, unless there is one. */
export const beginPlan = (project: string, at: string): Sql =>
  sql`insert into sprints (id, project, n, created_at)
    select ${randomId()}, ${project}, coalesce(max(n), 0) + 1, ${at} from sprints where project = ${project}
    having not exists (select 1 from sprints s where s.project = ${project} and ${PLANNED})`;

/** An open issue of a sprint, with what is asked of it when that starts. */
export type InSprint = Pick<IssueRow, "id" | "number" | "tracker_key" | "state" | "version">;

/** The open issues of a sprint, in the order in which they are taken up. */
export const openIn = (project: string, sprint: string): Sql<InSprint> =>
  sql`select i.id, i.number, t.key as tracker_key, i.state, i.version from ${ISSUES_BY_KEY}
    where i.project = ${project} and i.sprint = ${sprint} and i.deleted_at is null and i.state in ${OPEN}
    order by i.place is null, i.place, i.number`;

/** The first and the last place in a sprint that somebody has. */
export const endsOf = async (db: D1Database, sprint: string): Promise<{ first: number; last: number }> =>
  (await first<{ first: number; last: number }>(
    db,
    sql`select coalesce(min(place), 1) as first, coalesce(max(place), 0) as last from issues where sprint = ${sprint}`,
  ))!;
