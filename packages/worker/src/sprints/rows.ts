/** The issues of a sprint as its screens show them, and what one plans from. */
import type { IssueState } from "@codesk/shared";
import { projectVisibleTo } from "../access/access.ts";
import { among, type Sql, sql } from "../core/sql.ts";
import type { Reader } from "../core/work.ts";
import { type AskedIssue, questionsOf } from "../issues/asked.ts";
import { FREE, saysAll } from "../issues/filter.ts";
import { blockersOfRow } from "../issues/links.ts";
import { ISSUES_BY_KEY, OPEN } from "../issues/rows.ts";
import { workOfRow } from "../issues/work.ts";
import { PLANNED, type SprintRow } from "./store.ts";

export interface Story extends Omit<AskedIssue, "since"> {
  sprint: string | null;
  state: IssueState;
  priority: number;
  version: number;
  why: string | null;
  /** Who does it, and who receives it: the id and the name. Null: an agent, and the owner. */
  doer: string | null;
  doer_name: string | null;
  receiver: string | null;
  receiver_name: string | null;
  /** Since when it waits for a decision. */
  since: string | null;
  reviewed_at: string | null;
  accepted_at: string | null;
  candidate_at: string | null;
  created_at: string;
  /** JSON: the keys of the issues that have to be done first, and the conversations that work on it (workIn). */
  blockers: string;
  work: string;
  /** How many of the issues that it is made of are still open. */
  parts: number;
}

const columns = ({ actor }: Pick<Reader, "actor">): Sql => sql`t.key || '-' || i.number as key, i.title, i.project,
    i.sprint, i.state, i.priority, i.version, i.sprint_why as why, i.doer, i.receiver, i.decision_at as since,
    (select name from users where id = i.doer) as doer_name, (select name from users where id = i.receiver) as receiver_name,
    case when i.decision_at is null then '' else substr(i.body, 1, 4000) end as body, ${questionsOf()} as questions,
    i.reviewed_at, i.accepted_at, i.candidate_at, i.created_at,
    ${blockersOfRow({ actor })} as blockers, ${workOfRow({ actor })} as work,
    (select count(*) from issues o where o.parent = i.id and +o.project = i.project and o.deleted_at is null
      and o.state in ${OPEN}) as parts`;

/** So many issues of a sprint are shown. */
const MOST = 200;

/** All issues of these sprints, in the order in which they are taken up; `open`: only those that are not done. */
export const storiesOf = (
  reader: Pick<Reader, "actor">,
  project: string,
  sprints: readonly (string | undefined)[],
  { open = false }: { open?: boolean } = {},
): Sql<Story> =>
  sql`select ${columns(reader)} from ${ISSUES_BY_KEY}
    where i.project = ${project} and i.sprint in ${among(sprints.filter((id) => id !== undefined))} and i.deleted_at is null
      and ${open ? sql`i.state in ${OPEN}` : sql`true`} and ${projectVisibleTo(reader.actor, sql`i.project`)}
    order by i.place is null, i.place, i.number limit ${MOST}`;

/** One that could go into the next sprint. */
export interface Candidate extends Story {
  /** How many there are in all. */
  total: number;
}

/** What one plans from: what was put by for it first, and then what is urgent. `text`: words that they have. */
export const candidatesQuery = (
  reader: Pick<Reader, "actor">,
  project: string,
  text: string | undefined,
  limit: number,
): Sql<Candidate> =>
  sql`select ${columns(reader)}, count(*) over () as total from ${ISSUES_BY_KEY}
    where i.project = ${project} and i.deleted_at is null and ${FREE} and ${saysAll(reader.actor, text)}
      and ${projectVisibleTo(reader.actor, sql`i.project`)}
    order by i.candidate_at is null, i.candidate_at, case i.priority when 0 then 5 else i.priority end, i.number
    limit ${limit}`;

/** What has come up while the sprint runs, the latest first: nobody has said yet whether it is for now or for later. */
export const cameUpQuery = (
  reader: Pick<Reader, "actor">,
  project: string,
  { started_at }: Pick<SprintRow, "started_at">,
  limit: number,
): Sql<Candidate> =>
  sql`select ${columns(reader)}, count(*) over () as total from ${ISSUES_BY_KEY}
    where i.project = ${project} and i.deleted_at is null and ${FREE} and i.created_at > ${started_at}
      and i.candidate_at is null and i.reviewed_at is null and ${projectVisibleTo(reader.actor, sql`i.project`)}
    order by i.created_at desc, i.number desc limit ${limit}`;

/** What is worked on, or looked at, besides the sprint. */
export const besidesQuery = (reader: Pick<Reader, "actor">, project: string, sprint: string): Sql<{ n: number }> =>
  sql`select count(*) as n from issues i where i.project = ${project} and i.deleted_at is null
    and i.state in ('in_progress', 'in_review') and i.sprint is not ${sprint}
    and ${projectVisibleTo(reader.actor, sql`i.project`)}`;

/** A sprint that is over. */
export interface PastSprint extends Pick<SprintRow, "n" | "goal" | "started_at" | "ended_at"> {
  done: number;
}
export const pastQuery = (reader: Pick<Reader, "actor">, project: string, limit: number): Sql<PastSprint> =>
  sql`select s.n, s.goal, s.started_at, s.ended_at, (select count(*) from issues i where i.sprint = s.id
      and i.project = s.project and i.state = 'done' and i.deleted_at is null) as done
    from sprints s where s.project = ${project} and s.ended_at is not null and ${projectVisibleTo(reader.actor, sql`s.project`)}
    order by s.n desc limit ${limit}`;

/** Whether there is anything for somebody who does not plan: one runs, or has something in it. */
export const hasSprintsQuery = (reader: Pick<Reader, "actor">, project: string): Sql<{ there: number }> =>
  sql`select exists (select 1 from sprints s where s.project = ${project} and (not ${PLANNED} or s.goal <> ''
      or exists (select 1 from issues i where i.sprint = s.id))) as there
    where ${projectVisibleTo(reader.actor, sql`${project}`)}`;
