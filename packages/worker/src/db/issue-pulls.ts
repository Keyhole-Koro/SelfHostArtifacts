/**
 * Pull requests and commits move issues: GitHub tells of them through its webhook (routes/hooks.ts), and an
 * agent can tell what `gh` says (POST /api/v1/issues/pulls). Which issues one is for is read from its branch,
 * title and description, as Linear reads them (pullIssues in shared/issues.ts).
 */
import { commitIssues, issueRef, pullIssues, type IssueState, type Pull, type PullRelation } from "@artifact/shared";
import { event, findIssues, keyOf, listTrackers, type IssueActor, type IssueRefRow, type IssueRow } from "./issues.ts";

type PullState = Pull["state"];

/**
 * Where an issue goes when one of its pull requests changes; undefined: it stays where it is.
 * `others`: its other pull requests.
 */
export function stateAfter(state: IssueState, pull: { state: PullState; relation: PullRelation; into_default?: boolean }, others: { state: PullState | null; closes: boolean }[]): IssueState | undefined {
  if (pull.relation === "relates") return undefined;
  const open = others.some((o) => o.state === "open");
  const to = ((): IssueState | undefined => {
    switch (pull.state) {
      case "open":
        return "in_review";
      case "draft":
        return open ? undefined : "in_progress";
      case "merged":
        // Done once the last pull request that ends it is merged; one that only contributes leaves the issue open.
        if (pull.relation !== "closes" || pull.into_default === false) return undefined;
        return others.some((o) => o.closes && (o.state === "open" || o.state === "draft")) ? undefined : "done";
      case "closed":
        return state === "in_review" && !open ? "in_progress" : undefined;
    }
  })();
  return to === state ? undefined : to;
}

const refsOf = async (db: D1Database, where: string, value: string) => (await db.prepare(`select * from issue_refs where ${where}`).bind(value).all<IssueRefRow>()).results;

function stateStatement(db: D1Database, issue: IssueRow, to: IssueState, now: string): D1PreparedStatement {
  return db
    .prepare(
      `update issues set state = ?1, updated_at = ?2,
         started_at = case when ?1 in ('in_progress', 'in_review') then coalesce(started_at, ?2) else started_at end,
         closed_at = case when ?1 = 'done' then coalesce(closed_at, ?2) else null end,
         decision_at = case when ?1 = 'done' then null else decision_at end
       where id = ?3`,
    )
    .bind(to, now, issue.id);
}

/** Takes in what a pull request says now. Returns the issues it is for, and where each stands. */
export async function applyPull(db: D1Database, pull: Pull, actor: IssueActor): Promise<{ key: string; state: IssueState; relation: PullRelation }[]> {
  const trackers = await listTrackers(db);
  if (!trackers.length) return [];
  const relations = pullIssues(pull, trackers.map((t) => t.key));
  const was = new Map((await refsOf(db, "url = ?", pull.url)).map((r) => [r.issue_id, r]));
  if (!relations.size && !was.size) return [];
  const named = await findIssues(db, [...relations.keys()].map((k) => issueRef(k)!));
  const byHand = was.size ? await issuesById(db, [...was.keys()].filter((id) => !named.some((n) => n.id === id))) : [];
  const now = new Date().toISOString();
  const statements: D1PreparedStatement[] = [];
  const out: { key: string; state: IssueState; relation: PullRelation }[] = [];
  for (const issue of [...named, ...byHand]) {
    const before = was.get(issue.id);
    // News that arrives late does not undo newer news.
    if (before?.state && pull.at && Date.parse(before.updated_at) > Date.parse(pull.at)) continue;
    const relation = relations.get(keyOf(issue)) ?? "contributes";
    if (!relations.has(keyOf(issue)) && before?.named) {
      // It named the issue once and does not any more.
      statements.push(db.prepare("delete from issue_refs where issue_id = ? and url = ?").bind(issue.id, pull.url), event(db, issue.id, actor, "unref", { url: pull.url, title: pull.title }, now));
      continue;
    }
    const closes = relation === "closes";
    statements.push(
      db
        .prepare(
          `insert into issue_refs (issue_id, url, kind, title, state, closes, named, created_at, updated_at) values (?, ?, 'pull', ?, ?, ?, ?, ?, ?)
           on conflict (issue_id, url) do update set title = excluded.title, state = excluded.state, closes = excluded.closes, named = excluded.named, updated_at = excluded.updated_at`,
        )
        .bind(issue.id, pull.url, pull.title, pull.state, closes ? 1 : 0, relations.has(keyOf(issue)) ? 1 : 0, now, pull.at ?? now),
    );
    let state = issue.state;
    // Only a change moves the issue: what somebody set by hand meanwhile stays when the pull request is merely edited.
    if (!before || before.state !== pull.state || (before.closes === 1) !== closes) {
      if (!before || before.state !== pull.state) statements.push(event(db, issue.id, actor, "pull", { url: pull.url, title: pull.title, state: pull.state }, now));
      const others = (await refsOf(db, "kind = 'pull' and issue_id = ?", issue.id)).filter((r) => r.url !== pull.url).map((r) => ({ state: r.state, closes: r.closes === 1 }));
      const to = stateAfter(issue.state, { state: pull.state, relation, into_default: pull.into_default }, others);
      if (to) {
        statements.push(stateStatement(db, issue, to, now), event(db, issue.id, actor, "state", { from: issue.state, to, by: pull.url }, now));
        state = to;
      } else statements.push(db.prepare("update issues set updated_at = ? where id = ?").bind(now, issue.id));
    }
    out.push({ key: keyOf(issue), state, relation });
  }
  if (statements.length) await db.batch(statements);
  return out;
}

