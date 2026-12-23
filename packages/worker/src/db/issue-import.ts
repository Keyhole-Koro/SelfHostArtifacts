/**
 * Issues brought from another tracker (`artifact issue import linear`), with their numbers, times, authors,
 * comments and links. It comes in batches and can be sent again: what is there already is brought up to date,
 * but for issues that somebody has changed here since, which are left alone and named.
 */
import { taskBoxes, type IssueImport } from "@artifact/shared";
import { randomId } from "../lib/encoding.ts";
import { IssueProblem, createTracker, event, indexStatements, refKind, syncPages, trackerOf, type IssueActor } from "./issues.ts";

export interface ImportReport {
  issues: number;
  comments: number;
  milestones: number;
  links: number;
  /** Issues changed here since they were brought, left as they are. */
  kept: string[];
}

const IDS = "(select value from json_each(?))";
/** How many statements go into one batch: D1 gives a whole batch 30 seconds. */
const BATCH = 200;

export async function importIssues(db: D1Database, origin: string, input: IssueImport, actor: IssueActor, force = false): Promise<ImportReport> {
  let tracker = await trackerOf(db, input.project);
  tracker ??= await createTracker(db, input.project, input.key);
  if (tracker.key !== input.key) throw new IssueProblem(409, "tracker_exists", `The issues of ${tracker.project} have the key ${tracker.key}, not ${input.key}.`);
  const project = tracker.project;
  const source = (id: string) => `${input.from}:${id}`;
  const report: ImportReport = { issues: 0, comments: 0, milestones: 0, links: 0, kept: [] };
  const statements: D1PreparedStatement[] = [];
  const run = async (all = false) => {
    while (statements.length >= BATCH || (all && statements.length)) await db.batch(statements.splice(0, BATCH));
  };

  for (const m of input.milestones ?? []) {
    statements.push(
      db
        .prepare(
          `insert into issue_milestones (id, project, name, body, due, closed_at, created_at, source) values (?, ?, ?, ?, ?, ?, ?, ?)
           on conflict (project, name) do update set body = excluded.body, due = excluded.due, closed_at = excluded.closed_at, source = excluded.source`,
        )
        .bind(randomId(), project, m.name, m.body ?? "", m.due ?? null, m.closed_at ?? null, m.created_at, source(m.id)),
    );
    report.milestones++;
  }
  await run(true);

  const issues = input.issues ?? [];
  if (issues.length) {
    const { results: there } = await db
      .prepare(
        `select i.id, i.number, i.source, i.deleted_at,
                (select max(e.at) from issue_events e where e.issue_id = i.id and e.kind = 'imported') as imported,
                (select max(e.at) from issue_events e where e.issue_id = i.id and e.kind not in ('imported', 'pull', 'commit')) as changed,
                (select max(c.created_at) from issue_comments c where c.issue_id = i.id and c.source is null) as said
         from issues i where i.project = ? and i.number in ${IDS}`,
      )
      .bind(project, JSON.stringify(issues.map((i) => i.number)))
      .all<{ id: string; number: number; source: string | null; deleted_at: string | null; imported: string | null; changed: string | null; said: string | null }>();
    const byNumber = new Map(there.map((t) => [t.number, t]));
    const pages: string[] = [];
    for (const i of issues) {
      const old = byNumber.get(i.number);
      if (old && old.source !== source(i.id)) throw new IssueProblem(409, "number_taken", `${input.key}-${i.number} is another issue here already, so this one cannot have its number.`);
      const touched = old && old.imported && ((old.changed && old.changed > old.imported) || (old.said && old.said > old.imported) || old.deleted_at);
      if (touched && !force) {
        report.kept.push(`${input.key}-${i.number}`);
        continue;
      }
      const id = old?.id ?? randomId();
      const boxes = taskBoxes(i.body);
      const now = new Date().toISOString();
      statements.push(
        db
          .prepare(
            `insert into issues (id, project, number, title, body, state, priority, decision_at, milestone, branch, boxes, boxes_done, author_name, created_at, updated_at, started_at, closed_at, source)
             values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, (select id from issue_milestones where source = ?9 and project = ?2), ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18)
             on conflict (id) do update set title = excluded.title, body = excluded.body, state = excluded.state, priority = excluded.priority, decision_at = excluded.decision_at,
               milestone = excluded.milestone, branch = excluded.branch, boxes = excluded.boxes, boxes_done = excluded.boxes_done, author_name = excluded.author_name,
               created_at = excluded.created_at, updated_at = excluded.updated_at, started_at = excluded.started_at, closed_at = excluded.closed_at, deleted_at = null`,
          )
          .bind(
            id, project, i.number, i.title.slice(0, 1000), i.body, i.state, i.priority, i.decision_at ?? null, i.milestone ? source(i.milestone) : "", i.branch ?? null,
            boxes.length, boxes.filter((b) => b.done).length, i.author, i.created_at, i.updated_at, i.started_at ?? null, i.closed_at ?? null, source(i.id),
          ),
        db.prepare("delete from issue_labels where issue_id = ?").bind(id),
        ...i.labels.map((l) => db.prepare("insert or ignore into issue_labels (issue_id, label) values (?, ?)").bind(id, l)),
        db.prepare("delete from issue_refs where issue_id = ? and kind <> 'page'").bind(id),
        ...i.refs.map((r) => {
          const { kind, page, url } = refKind(r.url, origin);
          return db
            .prepare(
              `insert into issue_refs (issue_id, url, kind, title, state, closes, named, page_id, created_at, updated_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
               on conflict (issue_id, url) do update set title = excluded.title, state = excluded.state, closes = excluded.closes`,
            )
            .bind(id, url, kind, r.title ?? null, kind === "pull" ? (r.state ?? null) : null, r.closes ? 1 : 0, kind === "pull" ? 1 : 0, page, i.created_at, i.created_at);
        }),
        ...i.comments.map((c) =>
          db
            .prepare(
              `insert into issue_comments (id, issue_id, reply_to, author_name, body, created_at, edited_at, source)
               values (?1, ?2, (select id from issue_comments where source = ?3), ?4, ?5, ?6, ?7, ?8)
               on conflict (source) where source is not null do update set body = excluded.body, edited_at = excluded.edited_at, author_name = excluded.author_name`,
            )
            .bind(randomId(), id, c.reply_to ? source(c.reply_to) : "", c.author, c.body, c.created_at, c.edited_at ?? null, source(c.id)),
        ),
        ...indexStatements(db, id),
        event(db, id, actor, "imported", { from: input.from }, now),
      );
      report.issues++;
      report.comments += i.comments.length;
      if (i.body.includes("/a/") || i.comments.some((c) => c.body.includes("/a/"))) pages.push(id);
      await run();
    }
    await run(true);
    for (const id of pages) await syncPages(db, origin, id);
    await db.prepare("update issue_trackers set next = max(next, (select coalesce(max(number), 0) + 1 from issues where project = ?1)) where project = ?1").bind(project).run();
  }

  const at = "(select id from issues where project = ? and number = ?)";
  for (const p of input.parents ?? []) statements.push(db.prepare(`update issues set parent = ${at} where project = ? and number = ? and source is not null`).bind(project, p.parent, project, p.child));
  for (const l of input.links ?? []) {
    const [from, to] = [l.from, l.to];
    statements.push(
      l.kind === "related"
        ? db
            .prepare(`insert or ignore into issue_links (from_id, to_id, kind) select min(a.id, b.id), max(a.id, b.id), 'related' from issues a, issues b where a.project = ?1 and a.number = ?2 and b.project = ?1 and b.number = ?3`)
            .bind(project, from, to)
        : db.prepare(`insert or ignore into issue_links (from_id, to_id, kind) select a.id, b.id, ?4 from issues a, issues b where a.project = ?1 and a.number = ?2 and b.project = ?1 and b.number = ?3`).bind(project, from, to, l.kind),
    );
    report.links++;
  }
  await run(true);
  return report;
}
