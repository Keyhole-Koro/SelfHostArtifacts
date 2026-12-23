/**
 * Issues (0021_issues.sql): what is to be done in a project, and where each thing stands. Every change
 * leaves an event, so an issue's page can tell its history, and nothing an agent overwrites is lost: the
 * event of a new description keeps the old one.
 *
 * What the owner has to decide is a field of an issue (decision_at), raised together with the question and
 * lowered by the owner's answer, so that "waiting for you" cannot go stale the way a label does.
 */
import {
  ISSUE_STATES,
  STATE_NAMES,
  isClosed,
  issueRef,
  pageIdsIn,
  setBoxes,
  taskBoxes,
  type IssueCommentView,
  type IssueCreate,
  type IssueDetail,
  type IssueLinked,
  type IssueListResponse,
  type IssuePull,
  type IssueRef,
  type IssueState,
  type IssueSummary,
  type IssueUpdate,
  type TrackerSummary,
} from "@artifact/shared";
import { randomId } from "../lib/encoding.ts";
import { merge3 } from "../merge.ts";
import { MARK_END, MARK_START } from "./search.ts";
import { ensureSpace } from "./spaces.ts";

/** Something that cannot be done as asked. The message says what to do instead; agents read it as it is. */
export class IssueProblem extends Error {
  readonly status: 400 | 403 | 404 | 409;
  readonly code: string;
  constructor(status: 400 | 403 | 404 | 409, code: string, message: string) {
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
  closes: number;
  named: number;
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
}

const COLUMNS = "i.*, t.key as tracker_key";
const FROM = "issues i join issue_trackers t on t.project = i.project";
/** Ids handed over as one JSON parameter: D1 binds at most 100. */
const IDS = "(select value from json_each(?))";
const CLOSED = "('done', 'canceled')";

export const keyOf = (i: Pick<IssueRow, "tracker_key" | "number">): string => `${i.tracker_key}-${i.number}`;
export const issueUrl = (origin: string, key: string): string => `${origin}/issues/${key}`;
const refKey = (r: IssueRef): string => `${r.key}-${r.number}`;
const NONE: ReadonlySet<string> = new Set();

// --- Trackers ---

export async function listTrackers(db: D1Database): Promise<TrackerRow[]> {
  return (await db.prepare("select * from issue_trackers order by project collate nocase").all<TrackerRow>()).results;
}

/** The tracker of a project, however the name's letters are cased. */
export async function trackerOf(db: D1Database, project: string): Promise<TrackerRow | null> {
  return db.prepare("select * from issue_trackers where project = ? collate nocase order by project = ? desc limit 1").bind(project, project).first<TrackerRow>();
}

/** Starts the issues of a project, numbered from 1 as KEY-1. */
export async function createTracker(db: D1Database, project: string, key: string): Promise<TrackerRow> {
  const has = await trackerOf(db, project);
  if (has) {
    if (has.key === key) return has;
    throw new IssueProblem(409, "tracker_exists", `The project ${has.project} keeps its issues as ${has.key}-1, ${has.key}-2, …`);
  }
  const taken = await db.prepare("select project from issue_trackers where key = ?").bind(key).first<{ project: string }>();
  if (taken) throw new IssueProblem(409, "key_taken", `${key} is the key of the project ${taken.project}. Pick another.`);
  const now = new Date().toISOString();
  await db.batch([ensureSpace(db, project, now), db.prepare("insert or ignore into issue_trackers (project, key, created_at) values (?, ?, ?)").bind(project, key, now)]);
  return (await trackerOf(db, project))!;
}

export async function trackerSummaries(db: D1Database, origin: string, hidden: ReadonlySet<string> = NONE): Promise<TrackerSummary[]> {
  const [trackers, counts, milestones, labels] = (await db.batch([
    db.prepare("select * from issue_trackers order by project collate nocase"),
    db.prepare(`select project, count(*) as open, count(decision_at) as deciding from issues where deleted_at is null and state not in ${CLOSED} group by project`),
    db.prepare(
      `select m.*, (select count(*) from issues i where i.milestone = m.id and i.deleted_at is null and i.state <> 'canceled') as total,
              (select count(*) from issues i where i.milestone = m.id and i.deleted_at is null and i.state = 'done') as done
       from issue_milestones m order by m.closed_at is not null, m.due is null, m.due, m.created_at`,
    ),
    db.prepare(
      `select i.project, l.label, count(*) as n from issue_labels l join issues i on i.id = l.issue_id where i.deleted_at is null
       group by i.project, l.label order by n desc, l.label`,
    ),
  ])) as [D1Result<TrackerRow>, D1Result<{ project: string; open: number; deciding: number }>, D1Result<MilestoneRow & { done: number; total: number }>, D1Result<{ project: string; label: string }>];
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
        milestones: milestones.results.filter((m) => m.project === t.project).map((m) => ({ name: m.name, due: m.due, closed: m.closed_at !== null, done: m.done, total: m.total })),
        labels: labels.results.filter((l) => l.project === t.project).map((l) => l.label),
      };
    });
}

/** How many issues are open in each project. */
export async function openIssues(db: D1Database): Promise<Map<string, number>> {
  const { results } = await db.prepare(`select project, count(*) as n from issues where deleted_at is null and state not in ${CLOSED} group by project`).all<{ project: string; n: number }>();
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
  return db.prepare(`select ${COLUMNS} from ${FROM} where i.id = ? ${trashed ? "" : "and i.deleted_at is null"}`).bind(id).first<IssueRow>();
}

