/**
 * Pull requests and commits move issues: GitHub tells of them through its webhook (routes/hooks.ts), and an
 * agent can tell what `gh` says (POST /api/v1/issues/pulls). Which issues one is for is read from its branch,
 * title and description, as Linear reads them (pullIssues in shared/issues.ts).
 *
 * Where an issue stands is worked out from all of its pull requests and commits together (`standing`). News
 * moves the issue only when it changes what comes out, so that what somebody sets by hand stays until then.
 */
import {
  commitIssues,
  type IssueState,
  isClosed,
  issueRef,
  type Pull,
  type PullRelation,
  pullIssues,
} from "@artifact/shared";
import { event, type Fields, setIssue, stateFields, untilWritten, waitAgain, written } from "./issue-changes.ts";
import { COLUMNS, FROM, type IssueActor, type IssueRefRow, type IssueRow, keyOf, listTrackers } from "./issues.ts";

type Ref = Pick<IssueRefRow, "kind" | "state" | "relation" | "into_default" | "unlinked">;

/**
 * Where an issue's pull requests and commits say it stands. "dropped": all of them were closed unmerged. Undefined:
 * they say nothing, as when only a part of the work is merged. One that merely relates to the issue does not count.
 */
export function standing(refs: Ref[]): IssueState | "dropped" | undefined {
  const work = refs.filter(
    (r) => (r.kind === "pull" || r.kind === "commit") && !r.unlinked && r.relation !== "relates",
  );
  const ends = work.filter((r) => r.relation === "closes");
  const running = (r: Ref) => r.kind === "pull" && (r.state === "open" || r.state === "draft");
  const landed = (r: Ref) => r.kind === "commit" || r.state === "merged";
  // Done once the last pull request that ends it is merged; one that only contributes leaves the issue open.
  if (ends.some((r) => landed(r) && r.into_default) && !ends.some(running)) return "done";
  if (work.some((r) => r.kind === "pull" && r.state === "open")) return "in_review";
  if (work.some(running)) return "in_progress";
  // Merged into another branch than the default one: on its way.
  if (ends.some(landed)) return "in_review";
  if (work.some(landed)) return undefined;
  return work.some((r) => r.state === "closed") ? "dropped" : undefined;
}

/** Where an issue goes when what its pull requests say has changed; undefined: it stays where it is. */
export function stateAfter(
  state: IssueState,
  was: ReturnType<typeof standing>,
  is: ReturnType<typeof standing>,
): IssueState | undefined {
  if (is === was || is === undefined) return undefined;
  const to = is === "dropped" ? (state === "in_review" ? "in_progress" : state) : is;
  return to === state ? undefined : to;
}

/** An issue that news is about, while the news is worked through. */
interface Case {
  issue: IssueRow;
  /** Its pull requests and commits, with what the news says of them, and where they said it stands before. */
  refs: Map<string, IssueRefRow>;
  was: ReturnType<typeof standing>;
  /** When somebody last said where it stands (or it was brought here so): older news links, and does not move it. */
  setAt: string | null;
  /** The newest of the news that say something new. */
  news?: { url: string; at?: string; actor: IssueActor };
  /** Of the news: the branch of a pull request that is open, and those of the ones that were merged. */
  running?: string;
  landed: string[];
  fields: Fields;
  statements: D1PreparedStatement[];
}

/** The issues of some keys (?1), and those that some addresses (?2) belong to. */
const ABOUT = `select i.id from json_each(?1) j join issue_trackers t on t.key = json_extract(j.value, '$.key') join issues i on i.project = t.project and i.number = json_extract(j.value, '$.number')
  union select issue_id from issue_refs where url in (select value from json_each(?2))`;

/** Those issues, with all their pull requests and commits. */
async function casesFor(db: D1Database, keys: string[], urls: string[], project: string | null): Promise<Case[]> {
  const [issues, refs, set] = (await db.batch(
    [
      `select ${COLUMNS} from ${FROM} where i.id in (${ABOUT}) and i.deleted_at is null order by i.project, i.number`,
      `select * from issue_refs where kind in ('pull', 'commit') and issue_id in (${ABOUT})`,
      `select issue_id, max(at) as at from issue_events
       where issue_id in (${ABOUT}) and (kind = 'imported' or (kind = 'created' and detail is not null) or (kind = 'state' and json_extract(detail, '$.by') is null)) group by issue_id`,
    ].map((sql) => db.prepare(sql).bind(JSON.stringify(keys.map((k) => issueRef(k))), JSON.stringify(urls))),
  )) as [D1Result<IssueRow>, D1Result<IssueRefRow>, D1Result<{ issue_id: string; at: string }>];
  return issues.results
    .filter((i) => project === null || i.project === project)
    .map((issue) => {
      const own = refs.results.filter((r) => r.issue_id === issue.id);
      return {
        issue,
        refs: new Map(own.map((r) => [r.url, r])),
        was: standing(own),
        setAt: set.results.find((s) => s.issue_id === issue.id)?.at ?? null,
        landed: [],
        fields: {},
        statements: [],
      };
    });
}

