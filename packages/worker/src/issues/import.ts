/**
 * Issues brought from another tracker (`artifact issue import linear`), with their numbers, times, authors, comments and
 * links. They come in portions and can be sent again: what is here already is brought up to date, and what is gone there
 * goes here too. Issues and milestones that somebody has changed here since are left alone, with all that hangs on them,
 * and named. So is one whose number another issue has here.
 *
 * The first request says how far the numbers go, so that an issue made here meanwhile takes none of them; the last one
 * tells what holds between the issues.
 */
import type { IssueImport, IssueImportReport } from "@artifact/shared";
import { audit } from "../core/audit.ts";
import { randomId } from "../core/encoding.ts";
import { all, among, batchUnless, run, type Sql, sql } from "../core/sql.ts";
import type { Work } from "../core/work.ts";
import { renameOnFront } from "../fronts/milestones.ts";
import { STALE } from "../fronts/store.ts";
import { withCount } from "./boxes.ts";
import { authorOf, event, type Stamp } from "./history.ts";
import { addLabel } from "./labels.ts";
import { insertLink, linkRow } from "./links.ts";
import { listMilestones, sameName } from "./milestones.ts";
import { mention, namedIn, refKind } from "./refs.ts";
import type { LinkRow, TrackerRow } from "./rows.ts";
import { indexComments, indexIssue, unindexComments } from "./search.ts";
import { trackerFor } from "./trackers.ts";
import { type Fields, newIssue, setIssue, untilWritten, written } from "./writing.ts";

type Milestone = NonNullable<IssueImport["milestones"]>[number];
type Issue = NonNullable<IssueImport["issues"]>[number];
type Relations = NonNullable<IssueImport["relations"]>;

/** How many statements go into one batch: D1 gives a whole batch 30 seconds. */
const BATCH = 200;
const BUSY = "These issues are being changed all the time. Try again.";

/** What all parts of an import need. */
interface Job {
  work: Work;
  tracker: TrackerRow;
  from: string;
  /** What something that is brought is kept as: "linear:<id>". */
  source: (id: string) => string;
  /** Overwrite what was changed here too. */
  force: boolean;
  report: IssueImportReport;
}

export async function importIssues(work: Work, input: IssueImport, force: boolean): Promise<IssueImportReport> {
  const { from, issues = [], milestones = [], relations } = input;
  const tracker = await trackerFor(work, input.project, input.key);
  const report: IssueImportReport = { issues: 0, comments: 0, milestones: 0, links: 0, kept: [], taken: [] };
  const job: Job = { work, tracker, from, source: (id) => `${from}:${id}`, force, report };
  const highest = Math.max(input.highest ?? 0, ...issues.map((issue) => issue.number));
  if (highest)
    await run(
      work.db,
      sql`update issue_trackers set next = max(next, ${highest + 1}) where project = ${tracker.project}`,
    );
  if (milestones.length) await bringMilestones(job, milestones);
  if (issues.length) await bringIssues(job, issues);
  if (relations) await bringRelations(job, relations);
  await audit(
    work,
    "issue.import",
    { type: "project", id: input.project },
    { metadata: { from, issues: report.issues, comments: report.comments } },
  );
  return report;
}

/** They are known by where they are from, whatever they are called now; else by name, as one made here for them. */
async function bringMilestones({ work, tracker, source, force, report }: Job, milestones: Milestone[]): Promise<void> {
  const { db } = work;
  const here = await listMilestones(db, tracker.project);
  const now = new Date().toISOString();
  const statements: Sql[] = [];
  const names = new Map<string, string>();
  for (const { id, name: wanted, body = "", due = null, closed_at = null, created_at } of milestones) {
    const own = here.find((has) => has.source === source(id));
    const adopted = own ?? here.find((has) => has.source === null && sameName(has.name, wanted));
    const isTaken = (name: string) => here.some((has) => has !== own && sameName(has.name, name));
    let name = wanted;
    for (let n = 2; adopted === own && isTaken(name); n++) name = `${wanted.slice(0, 90)} (${n})`;
    report.milestones++;
    if (!adopted) {
      const row = {
        id: randomId(),
        project: tracker.project,
        name,
        body,
        due,
        closed_at,
        created_at,
        source: source(id),
        imported_at: now,
        changed_at: null,
      };
      here.push(row);
      statements.push(sql`insert into issue_milestones (id, project, name, body, due, closed_at, created_at, source,
          imported_at)
        values (${row.id}, ${row.project}, ${name}, ${body}, ${due}, ${closed_at}, ${created_at}, ${row.source}, ${now})`);
    } else if (!force && adopted.changed_at && (!adopted.imported_at || adopted.changed_at > adopted.imported_at)) {
      adopted.source = source(id);
      statements.push(sql`update issue_milestones set source = ${adopted.source} where id = ${adopted.id}`);
    } else {
      if (adopted.name !== name) names.set(adopted.name, name);
      Object.assign(adopted, { name, source: source(id) });
      statements.push(sql`update issue_milestones set name = ${name}, body = ${body}, due = ${due},
          closed_at = ${closed_at}, source = ${adopted.source}, imported_at = ${now} where id = ${adopted.id}`);
    }
  }
  await untilWritten(async () => {
    const onFront = await renameOnFront(work, tracker.project, names);
    const done = await batchUnless(db, STALE, [...statements, ...onFront]);
    return done && { result: undefined };
  }, BUSY);
}