/** The issue a key names, or a problem that says there is none. */
export async function needIssue(db: D1Database, key: string): Promise<IssueRow> {
  const ref = issueRef(key);
  if (!ref) throw new IssueProblem(400, "bad_issue", `"${key.slice(0, 40)}" is not an issue; write one as MED-12.`);
  const row = await findIssue(db, ref);
  if (row) return row;
  const trackers = await listTrackers(db);
  const known = trackers.find((t) => t.key === ref.key);
  throw new IssueProblem(
    404,
    "not_found",
    known ? `There is no issue ${refKey(ref)} (or it was deleted); the newest of ${known.project} is ${known.key}-${known.next - 1}.` : `No project has the key ${ref.key}.${trackers.length ? ` There are: ${trackers.map((t) => `${t.key} (${t.project})`).join(", ")}.` : ""}`,
  );
}

/** The issues of these keys, each of which has to exist. */
async function needIssues(db: D1Database, refs: IssueRef[]): Promise<Map<string, IssueRow>> {
  const rows = new Map((await findIssues(db, refs)).map((r) => [keyOf(r), r]));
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
  /** The lately closed first, instead of by state and priority. */
  closedFirst?: boolean;
  limit: number;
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
  for (const l of f.labels ?? []) add("exists (select 1 from issue_labels l where l.issue_id = i.id and l.label = ? collate nocase)", l);
  if (f.milestone === null) add("i.milestone is null");
  else if (f.milestone !== undefined) add("i.milestone in (select id from issue_milestones where name = ? collate nocase)", f.milestone);
  if (f.parent !== undefined) add("i.parent = ?", f.parent);
  if (f.deciding) add("i.decision_at is not null");
  if (f.since) add("i.updated_at >= ?", f.since);
  for (const w of (f.text ?? "").trim().split(/\s+/).filter(Boolean).slice(0, 8)) {
    const ref = issueRef(w);
    if (ref) add("(t.key = ? and i.number = ?)", ref.key, ref.number);
    else if (/^#?\d{1,7}$/.test(w)) add("(i.number = ? or i.title like ? escape '\\')", Number(w.replace("#", "")), like(w));
    // A word under 3 characters cannot use the trigram index; see searchPages.
    else if ([...w].length >= 3) add("i.id in (select id from issue_text where issue_text match ?)", `"${w.replace(/"/g, '""')}"`);
    else add("i.id in (select id from issue_text where title like ? escape '\\' or body like ? escape '\\' or comments like ? escape '\\')", like(w), like(w), like(w));
  }
  return { sql: parts.join(" and "), binds };
}

/** In progress first, then in review, todo, backlog and the closed; in each, the urgent and the lately changed first. */
const ORDER = `case i.state when 'in_progress' then 0 when 'in_review' then 1 when 'todo' then 2 when 'backlog' then 3 when 'done' then 4 else 5 end,
  case i.priority when 0 then 5 else i.priority end, i.updated_at desc, i.number desc`;

export async function listIssueRows(db: D1Database, f: IssueFilter): Promise<{ rows: IssueRow[]; counts: Record<IssueState, number>; more: boolean }> {
  const { sql, binds } = condition(f);
  const states = f.states ? `and i.state in ${IDS}` : "";
  const [rows, counts] = (await db.batch([
    db.prepare(`select ${COLUMNS} from ${FROM} where ${sql} ${states} order by ${f.closedFirst ? "i.closed_at desc, i.number desc" : ORDER} limit ?`).bind(...binds, ...(f.states ? [JSON.stringify(f.states)] : []), f.limit + 1),
    db.prepare(`select i.state, count(*) as n from ${FROM} where ${sql} group by i.state`).bind(...binds),
  ])) as [D1Result<IssueRow>, D1Result<{ state: IssueState; n: number }>];
  const byState = Object.fromEntries(ISSUE_STATES.map((s) => [s, 0])) as Record<IssueState, number>;
  for (const c of counts.results) byState[c.state] = c.n;
  return { rows: rows.results.slice(0, f.limit), counts: byState, more: rows.results.length > f.limit };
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
export async function summaries(db: D1Database, origin: string, rows: IssueRow[], hidden: ReadonlySet<string> = NONE): Promise<IssueSummary[]> {
  if (!rows.length) return [];
  const ids = JSON.stringify(rows.map((r) => r.id));
  const [labels, blockers, pulls, parts, comments, parents, milestones, questions] = (await db.batch([
    db.prepare(`select issue_id, label from issue_labels where issue_id in ${IDS} order by label`).bind(ids),
    db
      .prepare(
        `select l.to_id as issue_id, t.key, i.number, i.project from issue_links l join issues i on i.id = l.from_id join issue_trackers t on t.project = i.project
         where l.kind = 'blocks' and l.to_id in ${IDS} and i.deleted_at is null and i.state not in ${CLOSED} order by t.key, i.number`,
      )
      .bind(ids),
    db.prepare(`select issue_id, url, title, state, closes from issue_refs where kind = 'pull' and issue_id in ${IDS} order by created_at, url`).bind(ids),
    db.prepare(`select parent as issue_id, count(*) as total, sum(state = 'done') as done from issues where parent in ${IDS} and deleted_at is null and state <> 'canceled' group by parent`).bind(ids),
    db.prepare(`select issue_id, count(*) as n from issue_comments where issue_id in ${IDS} group by issue_id`).bind(ids),
    db.prepare(`select i.id as issue_id, t.key, i.number, i.project from ${FROM} where i.id in (select parent from issues where id in ${IDS}) and i.deleted_at is null`).bind(ids),
    db.prepare(`select id, name from issue_milestones where id in (select milestone from issues where id in ${IDS})`).bind(ids),
    db
      .prepare(
        `select c.id, c.issue_id, c.body, c.choices, c.author_name, c.created_at from issue_comments c join issues i on i.id = c.issue_id
         where c.asks = 1 and i.decision_at is not null and c.issue_id in ${IDS} order by c.created_at`,
      )
      .bind(ids),
  ])) as [
    D1Result<{ issue_id: string; label: string }>,
    D1Result<Named>,
    D1Result<Pick<IssueRefRow, "issue_id" | "url" | "title" | "state" | "closes">>,
    D1Result<{ issue_id: string; total: number; done: number }>,
    D1Result<{ issue_id: string; n: number }>,
    D1Result<Named>,
    D1Result<{ id: string; name: string }>,
    D1Result<Pick<CommentRow, "id" | "issue_id" | "body" | "choices" | "author_name" | "created_at">>,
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
  const questionsBy = new Map(questions.results.map((q) => [q.issue_id, { id: q.id, body: q.body, choices: choicesOf(q.choices), author: q.author_name, asked_at: q.created_at }]));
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
      question: questionsBy.get(r.id) ?? null,
      milestone: (r.milestone && milestonesBy.get(r.milestone)) ?? null,
      parent: (r.parent && parentsBy.get(r.parent)) ?? null,
      branch: r.branch,
      blocked_by: (blockersBy.get(r.id) ?? []).map((b) => `${b.key}-${b.number}`),
      pulls: (pullsBy.get(r.id) ?? []).map((p) => ({ url: p.url, title: p.title, state: p.state, closes: p.closes === 1 })),
      boxes: r.boxes ? { done: r.boxes_done, total: r.boxes } : null,
      parts: part ? { done: part.done, total: part.total } : null,
      comments: commentsBy.get(r.id) ?? 0,
      created_at: r.created_at,
      updated_at: r.updated_at,
      closed_at: r.closed_at,
    };
  });
}