const older = (a: string | null | undefined, b: string | null | undefined): boolean =>
  !!a && !!b && Date.parse(a) < Date.parse(b);

export interface Moved {
  key: string;
  state: IssueState;
  relation: PullRelation;
}

/** Works news through: `take` puts it into the cases, which are then moved, and written as one, or all is read and worked through again. */
async function worked<T>(
  db: D1Database,
  about: { keys: string[]; urls: string[]; project: string | null },
  take: (cases: Case[], now: string) => void,
  tell: (cases: Case[]) => T,
): Promise<T> {
  return untilWritten(async () => {
    const cases = await casesFor(db, about.keys, about.urls, about.project);
    const now = new Date().toISOString();
    take(cases, now);
    for (const c of cases) move(db, c, now);
    const changed = cases.filter((c) => c.statements.length);
    return (await written(db, [
      ...changed.map((c) => setIssue(db, c.issue, c.fields)),
      ...changed.flatMap((c) => c.statements),
    ]))
      ? { result: tell(cases) }
      : undefined;
  }, "These issues are being changed all the time. Try again.");
}

/** Notes that something new was said about an issue, and when. */
function tellOf(c: Case, url: string, at: string | undefined, actor: IssueActor, now: string): void {
  c.fields["updated_at"] = now;
  if (!c.news || older(c.news.at, at)) c.news = { url, at, actor };
}

/** Moves an issue when its pull requests and commits say something else than they did, unless that is older than what somebody set. */
function move(db: D1Database, c: Case, now: string): void {
  const { issue, news } = c;
  const to =
    news && !older(news.at, c.setAt) ? stateAfter(issue.state, c.was, standing([...c.refs.values()])) : undefined;
  if (to) {
    Object.assign(c.fields, stateFields(issue, to, now));
    c.statements.push(event(db, issue.id, news!.actor, "state", { from: issue.state, to, by: news!.url }, now));
    if (isClosed(issue.state) && !isClosed(to)) c.statements.push(waitAgain(db, issue.id));
  }
  // Whoever wants to start the issue is told where the work is. Once a part is merged, its branch is done with it.
  if (!issue.branch && c.running) c.fields["branch"] = c.running;
  else if (issue.branch && c.landed.includes(issue.branch) && !isClosed(to ?? issue.state))
    c.fields["branch"] = c.running ?? null;
}

const saveRef = (db: D1Database, r: IssueRefRow): D1PreparedStatement =>
  db
    .prepare(
      `insert into issue_refs (issue_id, url, kind, title, state, relation, into_default, named, imported, unlinked, created_at, updated_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       on conflict (issue_id, url) do update set title = excluded.title, state = excluded.state, relation = excluded.relation, into_default = excluded.into_default, named = excluded.named,
         imported = excluded.imported, updated_at = excluded.updated_at`,
    )
    .bind(
      r.issue_id,
      r.url,
      r.kind,
      r.title,
      r.state,
      r.relation,
      r.into_default,
      r.named,
      r.imported,
      r.unlinked,
      r.created_at,
      r.updated_at,
    );

const newRef = (issueId: string, url: string, kind: "pull" | "commit", now: string): IssueRefRow => ({
  issue_id: issueId,
  url,
  kind,
  title: null,
  state: null,
  relation: null,
  into_default: 1,
  named: 1,
  imported: 0,
  unlinked: 0,
  page_id: null,
  created_at: now,
  updated_at: now,
});

/** Takes in what pull requests say now. For each, the issues it is for and where they stand. `project`: only its issues. */
export async function applyPulls(
  db: D1Database,
  pulls: Pull[],
  actorOf: (pull: Pull) => IssueActor,
  project: string | null = null,
): Promise<Moved[][]> {
  const keys = (await listTrackers(db)).filter((t) => project === null || t.project === project).map((t) => t.key);
  if (!keys.length) return pulls.map(() => []);
  const relations = pulls.map((p) => pullIssues(p, keys));
  return worked(
    db,
    { keys: [...new Set(relations.flatMap((r) => [...r.keys()]))], urls: pulls.map((p) => p.url), project },
    (cases, now) =>
      pulls.forEach((pull, k) =>
        cases.forEach((c) => takePull(db, c, pull, relations[k]!.get(keyOf(c.issue)), actorOf(pull), now)),
      ),
    (cases) =>
      pulls.map((pull) =>
        cases.flatMap((c) => {
          const ref = c.refs.get(pull.url);
          return ref && !ref.unlinked
            ? [
                {
                  key: keyOf(c.issue),
                  state: (c.fields["state"] as IssueState | undefined) ?? c.issue.state,
                  relation: ref.relation ?? "contributes",
                },
              ]
            : [];
        }),
      ),
  );
}

