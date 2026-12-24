/**
 * Issues (0021_issues.sql): what is to be done in a project, and where each thing stands. Here they are found
 * and read; issues/changes.ts changes them.
 */
import {
  ISSUE_STATES,
  type IssueCommentView,
  type IssueDetail,
  type IssueLinked,
  type IssueListResponse,
  type IssuePull,
  type IssueQuestion,
  type IssueRef,
  type IssueState,
  type IssueSummary,
  isClosed,
  issueRef,
  type PullRelation,
  type TrackerSummary,
} from "@artifact/shared";
import { IDS } from "../core/ids.ts";
import { MARK_END, MARK_START } from "../pages/search.ts";
import { ensureSpace, projectNamed } from "../projects/spaces.ts";

/** Something that cannot be done as asked. The message says what to do instead; agents read it as it is. */
export class IssueProblem extends Error {
  readonly status: 400 | 403 | 404 | 409 | 429;
  readonly code: string;
  constructor(status: IssueProblem["status"], code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** Who does something: a person (userId), an agent (deviceId), a person through their computer (both), or GitHub (neither). */
export interface IssueActor {
  userId: string | null;
  deviceId: string | null;
  name: string;
  /** Projects they may not see. An issue of one is to them as one that does not exist. */
  hidden?: ReadonlySet<string>;
}

export interface TrackerRow {
  project: string;
  key: string;
  next: number;
  created_at: string;
}

export interface IssueRow {
  id: string;
  project: string;
  number: number;
  title: string;
  body: string;
  state: IssueState;
  priority: number;
  decision_at: string | null;
  parent: string | null;
  milestone: string | null;
  branch: string | null;
  boxes: number;
  boxes_done: number;
  author_user: string | null;
  author_device: string | null;
  author_name: string;
  created_at: string;
  updated_at: string;
  started_at: string | null;
  closed_at: string | null;
  deleted_at: string | null;
  source: string | null;
  version: number;
  tracker_key: string;
}

export interface IssueEventRow {
  id: string;
  issue_id: string;
  at: string;
  actor_user: string | null;
  actor_device: string | null;
  actor_name: string;
  kind: string;
  detail: string | null;
  /** For an agent's doing: the person whose agent it is. */
  agent_of?: string | null;
}

export interface IssueRefRow {
  issue_id: string;
  url: string;
  kind: "pull" | "commit" | "page" | "link";
  title: string | null;
  state: IssuePull["state"];
  relation: PullRelation | null;
  into_default: number;
  named: number;
  imported: number;
  unlinked: number;
  page_id: string | null;
  created_at: string;
  updated_at: string;
  /** Where the page is now; only in issueDetail. */
  page_project?: string | null;
}

export interface MilestoneRow {
  id: string;
  project: string;
  name: string;
  body: string;
  due: string | null;
  closed_at: string | null;
  created_at: string;
  source: string | null;
  imported_at: string | null;
  changed_at: string | null;
}

export const COLUMNS = "i.*, t.key as tracker_key";
/** The same for a list, where only the rows of `which` bring their text along: reading them all is what makes a list slow. */
const listed = (which: string) =>
  `i.id, i.project, i.number, i.title, case when ${which} then i.body else '' end as body, i.state, i.priority, i.decision_at, i.parent, i.milestone, i.branch, i.boxes, i.boxes_done,
   i.author_user, i.author_device, i.author_name, i.created_at, i.updated_at, i.started_at, i.closed_at, i.deleted_at, i.source, i.version, t.key as tracker_key`;
export const FROM = "issues i join issue_trackers t on t.project = i.project";
const CLOSED = "('done', 'canceled')";

export const keyOf = (i: Pick<IssueRow, "tracker_key" | "number">): string => `${i.tracker_key}-${i.number}`;
export const issueUrl = (origin: string, key: string): string => `${origin}/issues/${key}`;
export const refKey = (r: IssueRef): string => `${r.key}-${r.number}`;
const NONE: ReadonlySet<string> = new Set();

// --- Trackers ---

export async function listTrackers(db: D1Database): Promise<TrackerRow[]> {
  return (await db.prepare("select * from issue_trackers order by project collate nocase").all<TrackerRow>()).results;
}

/** The tracker of the project that a name coming in means (see projectNamed). */
export async function trackerOf(db: D1Database, project: string): Promise<TrackerRow | null> {
  return db
    .prepare("select * from issue_trackers where project = ?")
    .bind(await projectNamed(db, project))
    .first<TrackerRow>();
}

/** Starts the issues of a project, numbered from 1 as KEY-1. */
export async function createTracker(db: D1Database, project: string, key: string): Promise<TrackerRow> {
  const started = async () => {
    const has = await trackerOf(db, project);
    if (has && has.key !== key)
      throw new IssueProblem(
        409,
        "tracker_exists",
        `The project ${has.project} keeps its issues as ${has.key}-1, ${has.key}-2, …`,
      );
    return has;
  };
  const has = await started();
  if (has) return has;
  const name = await projectNamed(db, project);
  const now = new Date().toISOString();
  await db.batch([
    ensureSpace(db, name, now),
    db.prepare("insert or ignore into issue_trackers (project, key, created_at) values (?, ?, ?)").bind(name, key, now),
  ]);
  const tracker = await started();
  if (tracker) return tracker;
  const other = await db
    .prepare("select project from issue_trackers where key = ?")
    .bind(key)
    .first<{ project: string }>();
  throw new IssueProblem(409, "key_taken", `${key} is the key of the project ${other?.project}. Pick another.`);
}

export async function trackerSummaries(
  db: D1Database,
  origin: string,
  hidden: ReadonlySet<string> = NONE,
): Promise<TrackerSummary[]> {
  const [trackers, counts, milestones, labels] = (await db.batch([
    db.prepare("select * from issue_trackers order by project collate nocase"),
    db.prepare(
      `select project, count(*) as open, count(decision_at) as deciding from issues where deleted_at is null and state not in ${CLOSED} group by project`,
    ),
    db.prepare(
      `select m.*, coalesce(n.total, 0) as total, coalesce(n.done, 0) as done from issue_milestones m
       left join (select milestone, count(*) as total, sum(state = 'done') as done from issues where milestone is not null and deleted_at is null and state <> 'canceled' group by milestone) n on n.milestone = m.id
       order by m.closed_at is not null, m.due is null, m.due, m.created_at`,
    ),
    db.prepare(
      `select i.project, l.label, count(*) as n from issue_labels l join issues i on i.id = l.issue_id where i.deleted_at is null
       group by i.project, l.label order by n desc, l.label`,
    ),
  ])) as [
    D1Result<TrackerRow>,
    D1Result<{ project: string; open: number; deciding: number }>,
    D1Result<MilestoneRow & { done: number; total: number }>,
    D1Result<{ project: string; label: string }>,
  ];
  return trackers.results
    .filter((t) => !hidden.has(t.project))
    .map((t) => {
      const n = counts.results.find((c) => c.project === t.project);
      return {
        project: t.project,
        key: t.key,
        url: `${origin}/issues?project=${encodeURIComponent(t.project)}`,
        open: n?.open ?? 0,
        deciding: n?.deciding ?? 0,
        milestones: milestones.results
          .filter((m) => m.project === t.project)
          .map((m) => ({ name: m.name, due: m.due, closed: m.closed_at !== null, done: m.done, total: m.total })),
        labels: labels.results.filter((l) => l.project === t.project).map((l) => l.label),
      };
    });
}

/** How many issues are open in each project. */
export async function openIssues(db: D1Database): Promise<Map<string, number>> {
  const { results } = await db
    .prepare(
      `select project, count(*) as n from issues where deleted_at is null and state not in ${CLOSED} group by project`,
    )
    .all<{ project: string; n: number }>();
  return new Map(results.map((r) => [r.project, r.n]));
}

/** How many open issues wait for the owner to decide something. */
export const DECIDING = `select count(*) from issues where decision_at is not null and deleted_at is null and state not in ${CLOSED}`;

// --- Finding issues ---

export async function findIssues(db: D1Database, refs: IssueRef[]): Promise<IssueRow[]> {
  if (!refs.length) return [];
  const { results } = await db
    .prepare(
      `select distinct ${COLUMNS} from json_each(?) j
       join issue_trackers t on t.key = json_extract(j.value, '$.key')
       join issues i on i.project = t.project and i.number = json_extract(j.value, '$.number')
       where i.deleted_at is null`,
    )
    .bind(JSON.stringify(refs))
    .all<IssueRow>();
  return results;
}

export async function findIssue(db: D1Database, ref: IssueRef): Promise<IssueRow | undefined> {
  return (await findIssues(db, [ref]))[0];
}

export async function issueById(db: D1Database, id: string, trashed = false): Promise<IssueRow | null> {
  return db
    .prepare(`select ${COLUMNS} from ${FROM} where i.id = ? ${trashed ? "" : "and i.deleted_at is null"}`)
    .bind(id)
    .first<IssueRow>();
}

/** The issue a key names, or a problem that says there is none. */
export async function needIssue(db: D1Database, key: string): Promise<IssueRow> {
  const ref = issueRef(key);
  if (!ref) throw new IssueProblem(400, "bad_issue", `"${key.slice(0, 40)}" is not an issue; write one as HAR-12.`);
  const row = await findIssue(db, ref);
  if (row) return row;
  const trackers = await listTrackers(db);
  const known = trackers.find((t) => t.key === ref.key);
  throw new IssueProblem(
    404,
    "not_found",
    known
      ? `There is no issue ${refKey(ref)} (or it was deleted); the newest of ${known.project} is ${known.key}-${known.next - 1}.`
      : `No project has the key ${ref.key}.${trackers.length ? ` There are: ${trackers.map((t) => `${t.key} (${t.project})`).join(", ")}.` : ""}`,
  );
}

/** The issues of these keys, each of which has to exist; one in a project of `hidden` does not. */
export async function needIssues(
  db: D1Database,
  refs: IssueRef[],
  hidden: ReadonlySet<string> = NONE,
): Promise<Map<string, IssueRow>> {
  const rows = new Map((await findIssues(db, refs)).filter((r) => !hidden.has(r.project)).map((r) => [keyOf(r), r]));
  const missing = refs.map(refKey).filter((k) => !rows.has(k));
  if (missing.length) throw new IssueProblem(404, "not_found", `There is no issue ${missing.join(", ")}.`);
  return rows;
}

export interface IssueFilter {
  project?: string;
  /** Projects the reader may not see. */
  hidden?: ReadonlySet<string>;
  states?: readonly IssueState[];
  /** It has all of these labels. */
  labels?: string[];
  /** By name; null: in none. */
  milestone?: string | null;
  /** The id of the issue it is a part of. */
  parent?: string;
  /** Only those that wait for the owner to decide something. */
  deciding?: boolean;
  /** Words in the title, the description or a comment, or an issue's key or number. */
  text?: string;
  /** Changed at this time or later. */
  since?: string;
  /** The lately closed first, or those that wait for a decision in the order to take them up, instead of by state and priority. */
  order?: "closed" | "waiting";
  /** Whose descriptions come along: all, or those that wait for a decision. Without it none, and `body` is empty. */
  texts?: "all" | "waiting";
  limit: number;
  /** How many to leave out before the first. */
  skip?: number;
}

const like = (w: string): string => `%${w.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

/** The condition of a filter, without its states, and what it binds. */
function condition(f: IssueFilter): { sql: string; binds: (string | number)[] } {
  const parts = ["i.deleted_at is null"];
  const binds: (string | number)[] = [];
  const add = (sql: string, ...values: (string | number)[]) => {
    parts.push(sql);
    binds.push(...values);
  };
  if (f.project !== undefined) add("i.project = ?", f.project);
  if (f.hidden?.size) add(`i.project not in ${IDS}`, JSON.stringify([...f.hidden]));
  for (const l of f.labels ?? [])
    add("exists (select 1 from issue_labels l where l.issue_id = i.id and l.label = ? collate nocase)", l);
  if (f.milestone === null) add("i.milestone is null");
  else if (f.milestone !== undefined)
    add("i.milestone in (select id from issue_milestones where name = ? collate nocase)", f.milestone);
  if (f.parent !== undefined) add("i.parent = ?", f.parent);
  if (f.deciding) add("i.decision_at is not null");
  if (f.since) add("i.updated_at >= ?", f.since);
  for (const w of (f.text ?? "").trim().split(/\s+/).filter(Boolean).slice(0, 8)) {
    // A word under 3 characters cannot use the trigram index; see searchPages.
    const [says, word] =
      [...w].length >= 3 ? ["issue_text match ?", `"${w.replace(/"/g, '""')}"`] : ["text like ? escape '\\'", like(w)];
    const text = `i.id in (select issue_id from issue_text where ${says})`;
    const ref = issueRef(w);
    // "HAR-12" is an issue where a project has that key, and "UTF-8" is a word like any other.
    if (ref)
      add(
        `((t.key = ? and i.number = ?) or (${text} and not exists (select 1 from issue_trackers where key = ? and project not in ${IDS})))`,
        ref.key,
        ref.number,
        word,
        ref.key,
        JSON.stringify([...(f.hidden ?? [])]),
      );
    else if (/^#\d{1,7}$/.test(w)) add("i.number = ?", Number(w.slice(1)));
    else if (/^\d{1,2}$/.test(w)) add("(i.number = ? or i.title like ? escape '\\')", Number(w), like(w));
    else if (/^\d{3,7}$/.test(w)) add(`(i.number = ? or ${text})`, Number(w), word);
    else add(text, word);
  }
  return { sql: parts.join(" and "), binds };
}