interface CommentRow {
  id: string;
  issue_id: string;
  reply_to: string | null;
  author_user: string | null;
  author_device: string | null;
  author_name: string;
  body: string;
  asks: number;
  choices: string | null;
  answers: number;
  created_at: string;
  edited_at: string | null;
  source: string | null;
  /** The person whose agent wrote it, and the role of the person who did. */
  agent_of: string | null;
  role: string | null;
  /** The computer it came through. */
  device_name: string | null;
}

const choicesOf = (json: string | null): string[] => (json ? (JSON.parse(json) as string[]) : []);

/** Everything about an issue. `events` is its history, for its page. */
export async function issueDetail(db: D1Database, origin: string, row: IssueRow, hidden: ReadonlySet<string> = NONE): Promise<IssueDetail & { events: IssueEventRow[]; refs: IssueRefRow[] }> {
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
         where r.issue_id = ? and (r.page_id is null or (a.id is not null and a.deleted_at is null)) order by r.created_at, r.url`,
      )
      .bind(row.id),
    db
      .prepare(
        `select c.*, u.name as agent_of, w.role, d.name as device_name from issue_comments c left join devices d on d.id = c.author_device left join users u on u.id = d.user_id
         left join users w on w.id = c.author_user where c.issue_id = ? order by c.created_at, c.id`,
      )
      .bind(row.id),
    db
      .prepare(
        `select e.*, u.name as agent_of from issue_events e left join devices d on d.id = e.actor_device left join users u on u.id = d.user_id
         where e.issue_id = ? order by e.at, e.rowid`,
      )
      .bind(row.id),
  ])) as [D1Result<IssueRow & { how: string }>, D1Result<IssueRefRow>, D1Result<CommentRow>, D1Result<IssueEventRow>];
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
    parts_list: near.results.filter((n) => n.how === "part").sort((a, b) => a.number - b.number).map((n) => ({ key: keyOf(n), url: issueUrl(origin, keyOf(n)), title: n.title, state: n.state })),
    blocks: linked("to:blocks"),
    blocked_by_list: linked("from:blocks"),
    related: [...linked("to:related"), ...linked("from:related")],
    duplicate_of: linked("to:duplicate"),
    duplicates: linked("from:duplicate"),
    links: refs.results.filter((r) => r.kind !== "pull").map((r) => ({ url: r.url, title: r.title, kind: r.kind as "commit" | "page" | "link" })),
    comment_list: comments.results.map(commentView),
    events: events.results,
    refs: refs.results,
  };
}

function commentView(c: CommentRow): IssueCommentView {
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
    answers: c.answers === 1,
    created_at: c.created_at,
    edited_at: c.edited_at,
  };
}

// --- Statements that a change is made of ---

export function event(db: D1Database, issueId: string, actor: IssueActor, kind: string, detail?: object, at = new Date().toISOString()): D1PreparedStatement {
  return db
    .prepare("insert into issue_events (id, issue_id, at, actor_user, actor_device, actor_name, kind, detail) values (?, ?, ?, ?, ?, ?, ?, ?)")
    .bind(randomId(), issueId, at, actor.userId, actor.deviceId, actor.name, kind, detail ? JSON.stringify(detail) : null);
}

/** Makes the search find what the issue and its comments say now. */
export function indexStatements(db: D1Database, issueId: string): D1PreparedStatement[] {
  return [
    db.prepare("delete from issue_text where id = ?").bind(issueId),
    db
      .prepare(
        `insert into issue_text (id, title, body, comments)
         select i.id, i.title, i.body, coalesce((select group_concat(c.body, char(10)) from issue_comments c where c.issue_id = i.id), '') from issues i where i.id = ?`,
      )
      .bind(issueId),
  ];
}

const touch = (db: D1Database, issueId: string, now: string) => db.prepare("update issues set updated_at = ? where id = ?").bind(now, issueId);

/**
 * Keeps the pages of this site that an issue's texts link to among its links: adds those now named and drops
 * those no longer named, but for the ones somebody linked by hand.
 */
export async function syncPages(db: D1Database, origin: string, issueId: string): Promise<void> {
  const { results } = await db.prepare("select body from issues where id = ?1 union all select body from issue_comments where issue_id = ?1").bind(issueId).all<{ body: string }>();
  const ids = JSON.stringify(pageIdsIn(results.map((r) => r.body).join("\n"), origin));
  const now = new Date().toISOString();
  await db.batch([
    db.prepare(`delete from issue_refs where issue_id = ? and kind = 'page' and named = 1 and page_id not in ${IDS}`).bind(issueId, ids),
    db
      .prepare(
        `insert or ignore into issue_refs (issue_id, url, kind, title, named, page_id, created_at, updated_at)
         select ?, ? || a.id, 'page', a.title, 1, a.id, ?, ? from artifacts a where a.id in ${IDS}`,
      )
      .bind(issueId, `${origin}/a/`, now, now, ids),
  ]);
}

const boxesOf = (body: string): [total: number, done: number] => {
  const boxes = taskBoxes(body);
  return [boxes.length, boxes.filter((b) => b.done).length];
};

/** The labels as the project already spells them: "bug" becomes "Bug" where there is one. */
async function spelled(db: D1Database, project: string, labels: string[]): Promise<string[]> {
  if (!labels.length) return [];
  const { results } = await db
    .prepare("select l.label, count(*) as n from issue_labels l join issues i on i.id = l.issue_id where i.project = ? group by l.label order by n desc")
    .bind(project)
    .all<{ label: string }>();
  const out = new Map<string, string>();
  for (const l of labels) {
    const lower = l.toLowerCase();
    if (!out.has(lower)) out.set(lower, results.find((r) => r.label.toLowerCase() === lower)?.label ?? l);
  }
  return [...out.values()];
}

export async function listMilestones(db: D1Database, project: string): Promise<MilestoneRow[]> {
  return (await db.prepare("select * from issue_milestones where project = ? order by closed_at is not null, due is null, due, created_at").bind(project).all<MilestoneRow>()).results;
}

async function needMilestone(db: D1Database, project: string, name: string): Promise<MilestoneRow> {
  const all = await listMilestones(db, project);
  const lower = name.replace(/\s+/g, " ").trim().toLowerCase();
  const found = all.find((m) => m.name.toLowerCase() === lower);
  if (found) return found;
  throw new IssueProblem(400, "no_milestone", `${project} has no milestone "${name}".${all.length ? ` There are: ${all.map((m) => `"${m.name}"`).join(", ")}.` : ""} Make it first (issue_milestone, or: artifact issue milestone "${name}").`);
}

/** Makes a milestone, or changes the one of that name. */
export async function saveMilestone(
  db: D1Database,
  m: { project: string; name: string; rename?: string; body?: string; due?: string | null; closed?: boolean },
): Promise<{ row: MilestoneRow; created: boolean }> {
  const all = await listMilestones(db, m.project);
  const same = (name: string) => all.find((x) => x.name.toLowerCase() === name.toLowerCase());
  const found = same(m.name);
  const now = new Date().toISOString();
  if (!found) {
    if (m.rename) throw new IssueProblem(404, "not_found", `${m.project} has no milestone "${m.name}".`);
    const id = randomId();
    await db
      .prepare("insert into issue_milestones (id, project, name, body, due, closed_at, created_at) values (?, ?, ?, ?, ?, ?, ?)")
      .bind(id, m.project, m.name, m.body ?? "", m.due ?? null, m.closed ? now : null, now)
      .run();
  } else {
    if (m.rename && same(m.rename) && same(m.rename) !== found) throw new IssueProblem(409, "milestone_exists", `${m.project} already has a milestone "${m.rename}".`);
    await db
      .prepare("update issue_milestones set name = ?, body = ?, due = ?, closed_at = ? where id = ?")
      .bind(m.rename ?? found.name, m.body ?? found.body, m.due === undefined ? found.due : m.due, m.closed === undefined ? found.closed_at : m.closed ? (found.closed_at ?? now) : null, found.id)
      .run();
  }
  const row = (await listMilestones(db, m.project)).find((x) => x.name.toLowerCase() === (m.rename ?? m.name).toLowerCase())!;
  return { row, created: !found };
}

export async function deleteMilestone(db: D1Database, id: string): Promise<void> {
  await db.batch([db.prepare("update issues set milestone = null where milestone = ?").bind(id), db.prepare("delete from issue_milestones where id = ?").bind(id)]);
}

/** What kind of thing an address is, and the page of this site it names. */
export function refKind(url: string, origin: string): { kind: IssueRefRow["kind"]; page: string | null; url: string } {
  const page = url.startsWith(`${origin}/a/`) ? /^\/a\/([0-9a-z]{16})(?![0-9a-z])/.exec(url.slice(origin.length))?.[1] : undefined;
  if (page) return { kind: "page", page, url: `${origin}/a/${page}` };
  const pull = /^(https:\/\/[^\s/]+\/[^\s/]+\/[^\s/]+\/pull\/\d+)(?:[/?#].*)?$/.exec(url)?.[1];
  if (pull) return { kind: "pull", page: null, url: pull };
  return { kind: /^https:\/\/[^\s/]+\/[^\s/]+\/[^\s/]+\/commit\/[0-9a-f]{7,64}$/.test(url) ? "commit" : "link", page: null, url };
}

function refStatements(db: D1Database, origin: string, issueId: string, actor: IssueActor, links: { url: string; title?: string }[], now: string): D1PreparedStatement[] {
  return links.flatMap((l) => {
    const { kind, page, url } = refKind(l.url, origin);
    return [
      db
        .prepare(
          `insert into issue_refs (issue_id, url, kind, title, page_id, created_at, updated_at) values (?, ?, ?, ?, ?, ?, ?)
           on conflict (issue_id, url) do update set title = coalesce(excluded.title, title), named = 0`,
        )
        .bind(issueId, url, kind, l.title || null, page, now, now),
      event(db, issueId, actor, "ref", { url, title: l.title || undefined }, now),
    ];
  });
}

const MIRROR = { blocks: "blocked_by", blocked_by: "blocks", related: "related", duplicate_of: "duplicate", duplicate: "duplicate_of" } as const;
type LinkKind = keyof typeof MIRROR;

/** Links two issues, and tells it in both histories. */
function linkStatements(db: D1Database, actor: IssueActor, issue: IssueRow, kind: LinkKind, other: IssueRow, now: string): D1PreparedStatement[] {
  const [from, to] = kind === "blocked_by" || kind === "duplicate" ? [other, issue] : kind === "related" && other.id < issue.id ? [other, issue] : [issue, other];
  const stored = kind === "related" ? "related" : kind === "blocks" || kind === "blocked_by" ? "blocks" : "duplicate";
  return [
    db.prepare("insert or ignore into issue_links (from_id, to_id, kind) values (?, ?, ?)").bind(from.id, to.id, stored),
    event(db, issue.id, actor, "link", { kind, issue: keyOf(other) }, now),
    event(db, other.id, actor, "link", { kind: MIRROR[kind], issue: keyOf(issue) }, now),
  ];
}

/** What `state` does to an issue's times. */
function stateFields(issue: Pick<IssueRow, "started_at" | "closed_at" | "decision_at">, to: IssueState, now: string): Record<string, string | null> {
  return {
    state: to,
    started_at: issue.started_at ?? (to === "in_progress" || to === "in_review" ? now : null),
    closed_at: isClosed(to) ? (issue.closed_at ?? now) : null,
    // A closed issue waits for nobody.
    ...(isClosed(to) ? { decision_at: null } : {}),
  };
}

function setFields(db: D1Database, id: string, fields: Record<string, string | number | null>): D1PreparedStatement {
  const names = Object.keys(fields);
  return db.prepare(`update issues set ${names.map((n) => `${n} = ?`).join(", ")} where id = ?`).bind(...names.map((n) => fields[n]!), id);
}

/** `child` can go under `parent`: both are of one project, and `parent` is neither the child nor under it. */
async function checkParent(db: D1Database, project: string, parent: IssueRow, child?: IssueRow): Promise<void> {
  if (parent.project !== project) throw new IssueProblem(400, "bad_parent", `${keyOf(parent)} is an issue of ${parent.project}; an issue and what it is a part of share one project.`);
  for (let at: IssueRow | null = parent, n = 0; child && at && n < 20; n++) {
    if (at.id === child.id) throw new IssueProblem(400, "bad_parent", `${keyOf(parent)} is ${keyOf(child)} itself, or a part of it.`);
    at = at.parent ? await issueById(db, at.parent) : null;
  }
}

function commentStatement(db: D1Database, issueId: string, actor: IssueActor, c: { id: string; body: string; replyTo?: string | null; asks?: boolean; choices?: string[]; answers?: boolean }, now: string): D1PreparedStatement {
  return db
    .prepare(
      `insert into issue_comments (id, issue_id, reply_to, author_user, author_device, author_name, body, asks, choices, answers, created_at)
       values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(c.id, issueId, c.replyTo ?? null, actor.userId, actor.deviceId, actor.name, c.body, c.asks ? 1 : 0, c.asks && c.choices?.length ? JSON.stringify(c.choices) : null, c.answers ? 1 : 0, now);
}

