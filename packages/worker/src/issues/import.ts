/**
 * Issues brought from another tracker (`artifact issue import linear`), with their numbers, times, authors,
 * comments and links. They come in portions and can be sent again: what is here already is brought up to date,
 * and what is gone there goes here too. Issues and milestones that somebody has changed here since are left
 * alone, with all that hangs on them, and named. So is one whose number another issue has here.
 *
 * The first request says how far the numbers go, so that an issue made here meanwhile takes none of them; the
 * last one tells what holds between the issues.
 */

import { type IssueImport, type IssueImportReport, pageIdsIn } from "@artifact/shared";
import { randomId } from "../core/encoding.ts";
import { IDS } from "../core/ids.ts";
import { Refusal } from "../core/refusal.ts";
import {
  boxesOf,
  event,
  indexIssue,
  insertLink,
  type LinkRow,
  linkRow,
  listMilestones,
  mention,
  picturesIn,
  refKind,
  sameName,
  setIssue,
  untilWritten,
  written,
} from "./changes.ts";
import { createTracker, type IssueActor, type TrackerRow, trackerOf } from "./store.ts";

/** How many statements go into one batch: D1 gives a whole batch 30 seconds. */
const BATCH = 200;
const BUSY = "These issues are being changed all the time. Try again.";

interface Import {
  db: D1Database;
  origin: string;
  tracker: TrackerRow;
  /** "linear:<id>" */
  source: (id: string) => string;
  from: string;
  actor: IssueActor;
  /** Overwrite what was changed here too. */
  force: boolean;
  report: IssueImportReport;
}

export async function importIssues(
  db: D1Database,
  origin: string,
  input: IssueImport,
  actor: IssueActor,
  force = false,
): Promise<IssueImportReport> {
  const tracker = (await trackerOf(db, input.project)) ?? (await createTracker(db, input.project, input.key));
  if (tracker.key !== input.key)
    throw new Refusal(
      409,
      "tracker_exists",
      `The issues of ${tracker.project} have the key ${tracker.key}, not ${input.key}.`,
    );
  const report: IssueImportReport = { issues: 0, comments: 0, milestones: 0, links: 0, kept: [], taken: [] };
  const job: Import = {
    db,
    origin,
    tracker,
    source: (id) => `${input.from}:${id}`,
    from: input.from,
    actor,
    force,
    report,
  };
  const highest = Math.max(input.highest ?? 0, ...(input.issues ?? []).map((i) => i.number));
  if (highest)
    await db
      .prepare("update issue_trackers set next = max(next, ?) where project = ?")
      .bind(highest + 1, tracker.project)
      .run();
  if (input.milestones?.length) await bringMilestones(job, input.milestones);
  if (input.issues?.length) await bringIssues(job, input.issues);
  if (input.relations) await bringRelations(job, input.relations);
  return report;
}

/** By where they are from, whatever they are called now; else by name, as one made here for them. */
async function bringMilestones(job: Import, milestones: NonNullable<IssueImport["milestones"]>): Promise<void> {
  const { db, tracker, source, report } = job;
  const here = await listMilestones(db, tracker.project);
  const now = new Date().toISOString();
  const statements: D1PreparedStatement[] = [];
  for (const m of milestones) {
    const own = here.find((h) => h.source === source(m.id));
    const free = (name: string) => !here.some((h) => h !== own && sameName(h.name, name));
    const adopted = own ?? here.find((h) => h.source === null && sameName(h.name, m.name));
    let name = m.name;
    for (let n = 2; adopted === own && !free(name); n++) name = `${m.name.slice(0, 90)} (${n})`;
    report.milestones++;
    if (!adopted) {
      const row = {
        id: randomId(),
        project: tracker.project,
        name,
        body: m.body ?? "",
        due: m.due ?? null,
        closed_at: m.closed_at ?? null,
        created_at: m.created_at,
        source: source(m.id),
        imported_at: now,
        changed_at: null,
      };
      here.push(row);
      statements.push(
        db
          .prepare(
            "insert into issue_milestones (id, project, name, body, due, closed_at, created_at, source, imported_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?)",
          )
          .bind(row.id, row.project, row.name, row.body, row.due, row.closed_at, row.created_at, row.source, now),
      );
    } else if (!job.force && adopted.changed_at && (!adopted.imported_at || adopted.changed_at > adopted.imported_at)) {
      adopted.source = source(m.id);
      statements.push(db.prepare("update issue_milestones set source = ? where id = ?").bind(source(m.id), adopted.id));
    } else {
      Object.assign(adopted, { name, source: source(m.id) });
      statements.push(
        db
          .prepare(
            "update issue_milestones set name = ?, body = ?, due = ?, closed_at = ?, source = ?, imported_at = ? where id = ?",
          )
          .bind(name, m.body ?? "", m.due ?? null, m.closed_at ?? null, source(m.id), now, adopted.id),
      );
    }
  }
  while (statements.length) await db.batch(statements.splice(0, BATCH));
}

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
async function issuesHere(job: Import, numbers?: number[]): Promise<Here[]> {
  const { results } = await job.db
    .prepare(
      `with brought as (select issue_id, max(at) as at from issue_events where kind = 'imported' group by issue_id)
       select i.id, i.number, i.source, i.parent, i.version, b.at is not null and (
         i.deleted_at is not null
         or exists (select 1 from issue_events e where e.issue_id = i.id and e.at > b.at and e.kind not in ('pull', 'commit') and not (e.kind = 'state' and json_extract(e.detail, '$.by') is not null)
                    and not (e.kind = 'unref' and e.actor_user is null and e.actor_device is null))
         or exists (select 1 from issue_comments c where c.issue_id = i.id and c.created_at > b.at and c.source is null)) as touched
       from issues i left join brought b on b.issue_id = i.id where i.project = ?1 and (?2 is null or i.number in (select value from json_each(?2)))`,
    )
    .bind(job.tracker.project, numbers ? JSON.stringify(numbers) : null)
    .all<Here>();
  return results;
}

