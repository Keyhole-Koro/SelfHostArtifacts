/**
 * Pull requests and commits move issues: GitHub tells of them through its webhook (webhook.ts), and an agent can tell what
 * `gh` says (POST /api/v1/issues/pulls). Which issues one is for is read from its branch, title and description, as Linear
 * reads them (pullIssues in packages/shared).
 *
 * Where an issue stands is worked out from all of its pull requests and commits together (`standing`). News moves the issue
 * only when it changes what comes out, so that what somebody sets by hand stays until then.
 */
import {
  commitIssues,
  type IssueState,
  isClosed,
  issueRef,
  type Pull,
  type PullRelation,
  pullIssues,
} from "@codesk/shared";
import { allOf, among, sql } from "../core/sql.ts";
import type { Work } from "../core/work.ts";
import { type Author, onGitHub } from "./history.ts";
import { waitAgain } from "./questions.ts";
import { ISSUE, ISSUES_BY_KEY, type IssueRow, issuesNamed, keyOf, type RefRow } from "./rows.ts";
import { moveTo, tryAnew } from "./states.ts";
import { keysFor } from "./trackers.ts";
import { type Change, setIssue, tell, untilWritten, written } from "./writing.ts";

type Ref = Pick<RefRow, "kind" | "state" | "relation" | "into_default" | "unlinked">;
/** "dropped": all of an issue's pull requests were closed unmerged. Undefined: they say nothing of where it stands. */
type Standing = IssueState | "dropped" | undefined;

const isRunning = ({ state }: Pick<Ref, "state">): boolean => state === "open" || state === "draft";

/** A pull request of the issue that has not reached the default branch: it is open, or was merged into another one. */
export const isOnItsWay = (ref: Ref): boolean =>
  ref.kind === "pull" &&
  !ref.unlinked &&
  ref.relation !== "relates" &&
  (isRunning(ref) || (ref.state === "merged" && !ref.into_default));

/**
 * Where an issue's pull requests and commits say that it stands. They say nothing when only a part of the work is merged.
 * One that merely relates to the issue does not count.
 */
export function standing(refs: Ref[]): Standing {
  const work = refs.filter(
    (ref) => (ref.kind === "pull" || ref.kind === "commit") && !ref.unlinked && ref.relation !== "relates",
  );
  const ends = work.filter((ref) => ref.relation === "closes");
  const running = (ref: Ref) => ref.kind === "pull" && isRunning(ref);
  const landed = (ref: Ref) => ref.kind === "commit" || ref.state === "merged";
  // Done once the last pull request that ends it is merged; one that only contributes leaves the issue open.
  if (ends.some((ref) => landed(ref) && ref.into_default) && !ends.some(running)) return "done";
  if (work.some((ref) => ref.kind === "pull" && ref.state === "open")) return "in_review";
  if (work.some(running)) return "in_progress";
  // Merged into another branch than the default one: on its way.
  if (ends.some(landed)) return "in_review";
  if (work.some(landed)) return undefined;
  return work.some((ref) => ref.state === "closed") ? "dropped" : undefined;
}

/** Where an issue goes when what its pull requests say has changed; undefined: it stays where it is. */
export function stateAfter(state: IssueState, was: Standing, is: Standing): IssueState | undefined {
  if (is === was || is === undefined) return undefined;
  const to = is === "dropped" ? (state === "in_review" ? "in_progress" : state) : is;
  return to === state ? undefined : to;
}

/** An issue that news is about, while the news is worked through. */
interface Case extends Omit<Change, "by"> {
  /** Its pull requests and commits by address, with what the news says of them. */
  refs: Map<string, RefRow>;
  /** Where they said that it stands before the news. */
  was: Standing;
  /** When somebody last said where it stands (or it was brought here so): older news links, and does not move it. */
  setAt: string | undefined;
  /** It is an alarm that only the check closes that has found it (alarms/alarms.ts): a merge mends nothing yet. */
  watched: boolean;
  /** Whoever receives it has said what is not right of it, and it was not handed over again since (tries.ts). */
  wrong: boolean;
  /** The newest of the news that say something new. */
  news?: News;
  /** Of the news: the branch of a pull request that is open, and those of the ones that were merged. */
  running?: string;
  landed: string[];
}

interface News {
  url: string;
  at?: string;
  by: Author;
}