// --- Changes ---

export async function createIssue(db: D1Database, origin: string, input: IssueCreate, actor: IssueActor): Promise<IssueRow> {
  let tracker = await trackerOf(db, input.project);
  if (!tracker) {
    if (!input.key) {
      const others = await listTrackers(db);
      throw new IssueProblem(
        400,
        "no_tracker",
        `The project ${input.project} keeps no issues yet. To start them, name a key for them too (key: MED makes MED-1, MED-2, …).${others.length ? ` Projects that keep issues: ${others.map((t) => `${t.project} (${t.key})`).join(", ")}.` : ""}`,
      );
    }
    tracker = await createTracker(db, input.project, input.key);
  } else if (input.key && input.key !== tracker.key) {
    throw new IssueProblem(409, "tracker_exists", `The issues of ${tracker.project} have the key ${tracker.key}, not ${input.key}.`);
  }
  const project = tracker.project;
  const id = randomId();
  const now = new Date().toISOString();
  const state = input.state ?? "todo";
  if (input.decision && isClosed(state)) throw new IssueProblem(400, "closed", "A closed issue waits for no decision.");
  const refs = [...(input.blocks ?? []), ...(input.blocked_by ?? []), ...(input.related ?? []), ...(input.parent ? [input.parent] : [])];
  const others = await needIssues(db, refs);
  const parent = input.parent && others.get(refKey(input.parent))!;
  if (parent) await checkParent(db, project, parent);
  const milestone = input.milestone ? await needMilestone(db, project, input.milestone) : undefined;
  const labels = await spelled(db, project, input.labels ?? []);
  const body = input.body ?? "";
  const [total, done] = boxesOf(body);
  const times = stateFields({ started_at: null, closed_at: null, decision_at: null }, state, now);
  const self = { id, tracker_key: tracker.key, number: 0 } as IssueRow;
  await db.batch([
    db
      .prepare(
        `insert into issues (id, project, number, title, body, state, priority, decision_at, parent, milestone, branch, boxes, boxes_done,
                             author_user, author_device, author_name, created_at, updated_at, started_at, closed_at)
         select ?, project, next, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? from issue_trackers where project = ?`,
      )
      .bind(
        id, input.title, body, state, input.priority ?? 0, input.decision ? now : null, (parent && parent.id) || null, milestone?.id ?? null, input.branch || null, total, done,
        actor.userId, actor.deviceId, actor.name, now, now, times["started_at"]!, times["closed_at"]!, project,
      ),
    db.prepare("update issue_trackers set next = next + 1 where project = ?").bind(project),
    event(db, id, actor, "created", undefined, now),
    ...labels.map((l) => db.prepare("insert or ignore into issue_labels (issue_id, label) values (?, ?)").bind(id, l)),
    ...refStatements(db, origin, id, actor, input.links ?? [], now),
    ...(input.decision ? [commentStatement(db, id, actor, { id: randomId(), body: input.decision, asks: true, choices: input.choices }, now)] : []),
    ...indexStatements(db, id),
  ]);
  const row = (await issueById(db, id))!;
  self.number = row.number;
  // The links name the new issue in the others' histories, so they need its number.
  const links = (["blocks", "blocked_by", "related"] as const).flatMap((kind) => (input[kind] ?? []).flatMap((r) => linkStatements(db, actor, self, kind, others.get(refKey(r))!, now)));
  if (links.length) await db.batch(links);
  if (body.includes("/a/") || input.decision?.includes("/a/")) await syncPages(db, origin, id);
  return row;
}