/** In progress first, then in review, todo, backlog and the closed; in each, the urgent and the lately changed first. */
const ORDER = `case i.state when 'in_progress' then 0 when 'in_review' then 1 when 'todo' then 2 when 'backlog' then 3 when 'done' then 4 else 5 end,
  case i.priority when 0 then 5 else i.priority end, i.updated_at desc, i.number desc`;

const LATELY_CLOSED = "i.closed_at desc, i.number desc";

/** Somebody who asked waits for the answer: those first, then the urgent, and what has waited longest. */
const TO_DECIDE = `not exists (select 1 from issue_comments c where c.issue_id = i.id and c.asks = 1 and c.settled_at is null),
  case i.priority when 0 then 9 else i.priority end, i.decision_at, i.number`;

/** The rows of a filter, and one more if there are more. */
function rowsOf(db: D1Database, f: IssueFilter): D1PreparedStatement {
  const { sql, binds } = condition(f);
  const order = f.order === "closed" ? LATELY_CLOSED : f.order === "waiting" ? TO_DECIDE : ORDER;
  const columns = listed(f.texts === "all" ? "1" : f.texts === "waiting" ? "i.decision_at is not null" : "0");
  return db
    .prepare(
      `select ${columns} from ${FROM} where ${sql} ${f.states ? `and i.state in ${IDS}` : ""} order by ${order} limit ? offset ?`,
    )
    .bind(...binds, ...(f.states ? [JSON.stringify(f.states)] : []), f.limit + 1, f.skip ?? 0);
}