/** What news can be about: issues that it names, those that have one of its addresses already, and only of one project. */
interface About {
  keys: string[];
  urls: string[];
  project: string | null;
}

async function casesFor(db: D1Database, { keys, urls, project }: About): Promise<Case[]> {
  const about = sql`(select i.id from ${issuesNamed(keys.map((key) => issueRef(key)!))}
    union select issue_id from issue_refs where url in ${among(urls)})`;
  const [issues, refs, set, watched, wrong] = await allOf(db, [
    sql<IssueRow>`select ${ISSUE} from ${ISSUES_BY_KEY} where i.id in ${about} and i.deleted_at is null
      and ${project === null ? sql`true` : sql`i.project = ${project}`} order by i.project, i.number`,
    sql<RefRow>`select * from issue_refs where kind in ('pull', 'commit') and issue_id in ${about}`,
    sql<{ issue_id: string; at: string }>`select issue_id, max(at) as at from issue_events
      where issue_id in ${about} and (kind = 'imported'
        or (kind = 'created' and detail is not null)
        or (kind = 'state' and json_extract(detail, '$.by') is null))
      group by issue_id`,
    sql<{ issue_id: string }>`select issue_id from alarms where watched = 1 and issue_id in ${about}`,
    sql<{ issue_id: string }>`select issue_id from issue_tries where result = 'bad' and issue_id in ${about}`,
  ]);
  const at = new Date().toISOString();
  return issues.map((issue) => {
    const own = refs.filter((ref) => ref.issue_id === issue.id);
    return {
      issue,
      issueId: issue.id,
      at,
      fields: {},
      statements: [],
      refs: new Map(own.map((ref) => [ref.url, ref])),
      was: standing(own),
      setAt: set.find((one) => one.issue_id === issue.id)?.at,
      watched: watched.some((one) => one.issue_id === issue.id),
      wrong: wrong.some((one) => one.issue_id === issue.id),
      landed: [],
    };
  });
}

/** Works news into the issues that it is about: `take` puts it into each. They are then moved, and all written as one. */
const worked = (db: D1Database, about: About, take: (c: Case) => void): Promise<Case[]> =>
  untilWritten(async () => {
    const cases = await casesFor(db, about);
    for (const c of cases) {
      take(c);
      move(c);
    }
    const changed = cases.filter((c) => c.statements.length);
    const done = await written(db, [
      ...changed.map((c) => setIssue(c.issue, c.fields)),
      ...changed.flatMap((c) => c.statements),
    ]);
    return done ? { result: cases } : undefined;
  }, "These issues are being changed all the time. Try again.");

const older = (a: string | undefined, b: string | undefined): boolean => !!a && !!b && Date.parse(a) < Date.parse(b);

/** Whether news is from before somebody said where the issue stands. GitHub tells whole seconds: in the same one, it is not. */
const isPast = ({ at }: News, setAt: string | undefined): boolean => older(at, setAt && `${setAt.slice(0, 19)}Z`);

/** Something new was said about an issue. */
function hear(c: Case, news: News): void {
  c.fields.updated_at = c.at;
  if (!c.news || older(c.news.at, news.at)) c.news = news;
}

/** Moves an issue when its pull requests and commits say something else than they did, unless that is older than what somebody set. */
function move(c: Case): void {
  const { issue, news } = c;
  const refs = [...c.refs.values()];
  const is = standing(refs);
  const moves = news && !isPast(news, c.setAt) ? stateAfter(issue.state, c.was, is) : undefined;
  // Once somebody has received it, it only waits for all of them to be merged, also where they do not say that they end it.
  const isMerged = moves === "done" || !refs.some(isOnItsWay);
  const next = news && isReceived(c) && is !== "dropped" ? (isMerged ? "done" : undefined) : moves;
  const ends = next !== undefined && isClosed(next);
  const to = ends && c.watched ? undefined : ends && c.wrong && !isReceived(c) ? afterWrong(issue.state) : next;
  if (news && to) {
    moveTo({ ...c, by: news.by }, to, news.url);
    if (isClosed(issue.state) && !isClosed(to)) {
      c.statements.push(waitAgain(issue.id));
      if (c.wrong) c.statements.push(tryAnew(issue.id)); // It is being mended after all.
    }
  }
  // Whoever wants to start the issue is told where the work is. Once a part is merged, its branch is done with it.
  if (!issue.branch && c.running) c.fields.branch = c.running;
  else if (issue.branch && c.landed.includes(issue.branch) && !isClosed(to ?? issue.state))
    c.fields.branch = c.running ?? null;
}

