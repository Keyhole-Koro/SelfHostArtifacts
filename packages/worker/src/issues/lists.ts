/** Lists of issues, for whoever asks: nothing here names or counts an issue that they may not see. */
import { CLOSED_STATES, type IssuePulse, type IssueState, OPEN_STATES } from "@codesk/shared";
import { projectVisibleTo } from "../access/access.ts";
import { all, allOf, among, first, type Sql, sql } from "../core/sql.ts";
import type { Reader } from "../core/work.ts";
import { fits, type IssueFilter } from "./filter.ts";
import { ISSUES_BY_KEY, type IssueRow, OPEN_QUESTION } from "./rows.ts";
import { WORK_PULSE } from "./work.ts";

/** In progress first, then in review, todo, backlog and the closed; in each, the urgent and the lately changed first. */
const BY_STATE = sql`case i.state when 'in_progress' then 0 when 'in_review' then 1 when 'todo' then 2 when 'backlog' then 3
    when 'done' then 4 else 5 end, case i.priority when 0 then 5 else i.priority end, i.updated_at desc, i.number desc`;

/** The place of an issue in the sprint that runs; null: it is not in that. */
const NOW = sql`(select coalesce(i.place, 0) from sprints s where s.id = i.sprint and s.started_at is not null
    and s.ended_at is null)`;

const ORDERS = {
  state: BY_STATE,
  /** The lately closed first. */
  closed: sql`i.closed_at desc, i.number desc`,
  /** To decide: somebody who asked waits for the answer, so those first, then the urgent, and what has waited longest. */
  waiting: sql`not exists (select 1 from issue_comments c where c.issue_id = i.id and ${OPEN_QUESTION}),
    case i.priority when 0 then 9 else i.priority end, i.decision_at, i.number`,
  /** To take up: what the sprint has, in its order; then the urgent first, and what was reviewed before the others. */
  reviewed: sql`${NOW} is null, ${NOW}, case i.priority when 0 then 5 else i.priority end, i.reviewed_at, i.number`,
  /** Of one sprint, as they are taken up. */
  place: sql`i.place is null, i.place, i.number`,
  /** To plan from: what was put by for it first, in that order, and then what is urgent. */
  free: sql`i.candidate_at is null, i.candidate_at, case i.priority when 0 then 5 else i.priority end, i.number`,
};

const TEXTS = {
  none: sql`false`,
  waiting: sql`i.decision_at is not null`,
  all: sql`true`,
};

/** Which of the issues that fit a filter. */
export interface Portion {
  limit: number;
  /** How many to leave out before the first. */
  skip?: number;
  order?: keyof typeof ORDERS;
  /** Whose descriptions come along, as reading them is what makes a list slow. The others have an empty `body`. */
  texts?: keyof typeof TEXTS;
}

/** The rows of a portion. */
function listed({ actor }: Reader, filter: IssueFilter, portion: Portion): Sql<IssueRow> {
  const { states } = filter;
  const { limit, skip = 0, order = "state", texts = "none" } = portion;
  return sql`select i.id, i.project, i.number, i.title, case when ${TEXTS[texts]} then i.body else '' end as body, i.state,
      i.priority, i.decision_at, i.reviewed_at, i.receiver, i.accepted_at, i.accepted_by, i.sprint,
      i.place, i.sprint_why, i.doer, i.candidate_at, i.parent, i.milestone, i.branch, i.boxes, i.boxes_done, i.author_user, i.author_device, i.author_name, i.created_at, i.updated_at, i.started_at, i.closed_at, i.deleted_at, i.source, i.version,
      t.key as tracker_key
    from ${ISSUES_BY_KEY} where ${fits(actor, filter)} and ${states ? sql`i.state in ${among(states)}` : sql`true`}
    order by ${ORDERS[order]} limit ${limit} offset ${skip}`;
}

/** Without a word on how many there are, which takes as long again. */
export const firstIssues = (reader: Reader, filter: IssueFilter, portion: Portion): Promise<IssueRow[]> =>
  all(reader.db, listed(reader, filter, portion));

export type Counts = Record<IssueState, number>;
interface Counted {
  state: IssueState;
  n: number;
}

