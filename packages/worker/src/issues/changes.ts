/**
 * What changes issues. Every change leaves an event, so an issue's page can tell its history, and nothing an
 * agent overwrites is lost: the event of a new description keeps the old one.
 *
 * People, agents and GitHub change one issue at the same moment. So a change is planned from the issue as it was
 * read, and written as one batch that holds only while the issue is still of the version that was read. When
 * somebody was faster, none of it is written, and it is planned again from what they left (`changing`).
 *
 * What the owner has to decide is asked in a comment, and each question is settled by itself. The issue's
 * decision_at tells since when it waits for them, so that "waiting for you" cannot go stale the way a label does.
 */
import {
  type IssueCreate,
  type IssueState,
  type IssueUpdate,
  isClosed,
  MAX_ISSUE_LABELS,
  pageIdsIn,
  STATE_NAMES,
  setBoxes,
  taskBoxes,
  withBox,
} from "@artifact/shared";
import { randomId } from "../core/encoding.ts";
import { merge3 } from "../core/merge.ts";
import {
  asOf,
  type CommentRow,
  createTracker,
  FROM,
  type IssueActor,
  type IssueEventRow,
  IssueProblem,
  type IssueRefRow,
  type IssueRow,
  issueById,
  keyOf,
  listTrackers,
  type MilestoneRow,
  needIssues,
  OPEN_QUESTION,
  refKey,
  trackerOf,
} from "./store.ts";

// --- One change at a time ---

export type Fields = Record<string, string | number | null>;

const STALE = "NOT NULL constraint failed: issues.version";
/** How often a change is planned anew. Each time somebody else's went through. */
const TRIES = 8;

/** Sets fields of an issue that is still as it was read. When it is not, the whole batch fails, and `written` tells. */
export function setIssue(db: D1Database, issue: Pick<IssueRow, "id" | "version">, fields: Fields): D1PreparedStatement {
  const names = Object.keys(fields);
  return db
    .prepare(
      `update issues set ${names.map((n) => `${n} = ?, `).join("")}version = case when version = ? then version + 1 end where id = ?`,
    )
    .bind(...names.map((n) => fields[n]!), issue.version, issue.id);
}

/** Runs statements as one. False: nothing was written, as an issue among them has changed since it was read. */
export async function written(db: D1Database, statements: D1PreparedStatement[]): Promise<boolean> {
  if (!statements.length) return true;
  try {
    await db.batch(statements);
    return true;
  } catch (e) {
    if (String(e).includes(STALE)) return false;
    throw e;
  }
}

/** Runs `attempt` until it is written: it says so by returning a result, and asks for another try with undefined. */
export async function untilWritten<T>(attempt: () => Promise<{ result: T } | undefined>, busy: string): Promise<T> {
  for (let n = 0; n < TRIES; n++) {
    const done = await attempt();
    if (done) return done.result;
  }
  throw new IssueProblem(409, "busy", busy);
}

/** Changes an issue as `plan` says from what the issue is; the first of the statements is a setIssue. No statements: nothing to change. */
async function changing<T>(
  db: D1Database,
  issue: IssueRow,
  plan: (issue: IssueRow) => Promise<{ statements: D1PreparedStatement[]; result: T }>,
): Promise<T> {
  let now: IssueRow | null = issue;
  return untilWritten(
    async () => {
      if (!now) throw new IssueProblem(404, "not_found", `${keyOf(issue)} was deleted.`);
      const { statements, result } = await plan(now);
      if (await written(db, statements)) return { result };
      now = await issueById(db, issue.id);
      return undefined;
    },
    `${keyOf(issue)} is being changed all the time. Try again.`,
  );
}

// --- Statements that a change is made of ---

export function event(
  db: D1Database,
  issueId: string,
  actor: IssueActor,
  kind: string,
  detail?: object,
  at = new Date().toISOString(),
): D1PreparedStatement {
  return db
    .prepare(
      "insert into issue_events (id, issue_id, at, actor_user, actor_device, actor_name, kind, detail) values (?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(
      randomId(),
      issueId,
      at,
      actor.userId,
      actor.deviceId,
      actor.name,
      kind,
      detail ? JSON.stringify(detail) : null,
    );
}

/** An event whose detail names another issue. The database fills in its key, which a new issue has only once it is written. */
function eventNaming(
  db: D1Database,
  issueId: string,
  actor: IssueActor,
  kind: string,
  detail: object,
  otherId: string,
  at: string,
): D1PreparedStatement {
  return db
    .prepare(
      `insert into issue_events (id, issue_id, at, actor_user, actor_device, actor_name, kind, detail)
       select ?, ?, ?, ?, ?, ?, ?, json_set(?, '$.issue', t.key || '-' || i.number) from ${FROM} where i.id = ?`,
    )
    .bind(randomId(), issueId, at, actor.userId, actor.deviceId, actor.name, kind, JSON.stringify(detail), otherId);
}

/** Makes the search find what the issue's title and description say now. */
export const indexIssue = (db: D1Database, id: string): D1PreparedStatement[] => [
  db.prepare("delete from issue_text where rowid = (select 2 * n from issues where id = ?)").bind(id),
  db
    .prepare(
      "insert into issue_text (rowid, issue_id, text) select 2 * n, id, title || char(10) || body from issues where id = ?",
    )
    .bind(id),
];

const unindexComment = (db: D1Database, id: string) =>
  db.prepare("delete from issue_text where rowid = (select 2 * n + 1 from issue_comments where id = ?)").bind(id);
const indexComment = (db: D1Database, id: string): D1PreparedStatement[] => [
  unindexComment(db, id),
  db
    .prepare(
      "insert into issue_text (rowid, issue_id, text) select 2 * n + 1, issue_id, body from issue_comments where id = ?",
    )
    .bind(id),
];