export interface Commit {
  url: string;
  message: string;
}

/** Commits that reached a repository's default branch: those that name an issue in so many words ("Fixes MED-3") belong to it, and may end it. */
export async function applyCommits(db: D1Database, commits: Commit[], actor: IssueActor): Promise<string[]> {
  const trackers = await listTrackers(db);
  const keys = trackers.map((t) => t.key);
  const out: string[] = [];
  for (const commit of keys.length ? commits : []) {
    const relations = commitIssues(commit.message, keys);
    if (!relations.size) continue;
    const title = commit.message.split("\n")[0]!.slice(0, 300);
    // A squashed pull request ("… (#251)") that is linked already stands for its commit.
    const number = /\(#(\d+)\)\s*$/.exec(title)?.[1];
    const pull = number && commit.url.replace(/\/commit\/[0-9a-f]+$/, `/pull/${number}`);
    for (const issue of await findIssues(db, [...relations.keys()].map((k) => issueRef(k)!))) {
      const refs = await refsOf(db, "issue_id = ?", issue.id);
      if (refs.some((r) => r.url === commit.url || r.url === pull)) continue;
      const now = new Date().toISOString();
      const to = stateAfter(issue.state, { state: "merged", relation: relations.get(keyOf(issue))! }, refs.filter((r) => r.kind === "pull").map((r) => ({ state: r.state, closes: r.closes === 1 })));
      await db.batch([
        db
          .prepare("insert or ignore into issue_refs (issue_id, url, kind, title, named, created_at, updated_at) values (?, ?, 'commit', ?, 1, ?, ?)")
          .bind(issue.id, commit.url, title, now, now),
        event(db, issue.id, actor, "commit", { url: commit.url, title }, now),
        ...(to ? [stateStatement(db, issue, to, now), event(db, issue.id, actor, "state", { from: issue.state, to, by: commit.url }, now)] : [db.prepare("update issues set updated_at = ? where id = ?").bind(now, issue.id)]),
      ]);
      out.push(keyOf(issue));
    }
  }
  return out;
}

async function issuesById(db: D1Database, ids: string[]): Promise<IssueRow[]> {
  if (!ids.length) return [];
  const { results } = await db
    .prepare("select i.*, t.key as tracker_key from issues i join issue_trackers t on t.project = i.project where i.id in (select value from json_each(?)) and i.deleted_at is null")
    .bind(JSON.stringify(ids))
    .all<IssueRow>();
  return results;
}