/** Changes an issue; what cannot be done is refused as a whole. Returns what else there is to say about it. */
export async function updateIssue(db: D1Database, origin: string, issue: IssueRow, u: IssueUpdate, actor: IssueActor): Promise<{ row: IssueRow; notes: string[] }> {
  const now = new Date().toISOString();
  const notes: string[] = [];
  const fields: Record<string, string | number | null> = {};
  const statements: D1PreparedStatement[] = [];
  const say = (kind: string, detail: object) => statements.push(event(db, issue.id, actor, kind, detail, now));

  // The description: written anew, and with task boxes ticked.
  let body = issue.body;
  if (u.body !== undefined && u.body !== issue.body) {
    if (u.base === undefined || u.base === issue.body) body = u.body;
    else {
      const merged = merge3(u.base, u.body, issue.body, { mine: "yours", theirs: "saved meanwhile" });
      if (!merged || merged.conflicts) throw new IssueProblem(409, "body_conflict", `Somebody changed the description of ${keyOf(issue)} since you read it, in the same place. Read it again and make your change to what it says now.`);
      body = merged.text;
      notes.push("The description had changed since you read it; both changes are in it now.");
    }
  }
  const rewritten = body !== issue.body;
  const ticked = u.check?.length || u.uncheck?.length ? tick(body, u.check ?? [], u.uncheck ?? []) : undefined;
  if (ticked) body = ticked.md;
  if (body !== issue.body) {
    const [total, done] = boxesOf(body);
    Object.assign(fields, { body, boxes: total, boxes_done: done });
    if (rewritten) {
      // One person's edits of a sitting are one line of the history, which keeps what it said before the first.
      const last = await db.prepare("select kind, at, actor_user, actor_device from issue_events where issue_id = ? order by at desc, rowid desc limit 1").bind(issue.id).first<IssueEventRow>();
      const same = last?.kind === "body" && last.actor_user === actor.userId && last.actor_device === actor.deviceId && Date.parse(now) - Date.parse(last.at) < SITTING_MS;
      if (!same) say("body", { was: issue.body });
    }
    if (ticked) say("boxes", { done: ticked.done, cleared: ticked.cleared, of: [done, total] });
  }

  if (u.title !== undefined && u.title !== issue.title) {
    fields["title"] = u.title;
    say("title", { from: issue.title, to: u.title });
  }
  if (u.priority !== undefined && u.priority !== issue.priority) {
    fields["priority"] = u.priority;
    say("priority", { from: issue.priority, to: u.priority });
  }

  // Where it stands. An issue somebody works on, on another branch, is not taken from them by accident.
  const to = u.duplicate_of && u.state === undefined ? "canceled" : u.state;
  const claims = to === "in_progress" && u.branch && !u.take;
  if (claims && issue.state === "in_progress" && issue.branch && issue.branch !== u.branch) throw taken(issue);
  if (to !== undefined && to !== issue.state) {
    Object.assign(fields, stateFields(issue, to, now));
    say("state", { from: issue.state, to });
  }
  const closed = isClosed(to ?? issue.state);
  if (u.branch !== undefined && (u.branch || null) !== issue.branch) {
    fields["branch"] = u.branch || null;
    if (u.branch) say("branch", { to: u.branch });
  }

  if (u.milestone !== undefined) {
    const next = u.milestone === null ? null : await needMilestone(db, issue.project, u.milestone);
    if ((next?.id ?? null) !== issue.milestone) {
      fields["milestone"] = next?.id ?? null;
      const was = issue.milestone ? await db.prepare("select name from issue_milestones where id = ?").bind(issue.milestone).first<{ name: string }>() : null;
      say("milestone", { from: was?.name ?? null, to: next?.name ?? null });
    }
  }

  // Labels.
  if (u.labels || u.add_labels || u.remove_labels) {
    const { results } = await db.prepare("select label from issue_labels where issue_id = ?").bind(issue.id).all<{ label: string }>();
    const has = results.map((r) => r.label);
    const off = new Set((u.remove_labels ?? []).map((l) => l.toLowerCase()));
    const want = (await spelled(db, issue.project, [...(u.labels ?? has), ...(u.add_labels ?? [])])).filter((l) => !off.has(l.toLowerCase()));
    const added = want.filter((l) => !has.includes(l));
    const removed = has.filter((l) => !want.includes(l));
    if (added.length || removed.length) {
      statements.push(
        ...removed.map((l) => db.prepare("delete from issue_labels where issue_id = ? and label = ?").bind(issue.id, l)),
        ...added.map((l) => db.prepare("insert or ignore into issue_labels (issue_id, label) values (?, ?)").bind(issue.id, l)),
      );
      say("labels", { added, removed });
    }
  }

  // Other issues.
  const kinds = [["blocks", u.blocks], ["blocked_by", u.blocked_by], ["related", u.related], ["duplicate_of", u.duplicate_of && [u.duplicate_of]]] as const;
  const named = [...kinds.flatMap(([, refs]) => refs ?? []), ...(u.unlink ?? []), ...(u.parent ? [u.parent] : [])];
  const others = named.length ? await needIssues(db, named) : new Map<string, IssueRow>();
  if (kinds.some(([, refs]) => refs?.some((r) => others.get(refKey(r))!.id === issue.id))) throw new IssueProblem(400, "bad_link", "An issue cannot be linked with itself.");
  for (const [kind, refs] of kinds) for (const r of refs ?? []) statements.push(...linkStatements(db, actor, issue, kind, others.get(refKey(r))!, now));
  for (const r of u.unlink ?? []) {
    const other = others.get(refKey(r))!;
    statements.push(db.prepare("delete from issue_links where (from_id = ?1 and to_id = ?2) or (from_id = ?2 and to_id = ?1)").bind(issue.id, other.id));
    say("unlink", { issue: keyOf(other) });
    statements.push(event(db, other.id, actor, "unlink", { issue: keyOf(issue) }, now));
  }
  if (u.parent !== undefined) {
    const parent = u.parent === null ? null : others.get(refKey(u.parent))!;
    if ((parent?.id ?? null) !== issue.parent) {
      if (parent) await checkParent(db, issue.project, parent, issue);
      const was = issue.parent ? await issueById(db, issue.parent) : null;
      fields["parent"] = parent?.id ?? null;
      say("parent", { from: was ? keyOf(was) : null, to: parent ? keyOf(parent) : null });
    }
  }

  // Pages and other addresses.
  statements.push(...refStatements(db, origin, issue.id, actor, u.links ?? [], now));
  for (const link of u.remove_links ?? []) {
    const { url } = refKind(link, origin);
    statements.push(db.prepare("delete from issue_refs where issue_id = ? and url in (?, ?)").bind(issue.id, url, link));
    say("unref", { url });
  }

  // What the owner has to decide.
  if (u.decision) {
    if (closed) throw new IssueProblem(400, "closed", `${keyOf(issue)} is ${STATE_NAMES[to ?? issue.state]}, and a closed issue waits for no decision. Open it again first, or ask in another one.`);
    if (!issue.decision_at) fields["decision_at"] = now;
    statements.push(commentStatement(db, issue.id, actor, { id: randomId(), body: u.decision, asks: true, choices: u.choices }, now));
  } else if ((u.decision === null || u.waiting === false) && issue.decision_at) {
    fields["decision_at"] = null;
    if (!closed) say("settled", {});
  } else if (u.waiting && !issue.decision_at && !closed) {
    fields["decision_at"] = now;
    say("waiting", {});
  }

  if (claims) {
    // Two agents may start it in the same moment; the second is told.
    const won = await db.prepare("update issues set state = 'in_progress', branch = ?1 where id = ?2 and (state <> 'in_progress' or branch is null or branch = ?1)").bind(u.branch!, issue.id).run();
    if (!won.meta.changes) throw taken((await issueById(db, issue.id)) ?? issue);
  }
  if (statements.length || Object.keys(fields).length) {
    await db.batch([
      setFields(db, issue.id, { ...fields, updated_at: now }),
      ...statements,
      ...("title" in fields || "body" in fields || u.decision ? indexStatements(db, issue.id) : []),
    ]);
  }
  if (body !== issue.body || u.decision) await syncPages(db, origin, issue.id);
  return { row: (await issueById(db, issue.id))!, notes };
}