type Counts = Record<IssueState, number>;

/** How many a filter finds in each state, also in those it does not ask for. */
function countsOf(db: D1Database, f: Omit<IssueFilter, "limit">): D1PreparedStatement {
  const { sql, binds } = condition({ ...f, limit: 0 });
  return db.prepare(`select i.state, count(*) as n from ${FROM} where ${sql} group by i.state`).bind(...binds);
}

const byState = (counts: D1Result): Counts => {
  const all = Object.fromEntries(ISSUE_STATES.map((s) => [s, 0])) as Counts;
  for (const c of counts.results as { state: IssueState; n: number }[]) all[c.state] = c.n;
  return all;
};

const openOf = (counts: Counts): number => ISSUE_STATES.filter((s) => !isClosed(s)).reduce((n, s) => n + counts[s], 0);

export async function listIssueRows(
  db: D1Database,
  f: IssueFilter,
): Promise<{ rows: IssueRow[]; counts: Counts; more: boolean }> {
  const [rows, counts] = (await db.batch([rowsOf(db, f), countsOf(db, f)])) as [D1Result<IssueRow>, D1Result];
  return { rows: rows.results.slice(0, f.limit), counts: byState(counts), more: rows.results.length > f.limit };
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
  db: D1Database,
  f: Omit<IssueFilter, "limit">,
  limits: { active: number; backlog: number; closed: number; waiting: number },
): Promise<Overview> {
  const deciding = { ...f, deciding: true, states: ISSUE_STATES.filter((s) => !isClosed(s)) };
  const [active, backlog, closed, waiting, counts, waits] = (await db.batch([
    rowsOf(db, { ...f, states: ["in_progress", "in_review", "todo"], limit: limits.active }),
    rowsOf(db, { ...f, states: ["backlog"], limit: limits.backlog }),
    rowsOf(db, { ...f, states: ISSUE_STATES.filter(isClosed), order: "closed", limit: limits.closed }),
    rowsOf(db, { ...deciding, order: "waiting", texts: "waiting", limit: limits.waiting }),
    countsOf(db, f),
    countsOf(db, deciding),
  ])) as [D1Result<IssueRow>, D1Result<IssueRow>, D1Result<IssueRow>, D1Result<IssueRow>, D1Result, D1Result];
  return {
    rows: [
      ...active.results.slice(0, limits.active),
      ...backlog.results.slice(0, limits.backlog),
      ...closed.results.slice(0, limits.closed),
    ],
    counts: byState(counts),
    waiting: waiting.results.slice(0, limits.waiting),
    waits: openOf(byState(waits)),
  };
}