/** How many fit a filter in each state, also in those that it does not ask for. */
const counted = ({ actor }: Reader, filter: IssueFilter): Sql<Counted> =>
  sql`select i.state, count(*) as n from ${ISSUES_BY_KEY} where ${fits(actor, filter)} group by i.state`;

function countsOf(rows: Counted[]): Counts {
  const counts: Counts = { backlog: 0, todo: 0, in_progress: 0, in_review: 0, done: 0, canceled: 0 };
  for (const { state, n } of rows) counts[state] = n;
  return counts;
}

export const openOf = (counts: Counts): number => OPEN_STATES.reduce((n, state) => n + counts[state], 0);

export async function listIssues(
  reader: Reader,
  filter: IssueFilter,
  portion: Portion,
): Promise<{ rows: IssueRow[]; counts: Counts; more: boolean }> {
  const [rows, counts] = await allOf(reader.db, [
    listed(reader, filter, { ...portion, limit: portion.limit + 1 }),
    counted(reader, filter),
  ]);
  return { rows: rows.slice(0, portion.limit), counts: countsOf(counts), more: rows.length > portion.limit };
}

export interface Overview {
  /** What is worked on or up next, then the first of the backlog and the lately closed. */
  rows: IssueRow[];
  counts: Counts;
  /** The first that wait for a decision, with their texts, and how many there are. They may be among `rows` too. */
  waiting: IssueRow[];
  waits: number;
}

/**
 * The first look at a list. The backlog and what is closed only grow, so of those come the first few: the page has to be
 * made within the 10 ms that Cloudflare's free plan gives a request.
 */
export async function overview(
  reader: Reader,
  filter: Omit<IssueFilter, "states" | "deciding">,
  limits: { active: number; backlog: number; closed: number; waiting: number },
): Promise<Overview> {
  const deciding = { ...filter, deciding: true, states: OPEN_STATES };
  const [active, backlog, closed, waiting, counts, waits] = await allOf(reader.db, [
    listed(reader, { ...filter, states: ["in_progress", "in_review", "todo"] }, { limit: limits.active }),
    listed(reader, { ...filter, states: ["backlog"] }, { limit: limits.backlog }),
    listed(reader, { ...filter, states: CLOSED_STATES }, { limit: limits.closed, order: "closed" }),
    listed(reader, deciding, { limit: limits.waiting, order: "waiting", texts: "waiting" }),
    counted(reader, filter),
    counted(reader, deciding),
  ]);
  return {
    rows: [...active, ...backlog, ...closed],
    counts: countsOf(counts),
    waiting,
    waits: openOf(countsOf(waits)),
  };
}

/**
 * Changes with every change of an issue or a milestone that they may see. Whoever shows issues compares it to know when to
 * read them again: it costs a row for each project, a list thousands, and Cloudflare's free plan has 5 million a day.
 * The conversations that work on issues have a value of their own beside it (WORK_PULSE), and do not change this one.
 */
export async function pulse({ db, actor }: Reader): Promise<IssuePulse> {
  const newest = await first<{ issue: string | null; other: string | null; work: string | null }>(
    db,
    sql`select (select i.updated_at from issues i where ${projectVisibleTo(actor, sql`i.project`)}
        order by i.updated_at desc limit 1) as issue,
      (select max(coalesce(t.changed_at, t.created_at)) from issue_trackers t
        where ${projectVisibleTo(actor, sql`t.project`)}) as other,
      ${WORK_PULSE({ actor })} as work`,
  );
  return { v: [newest?.issue, newest?.other].map((at) => at ?? "-").join(" "), w: newest?.work ?? "-" };
}

/** An issue as a page names it that belongs to it. */
export type IssueOfPage = Pick<IssueRow, "title" | "state"> & { key: string };

/** The issues that a page belongs to: they link to it, or their texts do. */
export const issuesOfPageQuery = ({ actor }: Pick<Reader, "actor">, pageId: string): Sql<IssueOfPage> =>
  sql`select t.key || '-' || i.number as key, i.title, i.state from ${ISSUES_BY_KEY}
    where i.id in (select issue_id from issue_refs where page_id = ${pageId}) and i.deleted_at is null
      and ${projectVisibleTo(actor, sql`i.project`)}
    order by ${BY_STATE}`;