/** One person's edits of a description within this time are one line of the history. */
const SITTING_MS = 30 * 60 * 1000;

const taken = (issue: IssueRow) =>
  new IssueProblem(409, "taken", `${keyOf(issue)} is already in progress on the branch ${issue.branch}. Leave it to whoever works there; to take it over all the same, say so (take, or --take).`);

/** The text with boxes ticked and cleared, or a problem that names the ones it does not have. */
function tick(md: string, check: string[], uncheck: string[]): { md: string; done: string[]; cleared: string[] } {
  const a = setBoxes(md, check, true);
  const b = setBoxes(a.md, uncheck, false);
  const problems = [...a.problems, ...b.problems];
  if (problems.length) throw new IssueProblem(400, "no_box", `${problems.join("; ")}.`);
  return { md: b.md, done: check, cleared: uncheck };
}

/** Ticks one box where it was seen: at a line, with a text. False when the description changed there meanwhile. */
export async function setBoxAt(db: D1Database, issue: IssueRow, at: { line: number; text: string; done: boolean }, actor: IssueActor): Promise<boolean> {
  const box = taskBoxes(issue.body).find((b) => b.line === at.line && b.text === at.text) ?? onlyOne(taskBoxes(issue.body).filter((b) => b.text === at.text));
  if (!box) return false;
  if (box.done === at.done) return true;
  const lines = issue.body.split("\n");
  lines[box.line] = lines[box.line]!.replace(/\[[ xX]\]/, at.done ? "[x]" : "[ ]");
  const body = lines.join("\n");
  const [total, done] = boxesOf(body);
  const now = new Date().toISOString();
  await db.batch([
    setFields(db, issue.id, { body, boxes: total, boxes_done: done, updated_at: now }),
    event(db, issue.id, actor, "boxes", { done: at.done ? [box.text] : [], cleared: at.done ? [] : [box.text], of: [done, total] }, now),
    ...indexStatements(db, issue.id),
  ]);
  return true;
}