/**
 * Changes with every change of an issue that is not in one of the `hidden` projects. Whoever shows issues compares it to know
 * when to read them again: it costs one row, a list thousands, and Cloudflare's free plan has 5 million a day.
 */
export async function pulse(db: D1Database, hidden: ReadonlySet<string> = NONE): Promise<string> {
  const newest = db
    .prepare(`select updated_at as v from issues where project not in ${IDS} order by updated_at desc limit 1`)
    .bind(JSON.stringify([...hidden]));
  return (await newest.first<string>("v")) ?? "0";
}

export async function listIssues(db: D1Database, origin: string, f: IssueFilter): Promise<IssueListResponse> {
  const { rows, counts, more } = await listIssueRows(db, f);
  return { issues: await summaries(db, origin, rows, f.hidden), counts, more };
}

interface Named {
  issue_id: string;
  key: string;
  number: number;
  project: string;
}

/** Issues as lists show them, with what hangs on each. */
export async function summaries(
  db: D1Database,
  origin: string,
  rows: IssueRow[],
  hidden: ReadonlySet<string> = NONE,
): Promise<IssueSummary[]> {
  if (!rows.length) return [];
  const those = (of: (r: IssueRow) => string | null) => JSON.stringify([...new Set(rows.flatMap((r) => of(r) ?? []))]);
  const ids = those((r) => r.id);
  const [labels, blockers, pulls, parts, comments, parents, milestones, questions] = (await db.batch([
    db.prepare(`select issue_id, label from issue_labels where issue_id in ${IDS} order by label`).bind(ids),
    db
      .prepare(
        `select l.to_id as issue_id, t.key, i.number, i.project from issue_links l join issues i on i.id = l.from_id join issue_trackers t on t.project = i.project
         where l.kind = 'blocks' and l.to_id in ${IDS} and i.deleted_at is null and i.state not in ${CLOSED} order by t.key, i.number`,
      )
      .bind(ids),
    db
      .prepare(
        `select issue_id, url, title, state, relation from issue_refs where kind = 'pull' and unlinked = 0 and issue_id in ${IDS} order by created_at, url`,
      )
      .bind(ids),
    db
      .prepare(
        `select parent as issue_id, count(*) as total, sum(state = 'done') as done from issues where parent in ${IDS} and deleted_at is null and state <> 'canceled' group by parent`,
      )
      .bind(ids),
    db
      .prepare(`select issue_id, count(*) as n from issue_comments where issue_id in ${IDS} group by issue_id`)
      .bind(ids),
    db
      .prepare(
        `select i.id as issue_id, t.key, i.number, i.project from ${FROM} where i.id in ${IDS} and i.deleted_at is null`,
      )
      .bind(those((r) => r.parent)),
    db.prepare(`select id, name from issue_milestones where id in ${IDS}`).bind(those((r) => r.milestone)),
    db
      .prepare(
        `select c.* from issue_comments c where ${OPEN_QUESTION} and c.issue_id in ${IDS} order by c.created_at, c.n`,
      )
      .bind(those((r) => r.decision_at && r.id)),
  ])) as [
    D1Result<{ issue_id: string; label: string }>,
    D1Result<Named>,
    D1Result<Pick<IssueRefRow, "issue_id" | "url" | "title" | "state" | "relation">>,
    D1Result<{ issue_id: string; total: number; done: number }>,
    D1Result<{ issue_id: string; n: number }>,
    D1Result<Named>,
    D1Result<{ id: string; name: string }>,
    D1Result<CommentRow>,
  ];
  const by = <T extends { issue_id: string }>(list: T[]) => {
    const m = new Map<string, T[]>();
    for (const x of list) m.has(x.issue_id) ? m.get(x.issue_id)!.push(x) : m.set(x.issue_id, [x]);
    return m;
  };
  const labelsBy = by(labels.results);
  const blockersBy = by(blockers.results.filter((b) => !hidden.has(b.project)));
  const pullsBy = by(pulls.results);
  const partsBy = new Map(parts.results.map((p) => [p.issue_id, p]));
  const commentsBy = new Map(comments.results.map((c) => [c.issue_id, c.n]));
  const parentsBy = new Map(parents.results.map((p) => [p.issue_id, `${p.key}-${p.number}`]));
  const milestonesBy = new Map(milestones.results.map((m) => [m.id, m.name]));
  const questionsBy = by(questions.results);
  return rows.map((r) => {
    const part = partsBy.get(r.id);
    return {
      key: keyOf(r),
      url: issueUrl(origin, keyOf(r)),
      project: r.project,
      title: r.title,
      state: r.state,
      priority: r.priority,
      labels: (labelsBy.get(r.id) ?? []).map((l) => l.label),
      decision_since: r.decision_at,
      questions: (questionsBy.get(r.id) ?? []).map(questionView),
      milestone: (r.milestone && milestonesBy.get(r.milestone)) ?? null,
      parent: (r.parent && parentsBy.get(r.parent)) ?? null,
      branch: r.branch,
      blocked_by: (blockersBy.get(r.id) ?? []).map((b) => `${b.key}-${b.number}`),
      pulls: (pullsBy.get(r.id) ?? []).map((p) => ({
        url: p.url,
        title: p.title,
        state: p.state,
        closes: p.relation === "closes",
      })),
      boxes: r.boxes ? { done: r.boxes_done, total: r.boxes } : null,
      parts: part ? { done: part.done, total: part.total } : null,
      comments: commentsBy.get(r.id) ?? 0,
      created_at: r.created_at,
      updated_at: r.updated_at,
      closed_at: r.closed_at,
    };
  });
}