/** An issue that is here already. */
interface Here {
  id: string;
  number: number;
  source: string | null;
  parent: string | null;
  version: number;
  /** Somebody has changed it here since it was brought (a pull request that moved it is nobody). */
  touched: number;
}

/** The project's issues of these numbers, or all of them. */
const issuesHere = ({ work, tracker }: Job, numbers?: number[]): Promise<Here[]> =>
  all(
    work.db,
    sql`with brought as (select issue_id, max(at) as at from issue_events where kind = 'imported' group by issue_id)
      select i.id, i.number, i.source, i.parent, i.version, b.at is not null and (i.deleted_at is not null
        or exists (select 1 from issue_events e where e.issue_id = i.id and e.at > b.at
          and e.kind not in ('pull', 'commit')
          and not (e.kind = 'state' and json_extract(e.detail, '$.by') is not null)
          and not (e.kind = 'unref' and e.actor_user is null and e.actor_device is null))
        or exists (select 1 from issue_comments c where c.issue_id = i.id and c.created_at > b.at and c.source is null)
      ) as touched
      from issues i left join brought b on b.issue_id = i.id
      where i.project = ${tracker.project} and ${numbers ? sql`i.number in ${among(numbers)}` : sql`true`}`,
  );

/** Each issue with all that is its own as one batch. */
async function bringIssues(job: Job, issues: Issue[]): Promise<void> {
  const { work, tracker, source, force, report } = job;
  const { db } = work;
  const milestones = new Map((await listMilestones(db, tracker.project)).map(({ source, id }) => [source, id]));
  const here = new Map<number, Here>();
  const look = async (numbers: number[]) => {
    for (const has of await issuesHere(job, numbers)) here.set(has.number, has);
  };
  await look(issues.map(({ number }) => number));
  for (const issue of issues) {
    const { number, comments } = issue;
    const milestone = (issue.milestone && milestones.get(source(issue.milestone))) || null;
    await untilWritten(async () => {
      const old = here.get(number);
      if (old && old.source !== source(issue.id)) report.taken.push(`${tracker.key}-${number}`);
      else if (old?.touched && !force) report.kept.push(`${tracker.key}-${number}`);
      else if (await written(db, issueStatements(job, issue, old, milestone))) {
        report.issues++;
        report.comments += comments.length;
      } else {
        // Somebody has changed it just now.
        await look([number]);
        return undefined;
      }
      return { result: undefined };
    }, BUSY);
  }
}