const onlyOne = <T>(list: T[]): T | undefined => (list.length === 1 ? list[0] : undefined);

/** Adds a comment. `asks`: the issue waits for the owner to decide; `answers`: the owner has decided. */
export async function addIssueComment(
  db: D1Database,
  origin: string,
  issue: IssueRow,
  c: { body: string; replyTo?: string; asks?: boolean; choices?: string[]; answers?: boolean },
  actor: IssueActor,
): Promise<string> {
  if (c.asks && isClosed(issue.state)) throw new IssueProblem(400, "closed", `${keyOf(issue)} is ${STATE_NAMES[issue.state]}, and a closed issue waits for no decision. Open it again first, or ask in another one.`);
  let replyTo: string | null = null;
  if (c.replyTo) {
    const first = await db.prepare("select id, reply_to from issue_comments where id = ? and issue_id = ?").bind(c.replyTo, issue.id).first<{ id: string; reply_to: string | null }>();
    if (!first) throw new IssueProblem(404, "not_found", `${keyOf(issue)} has no comment ${c.replyTo.slice(0, 40)}.`);
    replyTo = first.reply_to ?? first.id;
  }
  const id = randomId();
  const now = new Date().toISOString();
  await db.batch([
    commentStatement(db, issue.id, actor, { id, body: c.body, replyTo, asks: c.asks, choices: c.choices, answers: c.answers }, now),
    c.asks
      ? db.prepare("update issues set decision_at = coalesce(decision_at, ?1), updated_at = ?1 where id = ?2").bind(now, issue.id)
      : c.answers
        ? db.prepare("update issues set decision_at = null, updated_at = ? where id = ?").bind(now, issue.id)
        : touch(db, issue.id, now),
    ...indexStatements(db, issue.id),
  ]);
  if (c.body.includes("/a/")) await syncPages(db, origin, issue.id);
  return id;
}