export interface CommentRow {
  n: number;
  id: string;
  issue_id: string;
  reply_to: string | null;
  author_user: string | null;
  author_device: string | null;
  author_name: string;
  body: string;
  asks: number;
  choices: string | null;
  settled_at: string | null;
  answers: number;
  created_at: string;
  edited_at: string | null;
  source: string | null;
}

/** A comment `c` that asks something which is not settled. */
export const OPEN_QUESTION = "c.asks = 1 and c.settled_at is null";

const choicesOf = (json: string | null): string[] => (json ? (JSON.parse(json) as string[]) : []);

/** Changes with the text of a question, so that an answer can tell which text it is to. */
export const asOf = (c: Pick<CommentRow, "created_at" | "edited_at">): string => c.edited_at ?? c.created_at;

const questionView = (c: CommentRow): IssueQuestion => ({
  id: c.id,
  body: c.body,
  choices: choicesOf(c.choices),
  author: c.author_name,
  asked_at: c.created_at,
  as_of: asOf(c),
});

/** Everything about an issue; for its page also its history, and what it is linked with and its comments as they are kept. */
export async function issueDetail(
  db: D1Database,
  origin: string,
  row: IssueRow,
  hidden: ReadonlySet<string> = NONE,
): Promise<IssueDetail & { events: IssueEventRow[]; refs: IssueRefRow[]; comments_raw: CommentRow[] }> {
  const [summary] = await summaries(db, origin, [row], hidden);
  const [near, refs, comments, events] = (await db.batch([
    db
      .prepare(
        `select ${COLUMNS}, 'part' as how from ${FROM} where i.parent = ?1 and i.deleted_at is null
         union all select ${COLUMNS}, 'parent' from ${FROM} where i.id = ?2 and i.deleted_at is null
         union all select ${COLUMNS}, 'to:' || l.kind from issue_links l join issues i on i.id = l.to_id join issue_trackers t on t.project = i.project where l.from_id = ?1 and i.deleted_at is null
         union all select ${COLUMNS}, 'from:' || l.kind from issue_links l join issues i on i.id = l.from_id join issue_trackers t on t.project = i.project where l.to_id = ?1 and i.deleted_at is null`,
      )
      .bind(row.id, row.parent ?? ""),
    db
      .prepare(
        `select r.*, coalesce(a.title, r.title) as title, a.project as page_project from issue_refs r left join artifacts a on a.id = r.page_id
         where r.issue_id = ? and r.unlinked = 0 and (r.page_id is null or (a.id is not null and a.deleted_at is null)) order by r.created_at, r.url`,
      )
      .bind(row.id),
    db
      .prepare(
        `select c.*, u.name as agent_of, w.role, d.name as device_name from issue_comments c left join devices d on d.id = c.author_device left join users u on u.id = d.user_id
         left join users w on w.id = c.author_user where c.issue_id = ? order by c.created_at, c.n`,
      )
      .bind(row.id),
    db
      .prepare(
        `select e.*, u.name as agent_of from issue_events e left join devices d on d.id = e.actor_device left join users u on u.id = d.user_id
         where e.issue_id = ? order by e.at, e.rowid`,
      )
      .bind(row.id),
  ])) as [D1Result<IssueRow & { how: string }>, D1Result<IssueRefRow>, D1Result<CommentBy>, D1Result<IssueEventRow>];
  const linked = (how: string): IssueLinked[] =>
    near.results
      .filter((n) => n.how === how && !hidden.has(n.project))
      .sort((a, b) => ISSUE_STATES.indexOf(a.state) - ISSUE_STATES.indexOf(b.state) || a.number - b.number)
      .map((n) => ({ key: keyOf(n), url: issueUrl(origin, keyOf(n)), title: n.title, state: n.state }));
  return {
    ...summary!,
    body: row.body,
    author: row.author_name,
    by_agent: row.author_device !== null && row.author_user === null,
    started_at: row.started_at,
    parent_issue: linked("parent")[0] ?? null,
    parts_list: near.results
      .filter((n) => n.how === "part")
      .sort((a, b) => a.number - b.number)
      .map((n) => ({ key: keyOf(n), url: issueUrl(origin, keyOf(n)), title: n.title, state: n.state })),
    blocks: linked("to:blocks"),
    blocked_by_list: linked("from:blocks"),
    related: [...linked("to:related"), ...linked("from:related")],
    duplicate_of: linked("to:duplicate"),
    duplicates: linked("from:duplicate"),
    links: refs.results
      .filter((r) => r.kind !== "pull")
      .map((r) => ({ url: r.url, title: r.title, kind: r.kind as "commit" | "page" | "link" })),
    comment_list: comments.results.map(commentView),
    events: events.results,
    refs: refs.results,
    comments_raw: comments.results,
  };
}