/**
 * Where a merge leaves an issue of which something is not right. Whether that is mended by it GitHub cannot tell, so they
 * look at it again: it is in review. Where nobody has begun to mend it, it still waits for that.
 */
const afterWrong = (state: IssueState): IssueState | undefined => (state === "in_progress" ? "in_review" : undefined);

/** Somebody has received it, and still has with this news (receiving.ts). */
const isReceived = ({ issue, fields }: Case): boolean =>
  issue.state === "in_review" && issue.accepted_at !== null && fields.accepted_at !== null;

/** Something was pushed that whoever received the issue has not seen: they look at it again. */
function lookAgain(c: Case, news: News): void {
  if (!isReceived(c)) return;
  c.fields.accepted_at = null;
  c.fields.accepted_by = null;
  tell({ ...c, by: news.by }, "unaccepted", { url: news.url });
  hear(c, news);
}

/** Keeps what is known of a pull request or a commit now. */
function save(c: Case, ref: RefRow): void {
  c.refs.set(ref.url, ref);
  c.statements.push(sql`insert into issue_refs (issue_id, url, kind, title, state, relation, into_default, named, imported,
      unlinked, head, files, additions, deletions, created_at, updated_at)
    values (${ref.issue_id}, ${ref.url}, ${ref.kind}, ${ref.title}, ${ref.state}, ${ref.relation}, ${ref.into_default},
      ${ref.named}, ${ref.imported}, ${ref.unlinked}, ${ref.head}, ${ref.files}, ${ref.additions}, ${ref.deletions}, ${ref.created_at}, ${ref.updated_at})
    on conflict (issue_id, url) do update set title = excluded.title, state = excluded.state,
      relation = excluded.relation, into_default = excluded.into_default, named = excluded.named,
      imported = excluded.imported, head = excluded.head, files = excluded.files,
      additions = excluded.additions, deletions = excluded.deletions, updated_at = excluded.updated_at`);
}

const newRef = ({ issueId, at }: Case, url: string, kind: "pull" | "commit"): RefRow => ({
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
  head: null,
  files: null,
  additions: null,
  deletions: null,
  created_at: at,
  updated_at: at,
});

export interface Moved {
  key: string;
  state: IssueState;
  relation: PullRelation;
}

/** Takes in what pull requests say now. For each, the issues it is for and where they stand. `project`: only its issues. */
export async function applyPulls(work: Work, pulls: Pull[], project: string | null = null): Promise<Moved[][]> {
  const keys = await keysFor(work.db, project);
  if (!keys.length) return pulls.map(() => []);
  const news = pulls.map((pull) => ({ pull, relations: pullIssues(pull, keys), by: onGitHub(work, pull.by) }));
  const named = [...new Set(news.flatMap(({ relations }) => [...relations.keys()]))];
  const cases = await worked(work.db, { keys: named, urls: pulls.map(({ url }) => url), project }, (c) => {
    for (const { pull, relations, by } of news) takePull(c, pull, relations.get(keyOf(c.issue)), by);
  });
  return pulls.map(({ url }) =>
    cases.flatMap(({ issue, fields, refs }) => {
      const ref = refs.get(url);
      if (!ref || ref.unlinked) return [];
      return [{ key: keyOf(issue), state: fields.state ?? issue.state, relation: ref.relation ?? "contributes" }];
    }),
  );
}