export async function getIssueComment(db: D1Database, id: string): Promise<{ id: string; issue_id: string; author_user: string | null; author_device: string | null; body: string } | null> {
  return db.prepare("select id, issue_id, author_user, author_device, body from issue_comments where id = ?").bind(id).first();
}

export async function editIssueComment(db: D1Database, origin: string, issueId: string, id: string, body: string): Promise<void> {
  const now = new Date().toISOString();
  await db.batch([db.prepare("update issue_comments set body = ?, edited_at = ? where id = ?").bind(body, now, id), touch(db, issueId, now), ...indexStatements(db, issueId)]);
  await syncPages(db, origin, issueId);
}

/** Deletes a comment; the replies to it stay, as comments of their own. */
export async function deleteIssueComment(db: D1Database, origin: string, issueId: string, id: string): Promise<void> {
  const now = new Date().toISOString();
  await db.batch([
    db.prepare("update issue_comments set reply_to = null where reply_to = ?").bind(id),
    db.prepare("delete from issue_comments where id = ?").bind(id),
    touch(db, issueId, now),
    ...indexStatements(db, issueId),
  ]);
  await syncPages(db, origin, issueId);
}

// --- Search, the pages' side, and the trash ---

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
export async function searchIssues(db: D1Database, query: string, limit: number, hidden: ReadonlySet<string> = NONE): Promise<IssueHit[]> {
  const words = query.trim().split(/\s+/).filter(Boolean).slice(0, 8);
  if (!words.length) return [];
  const { rows } = await listIssueRows(db, { text: query, hidden, limit });
  return rows.map((r) => {
    const text = r.body.replace(/\s+/g, " ");
    const at = Math.max(0, ...words.map((w) => text.toLowerCase().indexOf(w.toLowerCase())));
    const from = Math.max(0, at - 50);
    let snippet = `${from ? "…" : ""}${text.slice(from, from + 160)}${from + 160 < text.length ? "…" : ""}`;
    for (const w of words) snippet = snippet.replace(new RegExp(w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), (m) => `${MARK_START}${m}${MARK_END}`);
    return { key: keyOf(r), project: r.project, title: r.title, state: r.state, updated_at: r.updated_at, snippet };
  });
}

/** The issues that a page belongs to: they link to it, or their texts do. */
export async function issuesOfPage(db: D1Database, pageId: string, hidden: ReadonlySet<string> = NONE): Promise<{ key: string; title: string; state: IssueState }[]> {
  const { results } = await db.prepare(`select ${COLUMNS} from ${FROM} where i.id in (select issue_id from issue_refs where page_id = ?) and i.deleted_at is null order by ${ORDER}`).bind(pageId).all<IssueRow>();
  return results.filter((r) => !hidden.has(r.project)).map((r) => ({ key: keyOf(r), title: r.title, state: r.state }));
}

export async function trashIssue(db: D1Database, id: string): Promise<void> {
  const now = new Date().toISOString();
  await db.batch([db.prepare("update issues set deleted_at = ?1, updated_at = ?1 where id = ?2 and deleted_at is null").bind(now, id), db.prepare("update issues set parent = null where parent = ?").bind(id)]);
}

export async function restoreIssue(db: D1Database, id: string): Promise<void> {
  await db.prepare("update issues set deleted_at = null, updated_at = ? where id = ?").bind(new Date().toISOString(), id).run();
}

export async function trashedIssues(db: D1Database): Promise<IssueRow[]> {
  return (await db.prepare(`select ${COLUMNS} from ${FROM} where i.deleted_at is not null order by i.deleted_at desc`).all<IssueRow>()).results;
}

/** Statements that forget issues emptied from the trash. Their numbers are not used again. */
export function purgeIssueStatements(db: D1Database, cutoff: string): D1PreparedStatement[] {
  const purged = "select id from issues where deleted_at is not null and deleted_at <= ?1";
  return [
    ...["issue_labels", "issue_refs", "issue_comments", "issue_events"].map((t) => db.prepare(`delete from ${t} where issue_id in (${purged})`).bind(cutoff)),
    db.prepare(`delete from issue_links where from_id in (${purged}) or to_id in (${purged})`).bind(cutoff),
    db.prepare(`delete from issue_text where id in (${purged})`).bind(cutoff),
    db.prepare("delete from issues where deleted_at is not null and deleted_at <= ?1").bind(cutoff),
  ];
}