/** A comment, and whose it is. */
interface CommentBy extends CommentRow {
  /** The person whose agent wrote it, and the role of the person who did. */
  agent_of: string | null;
  role: string | null;
  /** The computer it came through. */
  device_name: string | null;
}

function commentView(c: CommentBy): IssueCommentView {
  return {
    id: c.id,
    reply_to: c.reply_to,
    author: c.author_name,
    by_agent: c.author_device !== null && c.author_user === null,
    by_owner: c.role === "root",
    via: c.author_user !== null ? c.device_name : null,
    agent_of: c.author_user === null ? c.agent_of : null,
    body: c.body,
    asks: c.asks === 1,
    choices: choicesOf(c.choices),
    settled: c.settled_at !== null,
    answers: c.answers === 1,
    created_at: c.created_at,
    edited_at: c.edited_at,
  };
}

// --- For the site's search, a page's panel, and the trash ---

export interface IssueHit {
  key: string;
  project: string;
  title: string;
  state: IssueState;
  updated_at: string;
  /** Text around the match, with each match between \u0001 and \u0002; see searchPages. */
  snippet: string;
}

/** Issues that say every word, the best match first; those that are closed after the open ones. */
export async function searchIssues(
  db: D1Database,
  query: string,
  limit: number,
  hidden: ReadonlySet<string> = NONE,
): Promise<IssueHit[]> {
  const words = query.trim().split(/\s+/).filter(Boolean).slice(0, 8);
  if (!words.length) return [];
  const { rows } = await listIssueRows(db, { text: query, hidden, texts: "all", limit });
  return rows.map((r) => {
    const text = r.body.replace(/\s+/g, " ");
    const at = Math.max(0, ...words.map((w) => text.toLowerCase().indexOf(w.toLowerCase())));
    const from = Math.max(0, at - 50);
    let snippet = `${from ? "…" : ""}${text.slice(from, from + 160)}${from + 160 < text.length ? "…" : ""}`;
    for (const w of words)
      snippet = snippet.replace(
        new RegExp(w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"),
        (m) => `${MARK_START}${m}${MARK_END}`,
      );
    return { key: keyOf(r), project: r.project, title: r.title, state: r.state, updated_at: r.updated_at, snippet };
  });
}

/** The issues that a page belongs to: they link to it, or their texts do. */
export async function issuesOfPage(
  db: D1Database,
  pageId: string,
  hidden: ReadonlySet<string> = NONE,
): Promise<{ key: string; title: string; state: IssueState }[]> {
  const { results } = await db
    .prepare(
      `select ${COLUMNS} from ${FROM} where i.id in (select issue_id from issue_refs where page_id = ?) and i.deleted_at is null order by ${ORDER}`,
    )
    .bind(pageId)
    .all<IssueRow>();
  return results.filter((r) => !hidden.has(r.project)).map((r) => ({ key: keyOf(r), title: r.title, state: r.state }));
}

export async function trashedIssues(db: D1Database): Promise<IssueRow[]> {
  return (
    await db
      .prepare(`select ${COLUMNS} from ${FROM} where i.deleted_at is not null order by i.deleted_at desc`)
      .all<IssueRow>()
  ).results;
}