/** Each issue with all that is its own as one batch. */
async function bringIssues(job: Import, issues: NonNullable<IssueImport["issues"]>): Promise<void> {
  const { db, tracker, source, report } = job;
  const milestones = new Map((await listMilestones(db, tracker.project)).map((m) => [m.source, m.id]));
  const here = new Map(
    (
      await issuesHere(
        job,
        issues.map((i) => i.number),
      )
    ).map((h) => [h.number, h]),
  );
  for (const i of issues) {
    const key = `${tracker.key}-${i.number}`;
    await untilWritten(async () => {
      const old = here.get(i.number);
      if (old && old.source !== source(i.id)) report.taken.push(key);
      else if (old?.touched && !job.force) report.kept.push(key);
      else if (
        await written(db, issueStatements(job, i, old, (i.milestone && milestones.get(source(i.milestone))) || null))
      ) {
        report.issues++;
        report.comments += i.comments.length;
      } else {
        // Somebody has changed it just now.
        for (const h of await issuesHere(job, [i.number])) here.set(h.number, h);
        return undefined;
      }
      return { result: undefined };
    }, BUSY);
  }
}

function issueStatements(
  job: Import,
  i: NonNullable<IssueImport["issues"]>[number],
  old: Here | undefined,
  milestone: string | null,
): D1PreparedStatement[] {
  const { db, origin, source } = job;
  const id = old?.id ?? randomId();
  const now = new Date().toISOString();
  const [boxes, done] = boxesOf(i.body);
  const fields = {
    title: i.title,
    body: i.body,
    state: i.state,
    priority: i.priority,
    decision_at: i.decision_at ?? null,
    milestone,
    branch: i.branch ?? null,
    boxes,
    boxes_done: done,
    author_name: i.author,
    created_at: i.created_at,
    updated_at: i.updated_at,
    started_at: i.started_at ?? null,
    closed_at: i.closed_at ?? null,
    deleted_at: null,
  };
  const names = Object.keys(fields);
  const texts = [i.body, ...i.comments.map((c) => c.body)];
  const pages = [...new Set(texts.flatMap((t) => pageIdsIn(t, origin)))];
  return [
    old
      ? setIssue(db, old, fields)
      : db
          .prepare(
            `insert into issues (id, project, number, source, ${names.join(", ")}) values (?, ?, ?, ?, ${names.map(() => "?").join(", ")})`,
          )
          .bind(id, job.tracker.project, i.number, source(i.id), ...Object.values(fields)),
    ...indexIssue(db, id),

    db.prepare("delete from issue_labels where issue_id = ?").bind(id),
    ...i.labels.map((l) =>
      db.prepare("insert or ignore into issue_labels (issue_id, label) values (?, ?)").bind(id, l),
    ),

    // What GitHub or somebody here has told of a pull request since is newer than what comes.
    db.prepare("delete from issue_refs where issue_id = ? and imported = 1").bind(id),
    ...i.refs.map((r) => {
      const { kind, page, url } = refKind(r.url, origin);
      return db
        .prepare(
          "insert or ignore into issue_refs (issue_id, url, kind, title, state, relation, imported, page_id, created_at, updated_at) values (?, ?, ?, ?, ?, ?, 1, ?, ?, ?)",
        )
        .bind(
          id,
          url,
          kind,
          r.title ?? null,
          kind === "pull" ? (r.state ?? null) : null,
          kind === "pull" ? (r.closes ? "closes" : "contributes") : null,
          page,
          i.created_at,
          i.created_at,
        );
    }),

    db
      .prepare("delete from issue_text where rowid in (select 2 * n + 1 from issue_comments where issue_id = ?)")
      .bind(id),
    db
      .prepare(`delete from issue_comments where issue_id = ? and source like ? and source not in ${IDS}`)
      .bind(id, source("%"), JSON.stringify(i.comments.map((c) => source(c.id)))),
    ...i.comments.map((c) =>
      db
        .prepare(
          `insert into issue_comments (id, issue_id, reply_to, author_name, body, created_at, edited_at, source)
           values (?1, ?2, (select id from issue_comments where source = ?3), ?4, ?5, ?6, ?7, ?8)
           on conflict (source) where source is not null do update set body = excluded.body, edited_at = excluded.edited_at, author_name = excluded.author_name`,
        )
        .bind(
          randomId(),
          id,
          c.reply_to ? source(c.reply_to) : "",
          c.author,
          c.body,
          c.created_at,
          c.edited_at ?? null,
          source(c.id),
        ),
    ),
    db
      .prepare(
        "update issue_comments set reply_to = null where issue_id = ?1 and reply_to not in (select id from issue_comments where issue_id = ?1)",
      )
      .bind(id),
    db
      .prepare(
        "insert into issue_text (rowid, issue_id, text) select 2 * n + 1, issue_id, body from issue_comments where issue_id = ?",
      )
      .bind(id),

    db
      .prepare(
        `delete from issue_refs where issue_id = ?1 and kind = 'page' and named = 1 and page_id not in (select value from json_each(?2))
         and not exists (select 1 from issue_comments c where c.issue_id = ?1 and instr(c.body, '/a/' || page_id))`,
      )
      .bind(id, JSON.stringify(pages)),
    ...mention(db, origin, id, pages, [...new Set(texts.flatMap(picturesIn))], now),

    db.prepare("delete from issue_events where issue_id = ? and kind = 'imported'").bind(id),
    event(db, id, job.actor, "imported", { from: job.from }, now),
  ];
}