export const picturesIn = (text: string): string[] => [
  ...new Set([...text.matchAll(/\/issues\/files\/([0-9a-f]{64})\./g)].map((m) => m[1]!)),
];

/** `what`, a piece of SQL, is still somewhere in the texts of issue ?1. */
const said = (what: string) =>
  `(exists (select 1 from issues i where i.id = ?1 and instr(i.body, ${what})) or exists (select 1 from issue_comments c where c.issue_id = ?1 and instr(c.body, ${what})))`;

/** Links the pages of this site that a text names, and knows its pictures to be in use. */
export function mention(
  db: D1Database,
  origin: string,
  issueId: string,
  pages: string[],
  pictures: string[],
  now: string,
): D1PreparedStatement[] {
  return [
    ...(pages.length
      ? [
          db
            .prepare(
              `insert or ignore into issue_refs (issue_id, url, kind, title, named, page_id, created_at, updated_at)
               select ?1, ?2 || a.id, 'page', a.title, 1, a.id, ?3, ?3 from artifacts a where a.id in (select value from json_each(?4))`,
            )
            .bind(issueId, `${origin}/a/`, now, JSON.stringify(pages)),
        ]
      : []),
    ...(pictures.length
      ? [
          db
            .prepare("insert or ignore into issue_file_uses (sha256, issue_id) select value, ?1 from json_each(?2)")
            .bind(issueId, JSON.stringify(pictures)),
        ]
      : []),
  ];
}

/**
 * Follows a text of an issue that has changed from `was` to `is`: links the pages it newly names, and drops those no text
 * names any more, but for the ones somebody linked by hand. The same with its pictures, which the history may still show.
 */
function followText(
  db: D1Database,
  origin: string,
  issueId: string,
  was: string,
  is: string,
  now: string,
): D1PreparedStatement[] {
  const pages = [pageIdsIn(was, origin), pageIdsIn(is, origin)] as const;
  const pictures = [picturesIn(was), picturesIn(is)] as const;
  const gone = ([before, after]: readonly [string[], string[]]) => before.filter((x) => !after.includes(x));
  const come = ([before, after]: readonly [string[], string[]]) => after.filter((x) => !before.includes(x));
  return [
    ...(gone(pages).length
      ? [
          db
            .prepare(
              `delete from issue_refs where issue_id = ?1 and kind = 'page' and named = 1 and page_id in (select value from json_each(?2)) and not ${said("'/a/' || page_id")}`,
            )
            .bind(issueId, JSON.stringify(gone(pages))),
        ]
      : []),
    ...(gone(pictures).length
      ? [
          db
            .prepare(
              `delete from issue_file_uses where issue_id = ?1 and sha256 in (select value from json_each(?2)) and not ${said("sha256")}
               and not exists (select 1 from issue_events e where e.issue_id = ?1 and e.kind = 'body' and instr(e.detail, sha256))`,
            )
            .bind(issueId, JSON.stringify(gone(pictures))),
        ]
      : []),
    ...mention(db, origin, issueId, come(pages), come(pictures), now),
  ];
}

export const boxesOf = (body: string): [total: number, done: number] => {
  const boxes = taskBoxes(body);
  return [boxes.length, boxes.filter((b) => b.done).length];
};

/** The labels as the project already spells them: "bug" becomes "Bug" where there is one. */
async function spelled(db: D1Database, project: string, labels: string[]): Promise<string[]> {
  if (!labels.length) return [];
  const { results } = await db
    .prepare(
      "select l.label, count(*) as n from issue_labels l join issues i on i.id = l.issue_id where i.project = ? group by l.label order by n desc",
    )
    .bind(project)
    .all<{ label: string }>();
  const out = new Map<string, string>();
  for (const l of labels) {
    const lower = l.toLowerCase();
    if (!out.has(lower)) out.set(lower, results.find((r) => r.label.toLowerCase() === lower)?.label ?? l);
  }
  return [...out.values()];
}