function issueStatements(
  { work, tracker, from, source }: Job,
  issue: Issue,
  old: Here | undefined,
  milestone: string | null,
) {
  const { origin } = work.config;
  const { number, comments } = issue;
  const stamp: Stamp = { issueId: old?.id ?? randomId(), by: authorOf(work), at: new Date().toISOString() };
  const { issueId: id } = stamp;
  const fields: Fields = {
    ...withCount(issue.body),
    title: issue.title,
    state: issue.state,
    priority: issue.priority,
    decision_at: issue.decision_at ?? null,
    milestone,
    branch: issue.branch ?? null,
    author_name: issue.author,
    created_at: issue.created_at,
    updated_at: issue.updated_at,
    started_at: issue.started_at ?? null,
    closed_at: issue.closed_at ?? null,
    deleted_at: null,
    source: source(issue.id),
  };
  const named = namedIn([issue.body, ...comments.map(({ body }) => body)], origin);
  return [
    old ? setIssue(old, fields) : newIssue(id, tracker.project, sql`${number}`, fields),
    ...indexIssue(id),

    sql`delete from issue_labels where issue_id = ${id}`,
    ...issue.labels.map((label) => addLabel(id, label)),

    // What GitHub or somebody here has told of a pull request since is newer than what comes.
    sql`delete from issue_refs where issue_id = ${id} and imported = 1`,
    ...issue.refs.map((ref) => {
      const { url, kind, page_id } = refKind(ref.url, origin);
      const [state, relation] =
        kind === "pull" ? [ref.state ?? null, ref.closes ? "closes" : "contributes"] : [null, null];
      return sql`insert or ignore into issue_refs (issue_id, url, kind, title, state, relation, imported, page_id,
          created_at, updated_at)
        values (${id}, ${url}, ${kind}, ${ref.title ?? null}, ${state}, ${relation}, 1, ${page_id}, ${issue.created_at},
          ${issue.created_at})`;
    }),

    unindexComments(id),
    sql`delete from issue_comments where issue_id = ${id} and source like ${source("%")}
      and source not in ${among(comments.map((comment) => source(comment.id)))}`,
    ...comments.map((comment) => {
      const { author, body, reply_to, created_at, edited_at = null } = comment;
      return sql`insert into issue_comments (id, issue_id, reply_to, author_name, body, created_at, edited_at, source)
        values (${randomId()}, ${id}, (select id from issue_comments where source = ${reply_to ? source(reply_to) : null}),
          ${author}, ${body}, ${created_at}, ${edited_at}, ${source(comment.id)})
        on conflict (source) where source is not null do update set body = excluded.body,
          edited_at = excluded.edited_at, author_name = excluded.author_name`;
    }),
    sql`update issue_comments set reply_to = null
      where issue_id = ${id} and reply_to not in (select id from issue_comments where issue_id = ${id})`,
    indexComments(id),

    sql`delete from issue_refs where issue_id = ${id} and kind = 'page' and named = 1
      and page_id not in ${among(named.pages)}
      and not exists (select 1 from issue_comments c where c.issue_id = ${id} and instr(c.body, '/a/' || page_id))`,
    ...mention(origin, stamp, named),

    sql`delete from issue_events where issue_id = ${id} and kind = 'imported'`,
    event(stamp, "imported", { from }),
  ];
}

/** Which issue is a part of which, and the links: those between issues that nobody has changed here become what they are there. */
async function bringRelations(job: Job, relations: Relations): Promise<void> {
  const { work, tracker, source, force, report } = job;
  const { db } = work;
  await untilWritten(async () => {
    const here = await issuesHere(job);
    const bySource = new Map(here.map((has) => [has.source, has]));
    const free = new Map(
      here.filter((has) => has.source?.startsWith(source("")) && (force || !has.touched)).map((has) => [has.id, has]),
    );
    const statements: Sql[] = [];

    const parents = new Map(
      relations.parents.map(({ child, parent }) => [source(child), bySource.get(source(parent))?.id]),
    );
    for (const issue of free.values()) {
      const parent = parents.get(issue.source!) ?? null;
      if (parent !== issue.parent) statements.push(setIssue(issue, { parent }));
    }

    const name = ({ from_id, to_id, kind }: LinkRow) => `${from_id} ${to_id} ${kind}`;
    const links = await all<LinkRow>(
      db,
      sql`select l.* from issue_links l join issues i on i.id = l.from_id where i.project = ${tracker.project}`,
    );
    const has = new Set(links.map(name));
    const wanted = new Map<string, LinkRow>();
    for (const { from, to, kind } of relations.links) {
      const [a, b] = [bySource.get(source(from)), bySource.get(source(to))];
      if (!a || !b || !free.has(a.id) || !free.has(b.id)) continue;
      const row = linkRow(a.id, kind === "duplicate" ? "duplicate_of" : kind, b.id);
      wanted.set(name(row), row);
    }
    report.links = wanted.size;
    for (const link of links) {
      const { from_id, to_id, kind } = link;
      if (free.has(from_id) && free.has(to_id) && !wanted.has(name(link)))
        statements.push(
          sql`delete from issue_links where from_id = ${from_id} and to_id = ${to_id} and kind = ${kind}`,
        );
    }
    for (const [key, link] of wanted) if (!has.has(key)) statements.push(insertLink(link));

    while (statements.length) if (!(await written(db, statements.splice(0, BATCH)))) return undefined;
    return { result: undefined };
  }, BUSY);
}