/** `relation`: what the pull request is to the issue by its own words; without one, it does not name the issue. */
function takePull(c: Case, pull: Pull, relation: PullRelation | undefined, by: Author): void {
  const { url, title } = pull;
  const before = c.refs.get(url);
  if (!before && !relation) return;
  // News that arrives late does not undo newer news.
  if (before?.state && older(pull.at, before.updated_at)) return;

  if (before?.named && !relation) {
    // It named the issue once and does not any more. That somebody took it off is forgotten with it.
    c.refs.delete(url);
    c.statements.push(sql`delete from issue_refs where issue_id = ${c.issueId} and url = ${url}`);
    if (before.unlinked) return;
    tell({ ...c, by }, "unref", { url, title });
    hear(c, { url, at: pull.at, by });
    return;
  }

  // An older command does not tell how much it is: that is known from before, as long as nothing was pushed since.
  const isSame = before && (pull.head === undefined || pull.head === before.head);
  const { files, additions, deletions } = pull.files === undefined && isSame ? before : pull;
  const intoDefault = Number(pull.into_default ?? before?.into_default ?? true);
  const ref: RefRow = {
    ...(before ?? newRef(c, url, "pull")),
    title,
    // A merge is not undone, whatever arrives after it in the same second.
    state: before?.state === "merged" ? "merged" : pull.state,
    // Linked by hand, or brought with the issue, it is to the issue what it was, as long as it says nothing of it.
    relation: relation ?? before?.relation ?? "contributes",
    // Once merged, it may have reached the default branch by way of another one: a commit told so (takeCommit).
    into_default: before?.state === "merged" ? Math.max(before.into_default, intoDefault) : intoDefault,
    head: pull.head ?? before?.head ?? null,
    files: files ?? null,
    additions: additions ?? null,
    deletions: deletions ?? null,
    imported: 0,
    updated_at: pull.at ?? c.at,
  };
  save(c, ref);
  if (ref.unlinked) return;
  const stateIsNew = before?.state !== ref.state;
  if (stateIsNew) tell({ ...c, by }, "pull", { url, title, state: ref.state });
  if (stateIsNew || before?.relation !== ref.relation || before?.into_default !== ref.into_default) {
    // Since when it is so: one that was not known here may have been open, or merged, for long.
    const at = isRunning(pull) && before?.state ? pull.at : (pull.since ?? pull.at);
    hear(c, { url, at, by });
  }
  if (ref.relation === "relates") return;
  if (before?.head && before.head !== ref.head) lookAgain(c, { url, at: pull.at, by });
  if (isRunning(pull)) c.running = pull.branch.slice(0, 250);
  else if (ref.state === "merged" && stateIsNew) c.landed.push(pull.branch);
}

export interface Commit {
  url: string;
  message: string;
}

interface CommitNews extends Pick<News, "url"> {
  title: string;
  relations: Map<string, PullRelation>;
  /** The pull request that it stands for. */
  pull: string | undefined;
}

/**
 * Commits that reached a repository's default branch: those that name an issue in so many words ("Fixes HAR-3") belong to
 * it, and may end it. Returns the issues that this says something new about. `login`: who pushed them.
 */
export async function applyCommits(
  work: Work,
  commits: Commit[],
  login: string | undefined,
  project: string | null,
): Promise<string[]> {
  const keys = await keysFor(work.db, project);
  const news = (keys.length ? commits : []).flatMap((commit): CommitNews[] => {
    const title = commit.message.split("\n")[0]!.slice(0, 300);
    // "… (#251)" when a pull request was squashed, or its merge.
    const number = (/\(#(\d+)\)\s*$/.exec(title) ?? /^Merge pull request #(\d+) from /.exec(title))?.[1];
    const pull = number && commit.url.replace(/\/commit\/[0-9a-f]+$/, `/pull/${number}`);
    const relations = commitIssues(commit.message, keys);
    return pull || relations.size ? [{ url: commit.url, title, relations, pull }] : [];
  });
  if (!news.length) return [];
  const about = {
    keys: [...new Set(news.flatMap(({ relations }) => [...relations.keys()]))],
    urls: news.flatMap(({ pull }) => pull ?? []),
    project,
  };
  const by = onGitHub(work, login);
  const cases = await worked(work.db, about, (c) => {
    for (const commit of news) takeCommit(c, commit, by);
  });
  return cases.filter((c) => c.news).map((c) => keyOf(c.issue));
}

function takeCommit(c: Case, { url, title, relations, pull: address }: CommitNews, by: Author): void {
  const pull = address && c.refs.get(address);
  if (pull) {
    // The pull request stands for its commit, and GitHub tells of it. But one that was merged into another branch than
    // the default one has reached that only now.
    if (pull.unlinked || pull.state !== "merged" || pull.into_default) return;
    save(c, { ...pull, into_default: 1 });
    hear(c, { url: pull.url, by });
    return;
  }
  const relation = relations.get(keyOf(c.issue));
  if (!relation || c.refs.has(url)) return;
  save(c, { ...newRef(c, url, "commit"), title, relation });
  tell({ ...c, by }, "commit", { url, title });
  hear(c, { url, by });
}