/** What kind of thing an address is, and the page of this site it names. */
export function refKind(url: string, origin: string): { kind: IssueRefRow["kind"]; page: string | null; url: string } {
  const page = url.startsWith(`${origin}/a/`)
    ? /^\/a\/([0-9a-z]{16})(?![0-9a-z])/.exec(url.slice(origin.length))?.[1]
    : undefined;
  if (page) return { kind: "page", page, url: `${origin}/a/${page}` };
  const pull = /^(https:\/\/[^\s/]+\/[^\s/]+\/[^\s/]+\/pull\/\d+)(?:[/?#].*)?$/.exec(url)?.[1];
  if (pull) return { kind: "pull", page: null, url: pull };
  return {
    kind: /^https:\/\/[^\s/]+\/[^\s/]+\/[^\s/]+\/commit\/[0-9a-f]{7,64}$/.test(url) ? "commit" : "link",
    page: null,
    url,
  };
}

/** Links addresses by hand: they stay, whatever a pull request or a text says later. `has`: what is linked already. */
function refStatements(
  db: D1Database,
  origin: string,
  issueId: string,
  actor: IssueActor,
  links: { url: string; title?: string }[],
  has: IssueRefRow[],
  now: string,
): D1PreparedStatement[] {
  return links.flatMap((l) => {
    const { kind, page, url } = refKind(l.url, origin);
    const there = has.some((r) => r.url === url && !r.unlinked);
    return [
      db
        .prepare(
          `insert into issue_refs (issue_id, url, kind, title, page_id, created_at, updated_at) values (?, ?, ?, ?, ?, ?, ?)
           on conflict (issue_id, url) do update set title = coalesce(excluded.title, title), named = 0, imported = 0, unlinked = 0`,
        )
        .bind(issueId, url, kind, l.title || null, page, now, now),
      ...(there ? [] : [event(db, issueId, actor, "ref", { url, title: l.title || undefined }, now)]),
    ];
  });
}

const MIRROR = {
  blocks: "blocked_by",
  blocked_by: "blocks",
  related: "related",
  duplicate_of: "duplicate",
  duplicate: "duplicate_of",
} as const;
type LinkKind = keyof typeof MIRROR;

export interface LinkRow {
  from_id: string;
  to_id: string;
  kind: "blocks" | "related" | "duplicate";
}

/** A link as it is kept: of "related" there is one, whichever of the two names the other. */
export function linkRow(issueId: string, kind: LinkKind, otherId: string): LinkRow {
  const turned = kind === "blocked_by" || kind === "duplicate" || (kind === "related" && otherId < issueId);
  const [from_id, to_id] = turned ? [otherId, issueId] : [issueId, otherId];
  return {
    from_id,
    to_id,
    kind: kind === "related" ? "related" : kind === "blocks" || kind === "blocked_by" ? "blocks" : "duplicate",
  };
}

export const insertLink = (db: D1Database, l: LinkRow): D1PreparedStatement =>
  db
    .prepare("insert or ignore into issue_links (from_id, to_id, kind) values (?, ?, ?)")
    .bind(l.from_id, l.to_id, l.kind);

/** Links two issues, and tells it in both histories. */
function linkStatements(
  db: D1Database,
  actor: IssueActor,
  issueId: string,
  kind: LinkKind,
  otherId: string,
  now: string,
): D1PreparedStatement[] {
  return [
    insertLink(db, linkRow(issueId, kind, otherId)),
    eventNaming(db, issueId, actor, "link", { kind }, otherId, now),
    eventNaming(db, otherId, actor, "link", { kind: MIRROR[kind] }, issueId, now),
  ];
}

/** What going to a state does to an issue's fields. */
export function stateFields(issue: Pick<IssueRow, "started_at" | "closed_at">, to: IssueState, now: string): Fields {
  return {
    state: to,
    started_at: issue.started_at ?? (to === "in_progress" || to === "in_review" ? now : null),
    closed_at: isClosed(to) ? (issue.closed_at ?? now) : null,
    // A closed issue waits for nobody. Its open questions stay, and wait again when it is opened again (waitAgain).
    ...(isClosed(to) ? { decision_at: null } : {}),
  };
}

/** Since when an issue waits for the owner to decide something: the oldest question of an open issue that is not settled. */
const WAITS_SINCE = `case when state not in ('done', 'canceled') then (select min(c.created_at) from issue_comments c where c.issue_id = issues.id and ${OPEN_QUESTION}) end`;
export const waitAgain = (db: D1Database, issueId: string): D1PreparedStatement =>
  db.prepare(`update issues set decision_at = ${WAITS_SINCE} where id = ?`).bind(issueId);

/** `child` can go under `parent`: both are of one project, and `parent` is neither the child nor under it. */
async function checkParent(db: D1Database, project: string, parent: IssueRow, child?: IssueRow): Promise<void> {
  if (parent.project !== project)
    throw new IssueProblem(
      400,
      "bad_parent",
      `${keyOf(parent)} is an issue of ${parent.project}; an issue and what it is a part of share one project.`,
    );
  for (let at: IssueRow | null = parent, n = 0; child && at && n < 20; n++) {
    if (at.id === child.id)
      throw new IssueProblem(400, "bad_parent", `${keyOf(parent)} is ${keyOf(child)} itself, or a part of it.`);
    at = at.parent ? await issueById(db, at.parent, true) : null;
  }
}

interface NewComment {
  id: string;
  body: string;
  replyTo?: string | null;
  asks?: boolean;
  choices?: string[];
  answers?: boolean;
}

function commentStatements(
  db: D1Database,
  origin: string,
  issueId: string,
  actor: IssueActor,
  c: NewComment,
  now: string,
): D1PreparedStatement[] {
  return [
    db
      .prepare(
        `insert into issue_comments (id, issue_id, reply_to, author_user, author_device, author_name, body, asks, choices, answers, created_at)
         values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        c.id,
        issueId,
        c.replyTo ?? null,
        actor.userId,
        actor.deviceId,
        actor.name,
        c.body,
        c.asks ? 1 : 0,
        c.asks && c.choices?.length ? JSON.stringify(c.choices) : null,
        c.answers ? 1 : 0,
        now,
      ),
    ...indexComment(db, c.id),
    ...followText(db, origin, issueId, "", c.body, now),
  ];
}

const closedAsk = (issue: IssueRow, state: IssueState) =>
  new IssueProblem(
    400,
    "closed",
    `${keyOf(issue)} is ${STATE_NAMES[state]}, and a closed issue waits for no decision. Open it again first, or ask in another one.`,
  );

// --- Issues ---

export async function createIssue(
  db: D1Database,
  origin: string,
  input: IssueCreate,
  actor: IssueActor,
): Promise<IssueRow> {
  let tracker = await trackerOf(db, input.project);
  if (!tracker) {
    if (!input.key) {
      const others = await listTrackers(db);
      throw new IssueProblem(
        400,
        "no_tracker",
        `The project ${input.project} keeps no issues yet. To start them, name a key for them too (key: HAR makes HAR-1, HAR-2, …).${others.length ? ` Projects that keep issues: ${others.map((t) => `${t.project} (${t.key})`).join(", ")}.` : ""}`,
      );
    }
    tracker = await createTracker(db, input.project, input.key);
  } else if (input.key && input.key !== tracker.key) {
    throw new IssueProblem(
      409,
      "tracker_exists",
      `The issues of ${tracker.project} have the key ${tracker.key}, not ${input.key}.`,
    );
  }
  const project = tracker.project;
  const id = randomId();
  const now = new Date().toISOString();
  const state = input.state ?? "todo";
  if (input.decision && isClosed(state)) throw new IssueProblem(400, "closed", "A closed issue waits for no decision.");
  const refs = [
    ...(input.blocks ?? []),
    ...(input.blocked_by ?? []),
    ...(input.related ?? []),
    ...(input.parent ? [input.parent] : []),
  ];
  const others = await needIssues(db, refs, actor.hidden);
  const parent = input.parent && others.get(refKey(input.parent))!;
  if (parent) await checkParent(db, project, parent);
  const milestone = input.milestone ? await needMilestone(db, project, input.milestone) : undefined;
  const labels = await spelled(db, project, input.labels ?? []);
  const body = input.body ?? "";
  const [total, done] = boxesOf(body);
  const times = stateFields({ started_at: null, closed_at: null }, state, now);
  await db.batch([
    db
      .prepare(
        `insert into issues (id, project, number, title, body, state, priority, decision_at, parent, milestone, branch, boxes, boxes_done,
                             author_user, author_device, author_name, created_at, updated_at, started_at, closed_at)
         select ?, project, next, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? from issue_trackers where project = ?`,
      )
      .bind(
        id,
        input.title,
        body,
        state,
        input.priority ?? 0,
        input.decision ? now : null,
        (parent && parent.id) || null,
        milestone?.id ?? null,
        input.branch || null,
        total,
        done,
        actor.userId,
        actor.deviceId,
        actor.name,
        now,
        now,
        times["started_at"]!,
        times["closed_at"]!,
        project,
      ),
    db.prepare("update issue_trackers set next = next + 1 where project = ?").bind(project),
    ...indexIssue(db, id),
    // One that is written down as already begun, or done, was put there by hand.
    event(db, id, actor, "created", state === "todo" || state === "backlog" ? undefined : { state }, now),
    ...labels.map((l) => db.prepare("insert or ignore into issue_labels (issue_id, label) values (?, ?)").bind(id, l)),
    ...refStatements(db, origin, id, actor, input.links ?? [], [], now),
    ...(["blocks", "blocked_by", "related"] as const).flatMap((kind) =>
      (input[kind] ?? []).flatMap((r) => linkStatements(db, actor, id, kind, others.get(refKey(r))!.id, now)),
    ),
    ...followText(db, origin, id, "", body, now),
    ...(input.decision
      ? commentStatements(
          db,
          origin,
          id,
          actor,
          { id: randomId(), body: input.decision, asks: true, choices: input.choices },
          now,
        )
      : []),
  ]);
  return (await issueById(db, id))!;
}

/** Changes an issue; what cannot be done is refused as a whole. Returns what else there is to say about it. */
export async function updateIssue(
  db: D1Database,
  origin: string,
  issue: IssueRow,
  u: IssueUpdate,
  actor: IssueActor,
): Promise<{ row: IssueRow; notes: string[] }> {
  const notes = await changing(db, issue, (now) => planUpdate(db, origin, now, u, actor));
  return { row: (await issueById(db, issue.id))!, notes };
}

async function planUpdate(
  db: D1Database,
  origin: string,
  issue: IssueRow,
  u: IssueUpdate,
  actor: IssueActor,
): Promise<{ statements: D1PreparedStatement[]; result: string[] }> {
  const now = new Date().toISOString();
  const notes: string[] = [];
  const fields: Fields = {};
  const statements: D1PreparedStatement[] = [];
  const say = (kind: string, detail: object) => statements.push(event(db, issue.id, actor, kind, detail, now));

  // The description: written anew, and with task boxes ticked.
  let body = issue.body;
  if (u.body !== undefined && u.body !== issue.body) {
    if (u.base === undefined || u.base === issue.body) body = u.body;
    else {
      const merged = merge3(u.base, u.body, issue.body, { mine: "yours", theirs: "saved meanwhile" });
      if (!merged || merged.conflicts)
        throw new IssueProblem(
          409,
          "body_conflict",
          `Somebody changed the description of ${keyOf(issue)} since you read it, in the same place. Read it again and make your change to what it says now.`,
        );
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
    if (rewritten && !(await ofOneSitting(db, issue, actor, now))) say("body", { was: issue.body });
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

  // Where it stands.
  const to = u.duplicate_of && u.state === undefined ? "canceled" : u.state;
  if (actor.userId === null && !u.take && isTaken(issue, to, u.branch)) throw taken(issue);
  if (to !== undefined && to !== issue.state) {
    Object.assign(fields, stateFields(issue, to, now));
    say("state", { from: issue.state, to });
  }
  const state = to ?? issue.state;
  const closed = isClosed(state);
  const reopened = isClosed(issue.state) && !closed;
  if (u.branch !== undefined && (u.branch || null) !== issue.branch) {
    fields["branch"] = u.branch || null;
    if (u.branch) say("branch", { to: u.branch });
  }

  if (u.milestone !== undefined) {
    const next = u.milestone === null ? null : await needMilestone(db, issue.project, u.milestone);
    if ((next?.id ?? null) !== issue.milestone) {
      fields["milestone"] = next?.id ?? null;
      const was = issue.milestone
        ? await db
            .prepare("select name from issue_milestones where id = ?")
            .bind(issue.milestone)
            .first<{ name: string }>()
        : null;
      say("milestone", { from: was?.name ?? null, to: next?.name ?? null });
    }
  }

  // Labels.
  if (u.labels || u.add_labels || u.remove_labels) {
    const { results } = await db
      .prepare("select label from issue_labels where issue_id = ?")
      .bind(issue.id)
      .all<{ label: string }>();
    const has = results.map((r) => r.label);
    const off = new Set((u.remove_labels ?? []).map((l) => l.toLowerCase()));
    const want = (await spelled(db, issue.project, [...(u.labels ?? has), ...(u.add_labels ?? [])])).filter(
      (l) => !off.has(l.toLowerCase()),
    );
    if (want.length > MAX_ISSUE_LABELS && want.length > has.length)
      throw new IssueProblem(400, "too_many_labels", `An issue has at most ${MAX_ISSUE_LABELS} labels.`);
    const added = want.filter((l) => !has.includes(l));
    const removed = has.filter((l) => !want.includes(l));
    if (added.length || removed.length) {
      statements.push(
        ...removed.map((l) =>
          db.prepare("delete from issue_labels where issue_id = ? and label = ?").bind(issue.id, l),
        ),
        ...added.map((l) =>
          db.prepare("insert or ignore into issue_labels (issue_id, label) values (?, ?)").bind(issue.id, l),
        ),
      );
      say("labels", { added, removed });
    }
  }

  // Other issues.
  const kinds = [
    ["blocks", u.blocks],
    ["blocked_by", u.blocked_by],
    ["related", u.related],
    ["duplicate_of", u.duplicate_of && [u.duplicate_of]],
  ] as const;
  const wanted = kinds.flatMap(([kind, refs]) => (refs ?? []).map((r) => ({ kind, key: refKey(r) })));
  const named = [...kinds.flatMap(([, refs]) => refs ?? []), ...(u.unlink ?? []), ...(u.parent ? [u.parent] : [])];
  const others = named.length ? await needIssues(db, named, actor.hidden) : new Map<string, IssueRow>();
  const links =
    wanted.length || u.unlink?.length
      ? (await db.prepare("select * from issue_links where from_id = ?1 or to_id = ?1").bind(issue.id).all<LinkRow>())
          .results
      : [];
  for (const { kind, key } of wanted) {
    const other = others.get(key)!;
    if (other.id === issue.id) throw new IssueProblem(400, "bad_link", "An issue cannot be linked with itself.");
    const row = linkRow(issue.id, kind, other.id);
    if (!links.some((l) => l.kind === row.kind && l.from_id === row.from_id && l.to_id === row.to_id))
      statements.push(...linkStatements(db, actor, issue.id, kind, other.id, now));
  }
  for (const r of u.unlink ?? []) {
    const other = others.get(refKey(r))!;
    if (!links.some((l) => l.from_id === other.id || l.to_id === other.id)) {
      notes.push(`${keyOf(other)} was not linked with ${keyOf(issue)}.`);
      continue;
    }
    statements.push(
      db
        .prepare("delete from issue_links where (from_id = ?1 and to_id = ?2) or (from_id = ?2 and to_id = ?1)")
        .bind(issue.id, other.id),
      eventNaming(db, issue.id, actor, "unlink", {}, other.id, now),
      eventNaming(db, other.id, actor, "unlink", {}, issue.id, now),
    );
  }
  if (u.parent !== undefined) {
    const parent = u.parent === null ? null : others.get(refKey(u.parent))!;
    if ((parent?.id ?? null) !== issue.parent) {
      if (parent) await checkParent(db, issue.project, parent, issue);
      const was = issue.parent ? await issueById(db, issue.parent, true) : null;
      fields["parent"] = parent?.id ?? null;
      say("parent", { from: was ? keyOf(was) : null, to: parent ? keyOf(parent) : null });
    }
  }

  // Pages, pull requests and other addresses.
  if (u.links?.length || u.remove_links?.length) {
    const { results: refs } = await db
      .prepare("select * from issue_refs where issue_id = ?")
      .bind(issue.id)
      .all<IssueRefRow>();
    statements.push(...refStatements(db, origin, issue.id, actor, u.links ?? [], refs, now));
    for (const link of u.remove_links ?? []) {
      const { url } = refKind(link, origin);
      const ref = refs.find((r) => (r.url === url || r.url === link) && !r.unlinked);
      if (!ref) {
        notes.push(`${url} was not linked with ${keyOf(issue)}.`);
        continue;
      }
      // News of a pull request that somebody took off does not bring it back.
      const gone =
        ref.kind === "pull" || ref.kind === "commit" ? "update issue_refs set unlinked = 1" : "delete from issue_refs";
      statements.push(db.prepare(`${gone} where issue_id = ? and url = ?`).bind(issue.id, ref.url));
      say("unref", { url: ref.url, title: ref.title ?? undefined });
    }
  }

  // What the owner has to decide.
  if (u.decision) {
    if (closed) throw closedAsk(issue, state);
    fields["decision_at"] = issue.decision_at ?? now;
    statements.push(
      ...commentStatements(
        db,
        origin,
        issue.id,
        actor,
        { id: randomId(), body: u.decision, asks: true, choices: u.choices },
        now,
      ),
    );
  } else if (u.decision === null) {
    const open = await openQuestions(db, issue.id);
    if (open.length || issue.decision_at) {
      fields["decision_at"] = null;
      statements.push(
        settle(
          db,
          open.map((q) => q.id),
          now,
        ),
      );
      if (!closed) say("settled", {});
      if (open.length) notes.push(`Settled: ${open.map(gist).join(", ")}.`);
    }
  } else if (u.waiting && !issue.decision_at && !closed) {
    fields["decision_at"] = now;
    say("waiting", {});
  }

  if (!statements.length && !Object.keys(fields).length) return { statements: [], result: notes };
  return {
    statements: [
      setIssue(db, issue, { ...fields, updated_at: now }),
      ...statements,
      ...("title" in fields || "body" in fields ? indexIssue(db, issue.id) : []),
      ...followText(db, origin, issue.id, issue.body, body, now),
      ...(reopened ? [waitAgain(db, issue.id)] : []),
    ],
    result: notes,
  };
}

/** One person's edits of a description within this time are one line of the history, which keeps what it said before the first. */
const SITTING_MS = 30 * 60 * 1000;

/** Of a person only: the agents on one computer are one actor to this site, and one's text would hide the other's. */
async function ofOneSitting(db: D1Database, issue: IssueRow, actor: IssueActor, now: string): Promise<boolean> {
  if (actor.userId === null) return false;
  const last = await db
    .prepare(
      "select kind, at, actor_user, actor_device from issue_events where issue_id = ? order by at desc, rowid desc limit 1",
    )
    .bind(issue.id)
    .first<IssueEventRow>();
  return (
    last?.kind === "body" &&
    last.actor_user === actor.userId &&
    last.actor_device === actor.deviceId &&
    Date.parse(now) - Date.parse(last.at) < SITTING_MS
  );
}

/** Somebody works on it on a branch, and the change is to start it without naming that branch, or to move it to another one. */
function isTaken(issue: IssueRow, to: IssueState | undefined, branch: string | null | undefined): boolean {
  if (!issue.branch) return false;
  if (branch) return branch !== issue.branch && (issue.state === "in_progress" || issue.state === "in_review");
  return to === "in_progress" && issue.state === "in_progress";
}

const taken = (issue: IssueRow) =>
  new IssueProblem(
    409,
    "taken",
    `${keyOf(issue)} is already ${issue.state === "in_review" ? "in review" : "in progress"} on the branch ${issue.branch}. Leave it to whoever works there. If that is you, name that branch; to take it over all the same, say so (take, or --take).`,
  );

/** The text with boxes ticked and cleared, or a problem that names the ones it does not have. */
function tick(md: string, check: string[], uncheck: string[]): { md: string; done: string[]; cleared: string[] } {
  const a = setBoxes(md, check, true);
  const b = setBoxes(a.md, uncheck, false);
  const problems = [...a.problems, ...b.problems];
  if (problems.length) throw new IssueProblem(400, "no_box", `${problems.join("; ")}.`);
  return { md: b.md, done: check, cleared: uncheck };
}

/** Ticks one box where it was seen: at a line, with a text. False when the description changed there meanwhile. */
export async function setBoxAt(
  db: D1Database,
  issue: IssueRow,
  at: { line: number; text: string; done: boolean },
  actor: IssueActor,
): Promise<boolean> {
  return changing(db, issue, async (issue) => {
    const boxes = taskBoxes(issue.body);
    const same = boxes.filter((b) => b.text === at.text);
    const box = same.find((b) => b.line === at.line) ?? (same.length === 1 ? same[0] : undefined);
    if (!box || box.done === at.done) return { statements: [], result: !!box };
    const lines = issue.body.split("\n");
    lines[box.line] = withBox(lines[box.line]!, at.done);
    const body = lines.join("\n");
    const [total, done] = boxesOf(body);
    const now = new Date().toISOString();
    return {
      statements: [
        setIssue(db, issue, { body, boxes: total, boxes_done: done, updated_at: now }),
        event(
          db,
          issue.id,
          actor,
          "boxes",
          { done: at.done ? [box.text] : [], cleared: at.done ? [] : [box.text], of: [done, total] },
          now,
        ),
        ...indexIssue(db, issue.id),
      ],
      result: true,
    };
  });
}

// --- Questions for the owner ---

async function openQuestions(db: D1Database, issueId: string): Promise<CommentRow[]> {
  return (
    await db
      .prepare(`select c.* from issue_comments c where c.issue_id = ? and ${OPEN_QUESTION} order by c.created_at, c.n`)
      .bind(issueId)
      .all<CommentRow>()
  ).results;
}

const settle = (db: D1Database, ids: string[], now: string) =>
  db
    .prepare("update issue_comments set settled_at = ? where id in (select value from json_each(?))")
    .bind(now, JSON.stringify(ids));

/** A question in a few words, to name it. */
const gist = (q: Pick<CommentRow, "id" | "body">): string => {
  const text = q.body.replace(/\s+/g, " ").trim();
  return `"${text.length > 80 ? `${text.slice(0, 80)}…` : text}" (${q.id})`;
};

/** The question that an answer names, as it was when it was read; or a problem that says why it cannot be answered. */
async function questionFor(db: D1Database, issue: IssueRow, id: string, seen: string | undefined): Promise<CommentRow> {
  const named = await getIssueComment(db, issue.id, id);
  if (!named) throw new IssueProblem(404, "not_found", `${keyOf(issue)} has no comment ${id.slice(0, 40)}.`);
  // What replies to a question is about that question.
  const q = (!named.asks && named.reply_to && (await getIssueComment(db, issue.id, named.reply_to))) || named;
  if (!q.asks)
    throw new IssueProblem(
      400,
      "no_question",
      "That comment asks nothing. Reply to it without deciding, or name the question.",
    );
  if (q.settled_at)
    throw new IssueProblem(409, "settled", "That question is settled already. Read what was decided first.");
  if (seen !== undefined && seen !== asOf(q))
    throw new IssueProblem(
      409,
      "question_changed",
      "The question was changed after you read it. Read it again before you decide.",
    );
  return q;
}

/** What an answer (or "nothing to decide") is to: the question it names, or without one, that the owner put the issue on top themselves. */
async function toSettle(
  db: D1Database,
  issue: IssueRow,
  question: string | undefined,
  seen: string | undefined,
): Promise<CommentRow | undefined> {
  if (question) return questionFor(db, issue, question, seen);
  const open = await openQuestions(db, issue.id);
  if (open.length)
    throw new IssueProblem(
      409,
      "which_question",
      `Say which question this is about (reply_to). ${keyOf(issue)} asks: ${open.map(gist).join(", ")}.`,
    );
  if (!issue.decision_at)
    throw new IssueProblem(409, "nothing_asked", `${keyOf(issue)} waits for no decision (any more).`);
  return undefined;
}

/** Takes a question off the owner's list, or the issue that they put there themselves, without an answer. */
export async function nothingToDecide(
  db: D1Database,
  issue: IssueRow,
  question: string | undefined,
  seen: string | undefined,
  actor: IssueActor,
): Promise<void> {
  await changing(db, issue, async (issue) => {
    const q = await toSettle(db, issue, question, seen);
    const now = new Date().toISOString();
    return {
      statements: [
        setIssue(db, issue, { updated_at: now }),
        settle(db, q ? [q.id] : [], now),
        waitAgain(db, issue.id),
        event(db, issue.id, actor, "settled", {}, now),
      ],
      result: undefined,
    };
  });
}

// --- Comments ---

export interface CommentInput {
  body: string;
  /** The comment it replies to; for one that settles something, the question. */
  replyTo?: string;
  /** It is a question for the owner. */
  asks?: boolean;
  choices?: string[];
  /** The owner decides a question with it, or an agent tells what they decided elsewhere. */
  settles?: "decided" | "told";
  /** The question's text as whoever answers read it (IssueQuestion). */
  asOf?: string;
}

export async function addIssueComment(
  db: D1Database,
  origin: string,
  issue: IssueRow,
  c: CommentInput,
  actor: IssueActor,
): Promise<string> {
  const id = randomId();
  const plan = async (issue: IssueRow, now: string) => {
    let question: CommentRow | undefined;
    let settled: string[] = [];
    if (c.settles === "told" && !c.replyTo) settled = (await openQuestions(db, issue.id)).map((q) => q.id);
    else if (c.settles) {
      question = await toSettle(db, issue, c.replyTo, c.asOf);
      settled = question ? [question.id] : [];
    }
    const first = question ?? (c.replyTo ? await getIssueComment(db, issue.id, c.replyTo) : undefined);
    if (first === null)
      throw new IssueProblem(404, "not_found", `${keyOf(issue)} has no comment ${c.replyTo!.slice(0, 40)}.`);
    const comment = {
      id,
      body: c.body,
      replyTo: first ? (first.reply_to ?? first.id) : null,
      asks: c.asks,
      choices: c.choices,
      answers: c.settles === "decided",
    };
    return [
      ...commentStatements(db, origin, issue.id, actor, comment, now),
      ...(c.settles ? [settle(db, settled, now), waitAgain(db, issue.id)] : []),
    ];
  };
  if (!c.asks && !c.settles) {
    // Something said beside whatever else happens to the issue.
    const now = new Date().toISOString();
    await db.batch([touch(db, issue.id, now), ...(await plan(issue, now))]);
    return id;
  }
  return changing(db, issue, async (issue) => {
    if (c.asks && isClosed(issue.state)) throw closedAsk(issue, issue.state);
    const now = new Date().toISOString();
    return {
      statements: [
        setIssue(db, issue, { ...(c.asks && { decision_at: issue.decision_at ?? now }), updated_at: now }),
        ...(await plan(issue, now)),
      ],
      result: id,
    };
  });
}

const touch = (db: D1Database, issueId: string, now: string) =>
  db.prepare("update issues set updated_at = ? where id = ?").bind(now, issueId);

export async function getIssueComment(db: D1Database, issueId: string, id: string): Promise<CommentRow | null> {
  return db.prepare("select * from issue_comments where id = ? and issue_id = ?").bind(id, issueId).first<CommentRow>();
}

/** Changes the text of a comment. A question that was decided stays as it was when it was. */
export async function editIssueComment(
  db: D1Database,
  origin: string,
  issue: IssueRow,
  id: string,
  body: string,
): Promise<void> {
  await changing(db, issue, async (issue) => {
    const c = await getIssueComment(db, issue.id, id);
    if (!c) throw new IssueProblem(404, "not_found", `${keyOf(issue)} has no such comment (any more).`);
    if (c.settled_at)
      throw new IssueProblem(
        409,
        "settled",
        "That question was decided as it is. Ask another one instead of changing it.",
      );
    if (c.body === body) return { statements: [], result: undefined };
    const now = new Date().toISOString();
    return {
      statements: [
        setIssue(db, issue, { updated_at: now }),
        db.prepare("update issue_comments set body = ?, edited_at = ? where id = ?").bind(body, now, id),
        ...indexComment(db, id),
        ...followText(db, origin, issue.id, c.body, body, now),
      ],
      result: undefined,
    };
  });
}

/** Deletes a comment; the replies to it stay, as comments of their own. A question that is gone waits for nobody. */
export async function deleteIssueComment(
  db: D1Database,
  origin: string,
  issue: IssueRow,
  id: string,
  actor: IssueActor,
): Promise<void> {
  await changing(db, issue, async (issue) => {
    const c = await getIssueComment(db, issue.id, id);
    if (!c) return { statements: [], result: undefined };
    const now = new Date().toISOString();
    return {
      statements: [
        setIssue(db, issue, { updated_at: now }),
        unindexComment(db, id),
        db.prepare("update issue_comments set reply_to = null where reply_to = ?").bind(id),
        db.prepare("delete from issue_comments where id = ?").bind(id),
        // An issue that the owner had put on top before this was asked stays there.
        ...(c.asks && !c.settled_at
          ? [
              db
                .prepare(`update issues set decision_at = ${WAITS_SINCE} where id = ? and decision_at >= ?`)
                .bind(issue.id, c.created_at),
            ]
          : []),
        event(db, issue.id, actor, "comment_deleted", { author: c.author_name }, now),
        ...followText(db, origin, issue.id, c.body, "", now),
      ],
      result: undefined,
    };
  });
}

// --- Milestones ---

export async function listMilestones(db: D1Database, project: string): Promise<MilestoneRow[]> {
  return (
    await db
      .prepare(
        "select * from issue_milestones where project = ? order by closed_at is not null, due is null, due, created_at",
      )
      .bind(project)
      .all<MilestoneRow>()
  ).results;
}

export const sameName = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

async function needMilestone(db: D1Database, project: string, name: string): Promise<MilestoneRow> {
  const all = await listMilestones(db, project);
  const found = all.find((m) => sameName(m.name, name.replace(/\s+/g, " ").trim()));
  if (found) return found;
  throw new IssueProblem(
    400,
    "no_milestone",
    `${project} has no milestone "${name}".${all.length ? ` There are: ${all.map((m) => `"${m.name}"`).join(", ")}.` : ""} Make it first (issue_milestone, or: artifact issue milestone "${name}").`,
  );
}

/** Makes a milestone, or changes the one of that name. */
export async function saveMilestone(
  db: D1Database,
  m: { project: string; name: string; rename?: string; body?: string; due?: string | null; closed?: boolean },
): Promise<{ row: MilestoneRow; created: boolean }> {
  // Two can save one at the same moment. Each statement asks for itself whether the name is free, and writes only then.
  return untilWritten(async () => {
    const all = await listMilestones(db, m.project);
    const found = all.find((x) => sameName(x.name, m.name));
    const now = new Date().toISOString();
    const free =
      "not exists (select 1 from issue_milestones where project = ?2 and name = ?3 collate nocase and id <> ?1)";
    let saved: D1PreparedStatement;
    if (!found) {
      if (m.rename) throw new IssueProblem(404, "not_found", `${m.project} has no milestone "${m.name}".`);
      saved = db
        .prepare(
          `insert into issue_milestones (id, project, name, body, due, closed_at, created_at, changed_at) select ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7 where ${free} returning *`,
        )
        .bind(randomId(), m.project, m.name, m.body ?? "", m.due ?? null, m.closed ? now : null, now);
    } else {
      if (m.rename && all.some((x) => x !== found && sameName(x.name, m.rename!)))
        throw new IssueProblem(409, "milestone_exists", `${m.project} already has a milestone "${m.rename}".`);
      saved = db
        .prepare(
          `update issue_milestones set name = ?3, body = ?4, due = ?5, closed_at = ?6, changed_at = ?7 where id = ?1 and ${free} returning *`,
        )
        .bind(
          found.id,
          m.project,
          m.rename ?? found.name,
          m.body ?? found.body,
          m.due === undefined ? found.due : m.due,
          m.closed === undefined ? found.closed_at : m.closed ? (found.closed_at ?? now) : null,
          now,
        );
    }
    const row = await saved.first<MilestoneRow>();
    return row ? { result: { row, created: !found } } : undefined;
  }, `The milestones of ${m.project} are being changed all the time. Try again.`);
}

/** Deletes a milestone. Its issues stay, and their histories tell which one they were in. */
export async function deleteMilestone(db: D1Database, id: string, actor: IssueActor): Promise<void> {
  const now = new Date().toISOString();
  await db.batch([
    db
      .prepare(
        `insert into issue_events (id, issue_id, at, actor_user, actor_device, actor_name, kind, detail)
         select lower(hex(randomblob(8))), i.id, ?1, ?2, ?3, ?4, 'milestone', json_object('from', m.name, 'to', null) from issues i join issue_milestones m on m.id = i.milestone where m.id = ?5`,
      )
      .bind(now, actor.userId, actor.deviceId, actor.name, id),
    db
      .prepare("update issues set milestone = null, updated_at = ?, version = version + 1 where milestone = ?")
      .bind(now, id),
    db.prepare("delete from issue_milestones where id = ?").bind(id),
  ]);
}

// --- The trash ---

/** Issues that are a part of it keep saying so, for when it is brought back. */
export async function trashIssue(db: D1Database, id: string): Promise<void> {
  await db
    .prepare(
      "update issues set deleted_at = ?1, updated_at = ?1, version = version + 1 where id = ?2 and deleted_at is null",
    )
    .bind(new Date().toISOString(), id)
    .run();
}

export async function restoreIssue(db: D1Database, id: string): Promise<void> {
  await db
    .prepare(
      "update issues set deleted_at = null, updated_at = ?, version = version + 1 where id = ? and deleted_at is not null",
    )
    .bind(new Date().toISOString(), id)
    .run();
}

/** Statements that forget issues emptied from the trash. Their numbers are not used again. */
export function purgeIssueStatements(db: D1Database, cutoff: string): D1PreparedStatement[] {
  const purged = (column: string) => `select ${column} from issues where deleted_at is not null and deleted_at <= ?1`;
  return [
    `delete from issue_text where rowid in (${purged("2 * n")} union all select 2 * n + 1 from issue_comments where issue_id in (${purged("id")}))`,
    ...["issue_labels", "issue_refs", "issue_comments", "issue_events", "issue_file_uses"].map(
      (t) => `delete from ${t} where issue_id in (${purged("id")})`,
    ),
    `delete from issue_links where from_id in (${purged("id")}) or to_id in (${purged("id")})`,
    `update issues set parent = null where parent in (${purged("id")})`,
    "delete from issues where deleted_at is not null and deleted_at <= ?1",
  ].map((sql) => db.prepare(sql).bind(cutoff));
}