/** Which issue is a part of which, and the links: those between issues that nobody has changed here become what they are there. */
async function bringRelations(job: Import, relations: NonNullable<IssueImport["relations"]>): Promise<void> {
  const { db, tracker, source, report } = job;
  await untilWritten(async () => {
    const here = await issuesHere(job);
    const bySource = new Map(here.map((h) => [h.source, h]));
    const free = new Map(
      here.filter((h) => h.source?.startsWith(source("")) && (job.force || !h.touched)).map((h) => [h.id, h]),
    );
    const statements: D1PreparedStatement[] = [];

    const parents = new Map(relations.parents.map((p) => [source(p.child), bySource.get(source(p.parent))?.id]));
    for (const h of free.values()) {
      const parent = parents.get(h.source!) ?? null;
      if (parent !== h.parent) statements.push(setIssue(db, h, { parent }));
    }

    const name = (l: LinkRow) => `${l.from_id} ${l.to_id} ${l.kind}`;
    const { results } = await db
      .prepare("select l.* from issue_links l join issues i on i.id = l.from_id where i.project = ?")
      .bind(tracker.project)
      .all<LinkRow>();
    const has = new Map(results.map((l) => [name(l), l]));
    const wanted = new Map<string, LinkRow>();
    for (const l of relations.links) {
      const [from, to] = [bySource.get(source(l.from)), bySource.get(source(l.to))];
      if (!from || !to || !free.has(from.id) || !free.has(to.id)) continue;
      const row = linkRow(from.id, l.kind === "duplicate" ? "duplicate_of" : l.kind, to.id);
      wanted.set(name(row), row);
    }
    report.links = wanted.size;
    for (const [n, l] of has) {
      if (free.has(l.from_id) && free.has(l.to_id) && !wanted.has(n))
        statements.push(
          db
            .prepare("delete from issue_links where from_id = ? and to_id = ? and kind = ?")
            .bind(l.from_id, l.to_id, l.kind),
        );
    }
    for (const [n, l] of wanted) if (!has.has(n)) statements.push(insertLink(db, l));

    while (statements.length) if (!(await written(db, statements.splice(0, BATCH)))) return undefined;
    return { result: undefined };
  }, BUSY);
}