function takePull(
  db: D1Database,
  c: Case,
  pull: Pull,
  relation: PullRelation | undefined,
  actor: IssueActor,
  now: string,
): void {
  const before = c.refs.get(pull.url);
  if (!before && !relation) return;
  // News that arrives late does not undo newer news.
  if (before?.state && older(pull.at, before.updated_at)) return;
  const running = pull.state === "open" || pull.state === "draft";
  // Since when it is so: one that was not known here may have been open, or merged, for long.
  const at = running && before?.state ? pull.at : (pull.since ?? pull.at);

  if (!relation && before!.named) {
    // It named the issue once and does not any more. That somebody took it off is forgotten with it.
    c.refs.delete(pull.url);
    c.statements.push(db.prepare("delete from issue_refs where issue_id = ? and url = ?").bind(c.issue.id, pull.url));
    if (before!.unlinked) return;
    c.statements.push(event(db, c.issue.id, actor, "unref", { url: pull.url, title: pull.title }, now));
    return tellOf(c, pull.url, pull.at, actor, now);
  }

  const intoDefault = pull.into_default === undefined ? (before?.into_default ?? 1) : Number(pull.into_default);
  const ref: IssueRefRow = {
    ...(before ?? newRef(c.issue.id, pull.url, "pull", now)),
    title: pull.title,
    // A merge is not undone, whatever arrives after it in the same second.
    state: before?.state === "merged" ? "merged" : pull.state,
    // Linked by hand, or brought with the issue, it is to the issue what it was, as long as it says nothing of it.
    relation: relation ?? before?.relation ?? "contributes",
    // Once merged, it may have reached the default branch by way of another one: a commit told so (takeCommit).
    into_default: before?.state === "merged" ? Math.max(before.into_default, intoDefault) : intoDefault,
    imported: 0,
    updated_at: pull.at ?? now,
  };
  c.refs.set(pull.url, ref);
  c.statements.push(saveRef(db, ref));
  if (ref.unlinked) return;
  if (before?.state !== ref.state)
    c.statements.push(
      event(db, c.issue.id, actor, "pull", { url: pull.url, title: pull.title, state: ref.state }, now),
    );
  if (before?.state !== ref.state || before?.relation !== ref.relation || before?.into_default !== ref.into_default)
    tellOf(c, pull.url, at, actor, now);
  if (ref.relation === "relates") return;
  if (running) c.running = pull.branch.slice(0, 250);
  else if (ref.state === "merged" && before?.state !== "merged") c.landed.push(pull.branch);
}

export interface Commit {
  url: string;
  message: string;
}

/** Commits that reached a repository's default branch: those that name an issue in so many words ("Fixes HAR-3") belong to it, and may end it. */
export async function applyCommits(
  db: D1Database,
  commits: Commit[],
  actor: IssueActor,
  project: string | null = null,
): Promise<string[]> {
  const keys = (await listTrackers(db)).filter((t) => project === null || t.project === project).map((t) => t.key);
  const news = (keys.length ? commits : []).flatMap((commit) => {
    const title = commit.message.split("\n")[0]!.slice(0, 300);
    // The pull request that a commit stands for: "… (#251)" when it was squashed, or its merge.
    const number = (/\(#(\d+)\)\s*$/.exec(title) ?? /^Merge pull request #(\d+) from /.exec(title))?.[1];
    const pull = number && commit.url.replace(/\/commit\/[0-9a-f]+$/, `/pull/${number}`);
    const relations = commitIssues(commit.message, keys);
    return pull || relations.size ? [{ url: commit.url, title, relations, pull }] : [];
  });
  if (!news.length) return [];
  const about = {
    keys: [...new Set(news.flatMap((n) => [...n.relations.keys()]))],
    urls: news.flatMap((n) => n.pull ?? []),
    project,
  };
  return worked(
    db,
    about,
    (cases, now) => news.forEach((n) => cases.forEach((c) => takeCommit(db, c, n, actor, now))),
    (cases) => cases.filter((c) => c.news).map((c) => keyOf(c.issue)),
  );
}

function takeCommit(
  db: D1Database,
  c: Case,
  n: { url: string; title: string; relations: Map<string, PullRelation>; pull: string | undefined },
  actor: IssueActor,
  now: string,
): void {
  const pull = n.pull ? c.refs.get(n.pull) : undefined;
  if (pull) {
    // The pull request stands for its commit, and GitHub tells of it. But one that was merged into another branch than
    // the default one has reached that only now.
    if (pull.unlinked || pull.state !== "merged" || pull.into_default) return;
    const ref = { ...pull, into_default: 1 };
    c.refs.set(ref.url, ref);
    c.statements.push(saveRef(db, ref));
    return tellOf(c, ref.url, undefined, actor, now);
  }
  const relation = n.relations.get(keyOf(c.issue));
  if (!relation || c.refs.has(n.url)) return;
  const ref: IssueRefRow = { ...newRef(c.issue.id, n.url, "commit", now), title: n.title, relation };
  c.refs.set(ref.url, ref);
  c.statements.push(saveRef(db, ref), event(db, c.issue.id, actor, "commit", { url: n.url, title: n.title }, now));
  tellOf(c, n.url, undefined, actor, now);
}
