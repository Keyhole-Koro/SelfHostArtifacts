/**
 * Issues brought over from Linear (`artifact issue import linear`): with their numbers, times, authors, comments,
 * links and pictures. It only reads there. It can be run again until one stops using Linear: what is here already is
 * brought up to date, but for issues that somebody has changed here since.
 */

import { execFileSync } from "node:child_process";
import {
  type IssueImport,
  type IssueImportReport,
  type IssueListResponse,
  type IssueState,
  isClosed,
  MAX_ISSUE_BODY,
  MAX_ISSUE_FILE_BYTES,
  MAX_ISSUE_LABELS,
  STATE_NAMES,
  stateFrom,
  webAddress,
} from "@artifact/shared";
import { session, signedJson } from "../client.ts";
import { ArtifactError } from "../error.ts";
import { command } from "../operation.ts";
import { flag, value } from "../options.ts";
import { detectProject } from "../project.ts";
import { usage } from "./line.ts";
import { keepPicture } from "./pictures.ts";

// --- What Linear answers ---

interface Named {
  name: string;
}
interface Page<T> {
  nodes: T[];
  pageInfo?: { hasNextPage: boolean; endCursor: string | null };
}
interface Comment {
  id: string;
  body: string;
  quotedText: string | null;
  createdAt: string;
  editedAt: string | null;
  parent: { id: string } | null;
  user: Named | null;
  botActor: Partial<Named> | null;
  externalUser: Named | null;
}
interface Attachment {
  url: string;
  title: string;
  metadata: Record<string, unknown> | null;
}
/** Another issue there, maybe another team's. */
interface Other {
  id: string;
  team: { key: string };
}
interface Relation {
  type: string;
  relatedIssue: Other;
}
export interface LinearIssue {
  id: string;
  number: number;
  title: string;
  description: string | null;
  priority: number;
  dueDate: string | null;
  estimate: number | null;
  trashed: boolean | null;
  createdAt: string;
  updatedAt: string;
  startedAt: string | null;
  completedAt: string | null;
  canceledAt: string | null;
  state: { name: string; type: string };
  labels: Page<Named>;
  creator: Named | null;
  botActor: Partial<Named> | null;
  assignee: Named | null;
  parent: Other | null;
  project: { id: string } | null;
  comments: Page<Comment>;
  attachments: Page<Attachment>;
  relations: Page<Relation>;
}
export interface LinearProject {
  id: string;
  name: string;
  description: string | null;
  content: string | null;
  targetDate: string | null;
  createdAt: string;
  completedAt: string | null;
  canceledAt: string | null;
}
export interface LinearTeam {
  key: string;
  issues: LinearIssue[];
  projects: LinearProject[];
  /** Since when each issue (by number) has had the label that says it waits for a decision. */
  waiting: Map<number, string>;
}

const COMMENTS =
  "nodes { id body quotedText createdAt editedAt parent { id } user { name } botActor { name } externalUser { name } }";
const ATTACHMENTS = "nodes { url title metadata }";
const RELATIONS = "nodes { type relatedIssue { id team { key } } }";
const MORE = "pageInfo { hasNextPage endCursor }";
const ISSUE = `id number title description priority dueDate estimate trashed createdAt updatedAt startedAt completedAt canceledAt state { name type } labels(first: 30) { nodes { name } }
  creator { name } botActor { name } assignee { name } parent { id team { key } } project { id }
  comments(first: 40) { ${COMMENTS} ${MORE} } attachments(first: 30) { ${ATTACHMENTS} ${MORE} } relations(first: 30) { ${RELATIONS} ${MORE} }`;

/** The key for Linear's API: LINEAR_API_KEY, or the one that the `linear` command keeps. It goes to Linear only. */
function linearKey(): string {
  const own = process.env["LINEAR_API_KEY"]?.trim();
  if (own) return own;
  try {
    const kept = execFileSync("linear", ["auth", "token"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 10_000,
    }).trim();
    if (kept) return kept;
  } catch {
    // There is no such command, or it is not logged in.
  }
  throw new ArtifactError(
    "This needs a key for Linear's API: make a personal one in Linear (Settings, Security & access) and put it in LINEAR_API_KEY.",
    "no_linear_key",
  );
}

type Ask = <T>(query: string, variables?: Record<string, unknown>) => Promise<T>;

function asker(key: string): Ask {
  return async <T>(query: string, variables: Record<string, unknown> = {}): Promise<T> => {
    for (let attempt = 1; ; attempt++) {
      const res = await fetch("https://api.linear.app/graphql", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: key },
        body: JSON.stringify({ query, variables }),
      });
      const answer = (await res.json().catch(() => ({}))) as {
        data?: T;
        errors?: { message: string; extensions?: { code?: string } }[];
      };
      if (res.ok && answer.data && !answer.errors?.length) return answer.data;
      const later =
        res.status === 429 || res.status >= 500 || answer.errors?.some((e) => e.extensions?.code === "RATELIMITED");
      if (!later || attempt === 4)
        throw new ArtifactError(
          `Linear says: ${answer.errors?.map((e) => e.message).join("; ") || `${res.status} ${res.statusText}`}`,
          "linear",
        );
      await new Promise((r) => setTimeout(r, attempt * 5000));
    }
  };
}

/** Everything a team has at Linear that has a place here. */
export async function readTeam(
  ask: Ask,
  team: string,
  waitingLabel: string | undefined,
  say: (line: string) => void,
): Promise<LinearTeam> {
  const { teams } = await ask<{ teams: Page<{ id: string; key: string }> }>(
    "query { teams(first: 100) { nodes { id key } } }",
  );
  const found = teams.nodes.find((t) => t.key.toUpperCase() === team.toUpperCase());
  if (!found)
    throw new ArtifactError(
      `Linear has no team ${team}; there ${teams.nodes.length === 1 ? "is" : "are"}: ${teams.nodes.map((t) => t.key).join(", ")}.`,
      "no_team",
    );
  const all = async <T>(
    what: string,
    query: string,
    pick: (d: never) => Page<T>,
    variables: Record<string, unknown>,
    after: string | null = null,
  ): Promise<T[]> => {
    const out: T[] = [];
    do {
      const page = pick((await ask(query, { ...variables, after })) as never);
      out.push(...page.nodes);
      after = page.pageInfo?.hasNextPage ? page.pageInfo.endCursor : null;
      if (what) say(`${out.length} ${what} read`);
    } while (after);
    return out;
  };
  const id = found.id;
  const issues = await all<LinearIssue>(
    "issues",
    `query($id: ID!, $after: String) { issues(first: 40, after: $after, includeArchived: true, filter: { team: { id: { eq: $id } } }) { nodes { ${ISSUE} } ${MORE} } }`,
    (d: { issues: Page<LinearIssue> }) => d.issues,
    { id },
  );
  for (const i of issues) {
    // The rest of a talk (or of links) longer than what came with the issue.
    const rest = async <T>(name: string, fields: string, page: Page<T>) => {
      if (page.pageInfo?.hasNextPage)
        page.nodes.push(
          ...(await all<T>(
            "",
            `query($id: String!, $after: String) { issue(id: $id) { ${name}(first: 100, after: $after) { ${fields} ${MORE} } } }`,
            (d: { issue: Record<string, Page<T>> }) => d.issue[name]!,
            { id: i.id },
            page.pageInfo.endCursor,
          )),
        );
    };
    await rest("comments", COMMENTS, i.comments);
    await rest("attachments", ATTACHMENTS, i.attachments);
    await rest("relations", RELATIONS, i.relations);
  }
  const projects = await all<LinearProject>(
    "",
    `query($id: String!, $after: String) { team(id: $id) { projects(first: 50, after: $after, includeArchived: true) { nodes { id name description content targetDate createdAt completedAt canceledAt } ${MORE} } } }`,
    (d: { team: { projects: Page<LinearProject> } }) => d.team.projects,
    { id },
  );

  const waiting = new Map<number, string>();
  if (waitingLabel) {
    const has = issues.filter((i) => i.labels.nodes.some((l) => l.name === waitingLabel));
    if (!has.length) throw new ArtifactError(`No issue has the label "${waitingLabel}".`, "no_label");
    for (const i of has) {
      const { issue } = await ask<{ issue: { history: Page<{ createdAt: string; addedLabels: Named[] | null }> } }>(
        "query($id: String!) { issue(id: $id) { history(first: 100) { nodes { createdAt addedLabels { name } } } } }",
        { id: i.id },
      );
      waiting.set(
        i.number,
        issue.history.nodes
          .filter((h) => h.addedLabels?.some((l) => l.name === waitingLabel))
          .map((h) => h.createdAt)
          .sort()
          .at(-1) ?? i.createdAt,
      );
    }
  }
  return { key: found.key, issues, projects, waiting };
}

// --- From there to here ---

const STATES: Record<string, IssueState> = {
  triage: "backlog",
  backlog: "backlog",
  unstarted: "todo",
  started: "in_progress",
  completed: "done",
  canceled: "canceled",
  duplicate: "canceled",
};

/** By its name when that is an open one of ours ("In Review"), else by its kind: only that tells how one is closed that is called "Closed". */
export function stateOf(s: { name: string; type: string }): IssueState {
  const kind = STATES[s.type] ?? "todo";
  if (isClosed(kind)) return kind;
  const named = stateFrom(s.name);
  if (named && !isClosed(named)) return named;
  return s.type === "started" && /review/i.test(s.name) ? "in_review" : kind;
}

const CODE =
  "(?<code>^ {0,3}(?<fence>`{3,}|~{3,})[^\\n]*[\\s\\S]*?(?:\\n {0,3}\\k<fence>[`~]*[^\\S\\n]*(?=\\n|$)|$(?![\\s\\S]))|`[^`\\n]*`)";
const LINK =
  '(?<image>!?)\\[(?<label>(?:\\\\.|[^\\[\\]\\\\])*)\\]\\((?:<(?<angle>[^<>\\n]*)>|(?<plain>[^()\\s]*))(?:\\s+"[^"\\n]*")?\\)';
/** The words of a title in an address, which may be of any script. */
const SLUG = "[\\p{L}\\p{M}\\p{N}_%-]*";
const BARE = `<(?<auto>https?:\\/\\/(?:uploads\\.)?linear\\.app\\/[^\\s<>]*)>|(?<bare>https?:\\/\\/(?:uploads\\.)?linear\\.app\\/(?:[\\w\\-]+\\/issue\\/[A-Za-z][A-Za-z0-9]*-\\d+(?:\\/${SLUG})?)?(?:(?!https?:\\/\\/)[\\w\\-.~:\\/?#@!$&*+,;=%])*)`;
const PIECES = new RegExp(`${CODE}|${LINK}|${BARE}`, "gmu");
const ISSUE_AT = new RegExp(
  `^https?:\\/\\/linear\\.app\\/[^\\/\\s]+\\/issue\\/([A-Za-z][A-Za-z0-9]*-\\d+)(?:\\/${SLUG})?(?:[?#]\\S*)?`,
  "u",
);
const UPLOAD = /^https:\/\/uploads\.linear\.app\//;

const slug = (title: string) =>
  title
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .trim()
    .replace(/\s+/g, "-");
const decoded = (s: string) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

export interface TextContext {
  /** The team's key: links to its issues become links to them here. */
  key: string;
  /** Files kept at Linear → where they are here. */
  files: ReadonlyMap<string, string>;
  /** The addresses of pull requests by their titles, as Linear writes titles in the addresses of its review pages. */
  pulls: ReadonlyMap<string, string>;
  /** Told of every address that still leads to Linear. */
  left?: (url: string) => void;
}

/** A text as it reads here: what led to Linear leads to the same thing here, or at GitHub. Code stays as it is. */
export function textFrom(md: string, c: TextContext): string {
  const own = (url: string) => {
    const key = ISSUE_AT.exec(url)?.[1]?.toUpperCase();
    return key?.startsWith(`${c.key}-`) ? key : undefined;
  };
  return md.replace(PIECES, (all: string, ...rest: unknown[]) => {
    const g = rest.at(-1) as Record<
      "code" | "image" | "label" | "angle" | "plain" | "auto" | "bare",
      string | undefined
    >;
    if (g.code !== undefined) return all;
    // An address that is the end of a link whose words have brackets of their own.
    const at = rest.at(-3) as number;
    const inLink = /\]\(<?$/.test(md.slice(Math.max(0, at - 3), at));
    // What ends the sentence, or what is emphasized, is no part of an address that stands in it by itself.
    const after = g.bare !== undefined && !inLink ? /[.,:;!?*_~]*$/.exec(g.bare)![0] : "";
    const url = g.angle ?? g.plain ?? g.auto ?? (g.bare ?? "").slice(0, (g.bare ?? "").length - after.length);
    if (!/^https?:\/\/(?:uploads\.)?linear\.app\//.test(url)) return all;
    if (UPLOAD.test(url)) {
      const here = c.files.get(url);
      if (!here) return (c.left?.(url), all);
      return g.label !== undefined
        ? `${g.image ?? ""}[${g.label}](${here})`
        : inLink
          ? here
          : `[${here}](${here})${after}`;
    }
    const key = own(url);
    if (key) {
      if (g.label === undefined)
        return inLink ? `/issues/${key}` : key + decoded(url.slice(ISSUE_AT.exec(url)![0].length)) + after;
      // "[HAR-1](…)", or an address that was made a link together with the words after it: "[https://…/HAR-1）を見る](…)".
      if (g.label.toUpperCase() === key) return key;
      const said = /^(https?:\/\/linear\.app\/[^/\s]+\/issue\/[A-Za-z][A-Za-z0-9]*-\d+)(.*)$/s.exec(g.label);
      return said ? `${own(said[1]!) ?? key}${said[2]!.replace(/^\/[\w-]*/, "")}` : `[${g.label}](/issues/${key})`;
    }
    const review = /^https?:\/\/linear\.app\/[^/]+\/review\/(\S*?)(?:-[0-9a-f]{12})?$/.exec(url)?.[1];
    const named = review !== undefined && /^([\w.-]+\/[\w.-]+)#(\d+)$/.exec(g.label?.replace(/\\/g, "") ?? "");
    const pull = named
      ? `https://github.com/${named[1]}/pull/${named[2]}`
      : review !== undefined
        ? c.pulls.get(decoded(review))
        : undefined;
    if (pull) return g.label === undefined ? pull + after : `[${g.label}](${pull})`;
    c.left?.(url);
    return all;
  });
}

/** The files that a team's texts show or link to and Linear keeps. */
export function filesOf(t: LinearTeam): Map<string, string> {
  const out = new Map<string, string>();
  const look = (at: string, texts: (string | null)[]) => {
    for (const m of texts.flatMap((text) => [...(text ?? "").matchAll(PIECES)])) {
      const url =
        m.groups!["angle"] ??
        m.groups!["plain"] ??
        m.groups!["auto"] ??
        m.groups!["bare"]?.replace(/[.,:;!?*_~]+$/, "");
      if (url && UPLOAD.test(url) && !out.has(url)) out.set(url, at);
    }
  };
  for (const i of t.issues)
    look(`${t.key}-${i.number}`, [i.description, ...i.comments.nodes.flatMap((c) => [c.quotedText, c.body])]);
  for (const p of t.projects) look(`The milestone "${p.name}"`, [p.description, p.content]);
  return out;
}

type Ref = NonNullable<IssueImport["issues"]>[number]["refs"][number];

function refOf(a: Attachment): Ref | undefined {
  const url = a.url.trim().replace(/^(https:\/\/[^/]+\/[^/]+\/[^/]+\/pull\/\d+)[/?#].*$/, "$1");
  if (!webAddress.safeParse(url).success) return undefined;
  const m = a.metadata ?? {};
  const title = String(m["title"] || a.title || "").slice(0, 1000) || null;
  if (/^https:\/\/[^/]+\/[^/]+\/[^/]+\/pull\/\d+$/.test(url)) {
    const status = String(m["status"] ?? "");
    const state =
      status === "merged" || status === "closed"
        ? status
        : m["draft"] === true || status === "draft"
          ? "draft"
          : "open";
    return { url, kind: "pull", title, state, closes: m["linkKind"] === "closes" };
  }
  return { url, kind: /\/commit\/[0-9a-f]{7,}/.test(url) ? "commit" : "link", title };
}

export interface Converted {
  highest: number;
  milestones: NonNullable<IssueImport["milestones"]>;
  issues: NonNullable<IssueImport["issues"]>;
  relations: NonNullable<IssueImport["relations"]>;
  /** What does not come along, for the person to know. */
  left: string[];
}

const day = (at: string | null) => (at && /^\d{4}-\d{2}-\d{2}/.exec(at)?.[0]) || null;

export function convert(t: LinearTeam, files: ReadonlyMap<string, string>, waitingLabel?: string): Converted {
  const live = t.issues.filter((i) => !i.trashed).sort((a, b) => a.number - b.number);
  const there = new Set(live.map((i) => i.id));
  const pulls = new Map(
    live
      .flatMap((i) => i.attachments.nodes.map(refOf))
      .flatMap((r) => (r?.kind === "pull" && r.title ? [[slug(r.title), r.url] as const] : [])),
  );
  const leading = new Map<string, string>();
  const read = (md: string, at: string) =>
    textFrom(md, { key: t.key, files, pulls, left: (url) => leading.set(url, at) });
  const left: string[] = [];
  const count = (n: number, what: string) => n && left.push(`${n} ${what}`);

  const issues = live.map((i): Converted["issues"][number] => {
    const text = (md: string) => read(md, `${t.key}-${i.number}`);
    const state = stateOf(i.state);
    const closed = state === "done" || state === "canceled";
    const refs = i.attachments.nodes.map(refOf).filter((r) => r !== undefined);
    const waits = !closed && waitingLabel && i.labels.nodes.some((l) => l.name === waitingLabel);
    // The branch somebody works on: that of its newest pull request that is still open.
    const open = i.attachments.nodes.filter(
      (a) => ["open", "draft"].includes(refOf(a)?.state ?? "") && typeof a.metadata?.["branch"] === "string",
    );
    const branch =
      state === "in_progress" || state === "in_review"
        ? (open.at(-1)?.metadata?.["branch"] as string | undefined)
        : undefined;
    return {
      id: i.id,
      number: i.number,
      title: i.title.trim().slice(0, 1000) || "(no title)",
      body: `${i.dueDate ? `Due ${i.dueDate}.\n\n` : ""}${text(i.description ?? "")}`.slice(0, MAX_ISSUE_BODY),
      state,
      priority: i.priority >= 0 && i.priority <= 4 ? i.priority : 0,
      labels: [
        ...new Set(
          i.labels.nodes
            .map((l) => l.name.replace(/,/g, " ").replace(/\s+/g, " ").trim().slice(0, 40))
            .filter((l) => l && l !== waitingLabel),
        ),
      ].slice(0, MAX_ISSUE_LABELS),
      decision_at: waits ? (t.waiting.get(i.number) ?? i.updatedAt) : null,
      milestone: i.project?.id ?? null,
      branch: branch?.slice(0, 250) ?? null,
      author: i.creator?.name ?? i.botActor?.name ?? "Linear",
      created_at: i.createdAt,
      updated_at: i.updatedAt,
      started_at: i.startedAt,
      closed_at: closed ? (i.completedAt ?? i.canceledAt ?? i.updatedAt) : null,
      refs,
      comments: i.comments.nodes
        .filter((c) => c.body.trim())
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
        .map((c) => ({
          id: c.id,
          reply_to: c.parent?.id ?? null,
          author: c.user?.name ?? c.externalUser?.name ?? c.botActor?.name ?? "Linear",
          body: `${
            c.quotedText
              ? `${text(c.quotedText)
                  .split("\n")
                  .map((l) => `> ${l}`)
                  .join("\n")}\n\n`
              : ""
          }${text(c.body)}`.slice(0, MAX_ISSUE_BODY),
          created_at: c.createdAt,
          edited_at: c.editedAt,
        })),
    };
  });

  const relations = live.flatMap((i) =>
    i.relations.nodes.map((r) => ({
      from: i.id,
      to: r.relatedIssue.id,
      type: r.type,
      ok: there.has(r.relatedIssue.id),
    })),
  );
  const used = new Set(issues.map((i) => i.milestone).filter(Boolean));
  const milestones = t.projects
    .filter((p) => used.has(p.id))
    .map((p) => ({
      id: p.id,
      name: p.name.replace(/\s+/g, " ").trim().slice(0, 100),
      body: [p.description, p.content]
        .filter((x) => x?.trim())
        .map((x) => read(x!, `The milestone "${p.name}"`))
        .join("\n\n")
        .slice(0, MAX_ISSUE_BODY),
      due: day(p.targetDate),
      closed_at: p.completedAt ?? p.canceledAt,
      created_at: p.createdAt,
    }));

  count(t.issues.length - live.length, "issues in Linear's trash");
  count(live.filter((i) => i.assignee).length, "issues have an assignee, which issues here do not have");
  count(live.filter((i) => i.estimate !== null).length, "issues have an estimate");
  count(
    live.filter((i) => i.parent && !there.has(i.parent.id)).length,
    "issues are part of one that is another team's, or in the trash",
  );
  count(
    relations.filter((r) => !r.ok || !["blocks", "related", "duplicate"].includes(r.type)).length,
    "links lead to another team's issues, or only say that two are similar",
  );
  count(
    live.reduce((n, i) => n + i.attachments.nodes.filter((a) => !refOf(a)).length, 0),
    "attachments are no web address",
  );
  count(t.projects.filter((p) => !used.has(p.id)).length, "projects without issues");
  for (const [url, at] of leading) left.push(`${at} still leads to ${decoded(url).slice(0, 160)}`);

  return {
    // Those in the trash have their numbers still, and may come back.
    highest: Math.max(1, ...t.issues.map((i) => i.number)),
    milestones,
    issues,
    relations: {
      parents: live.flatMap((i) => (i.parent && there.has(i.parent.id) ? [{ child: i.id, parent: i.parent.id }] : [])),
      links: relations.flatMap((r) =>
        r.ok && (r.type === "blocks" || r.type === "related" || r.type === "duplicate")
          ? [{ from: r.from, to: r.to, kind: r.type }]
          : [],
      ),
    },
    left,
  };
}

/** Issues in portions that the site takes at once: few enough for the 10 ms that Cloudflare's free plan gives a request, and not much over 200 KB. */
export function portions<T>(items: T[], most = 5, size = 200_000): T[][] {
  const out: T[][] = [];
  let bytes = 0;
  for (const item of items) {
    const n = JSON.stringify(item).length;
    if (!out.length || out.at(-1)!.length >= most || bytes + n > size) {
      out.push([]);
      bytes = 0;
    }
    out.at(-1)!.push(item);
    bytes += n;
  }
  return out;
}

// --- The move ---

export interface LinearImport {
  team: string;
  project?: string;
  /** The label that says at Linear that the owner has to decide something: here the issue waits for them instead. */
  waitingLabel?: string;
  /** Read and count, but send nothing. */
  dryRun?: boolean;
  /** Also bring issues up to date that somebody has changed here since. */
  force?: boolean;
}

export interface LinearReport {
  project: string;
  key: string;
  dry_run: boolean;
  issues: number;
  comments: number;
  milestones: number;
  links: number;
  pictures: number;
  waiting: number;
  states: Partial<Record<IssueState, number>>;
  /** Issues changed here since the last time, left as they are. */
  kept: string[];
  /** Keys that another issue has here already: those there did not come. */
  taken: string[];
  left: string[];
  /** What differs between Linear and here when both are compared at the end. */
  differs: string[];
}

/** Brings a picture that Linear keeps here. Undefined when it is gone, or no picture. */
async function moveFile(url: string, key: string, project: string): Promise<string | undefined> {
  const res = await fetch(url, { headers: { authorization: key } });
  if (!res.ok || Number(res.headers.get("content-length") ?? 0) > MAX_ISSUE_FILE_BYTES) return undefined;
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.length > MAX_ISSUE_FILE_BYTES) return undefined;
  const name = new URL(url).pathname.split("/").at(-1)!.slice(0, 200);
  try {
    return await keepPicture(session(), project, name, bytes);
  } catch (e) {
    if ((e as ArtifactError).code === "bad_picture") return undefined;
    throw e;
  }
}

export async function importLinear(o: LinearImport, say: (line: string) => void = () => {}): Promise<LinearReport> {
  const project = o.project ?? detectProject();
  if (!project) throw new ArtifactError("Name the project the issues go into (--project).", "no_project");
  const s = session();
  const key = linearKey();
  const team = await readTeam(asker(key), o.team, o.waitingLabel, say);
  const send = async (part: Partial<IssueImport>) =>
    signedJson<IssueImportReport>(s, "POST", `/api/v1/issues/import${o.force ? "?force=1" : ""}`, {
      project,
      key: team.key,
      from: "linear",
      ...part,
    });

  const found = filesOf(team);
  const files = new Map<string, string>();
  const kept: string[] = [];
  const taken: string[] = [];
  if (!o.dryRun) {
    // First, so that the project keeps issues: pictures belong to it. And what is made here from now on gets a number of its own.
    const { highest, milestones } = convert(team, files, o.waitingLabel);
    await send({ highest, milestones });
    for (const url of found.keys()) {
      const here = await moveFile(url, key, project);
      if (here) files.set(url, here);
    }
  }
  const c = convert(team, files, o.waitingLabel);
  if (!o.dryRun) {
    // Again, now that it is known where the pictures in their texts are.
    if (files.size) await send({ milestones: c.milestones });
    let sent = 0;
    for (const issues of portions(c.issues)) {
      const r = await send({ issues });
      kept.push(...r.kept);
      taken.push(...r.taken);
      sent += issues.length;
      say(`${sent} of ${c.issues.length} issues sent`);
    }
    await send({ relations: c.relations });
  }
  const states: LinearReport["states"] = {};
  for (const i of c.issues) states[i.state] = (states[i.state] ?? 0) + 1;
  return {
    project,
    key: team.key,
    dry_run: o.dryRun === true,
    issues: c.issues.length,
    comments: c.issues.reduce((n, i) => n + i.comments.length, 0),
    milestones: c.milestones.length,
    links: c.relations.links.length + c.relations.parents.length,
    pictures: o.dryRun ? found.size : files.size,
    waiting: c.issues.filter((i) => i.decision_at).length,
    states,
    kept,
    taken,
    // Without the files brought, a dry run would name them all as left behind.
    left: o.dryRun ? c.left.filter((l) => !l.includes("https://uploads.linear.app/")) : c.left,
    differs: o.dryRun
      ? []
      : differences(
          c,
          team.key,
          new Set([...kept, ...taken]),
          await signedJson<IssueListResponse>(
            s,
            "GET",
            `/api/v1/issues?project=${encodeURIComponent(project)}&state=all&limit=500`,
          ),
        ),
  };
}

/** Compares what was sent with what the site has now. */
export function differences(c: Converted, key: string, others: ReadonlySet<string>, here: IssueListResponse): string[] {
  const out: string[] = [];
  const by = new Map(here.issues.map((i) => [i.key, i]));
  const names = new Map(c.milestones.map((m) => [m.id, m.name]));
  const keys = new Map(c.issues.map((i) => [i.id, `${key}-${i.number}`]));
  const parents = new Map(c.relations.parents.map((p) => [p.child, keys.get(p.parent)]));
  for (const i of c.issues) {
    const k = `${key}-${i.number}`;
    if (others.has(k)) continue;
    const now = by.get(k);
    if (!now) {
      if (!here.more) out.push(`${k} is not there`);
      continue;
    }
    const check = (what: string, a: unknown, b: unknown) =>
      JSON.stringify(a) !== JSON.stringify(b) &&
      out.push(`${k}: ${what} is ${JSON.stringify(b)}, not ${JSON.stringify(a)}`);
    const sorted = (l: string[]) => l.map((x) => x.toLowerCase()).sort();
    check("the title", i.title, now.title);
    check("the state", i.state, now.state);
    check("the priority", i.priority, now.priority);
    check("the labels", sorted(i.labels), sorted(now.labels));
    check("the number of comments", i.comments.length, now.comments);
    check("the milestone", (i.milestone && names.get(i.milestone)) ?? null, now.milestone);
    check("what it is part of", parents.get(i.id) ?? null, now.parent);
    check("the wait for a decision", i.decision_at !== null, now.decision_since !== null);
    check(
      "the number of pull requests",
      new Set(i.refs.filter((r) => r.kind === "pull").map((r) => r.url)).size,
      now.pulls.length,
    );
  }
  if (here.more) out.push(`Only the first ${here.issues.length} were compared.`);
  return out;
}

export function formatLinear(r: LinearReport): string {
  const states = Object.entries(r.states).map(([s, n]) => `${n} ${STATE_NAMES[s as IssueState]}`);
  return [
    `${r.dry_run ? "There are" : "Brought over"}: ${r.issues} issues (${states.join(", ")}) with ${r.comments} comments, ${r.links} links, ${r.milestones} milestones and ${r.pictures} pictures, as ${r.key}-… of ${r.project}.${r.waiting ? ` ${r.waiting} wait for a decision.` : ""}`,
    ...(r.kept.length
      ? [
          `Changed here since they were brought, so left as they are (--force brings them up to date all the same): ${r.kept.join(", ")}`,
        ]
      : []),
    ...(r.taken.length ? [`Not brought, because another issue has their key here: ${r.taken.join(", ")}`] : []),
    ...(r.left.length ? ["What does not come along:", ...r.left.map((l) => `  ${l}`)] : []),
    ...(r.dry_run
      ? ["Nothing was sent. Without --dry-run it is."]
      : r.differs.length
        ? ["Compared with Linear, these differ:", ...r.differs.map((d) => `  ${d}`)]
        : [
            "Compared with Linear: every issue is here, with the same title, state, labels, links and number of comments.",
          ]),
  ].join("\n");
}

export const importIssues = command({
  name: "issue import",
  help: `  artifact issue import linear --team <KEY> [--project <name>] [--waiting-label <l>] [--dry-run] [--force]
                                    Bring a team's issues over from Linear with numbers, comments, links and pictures; it only reads there
                                    (LINEAR_API_KEY, or the linear command's key). Run it again to bring them up to date.
                                    --waiting-label: the label that says there that you have to decide something`,
  words: [0, Infinity],
  options: { team: value, project: value, "waiting-label": value, "dry-run": flag, force: flag },
  run: async ({ words, options: { team, project, "waiting-label": waitingLabel, "dry-run": dryRun, force } }) => {
    if (words.length !== 1 || words[0] !== "linear" || !team)
      throw usage("import linear --team <KEY> [--project <name>] [--waiting-label <l>] [--dry-run] [--force]");
    return importLinear({ team, project, waitingLabel, dryRun, force }, (line) => console.error(line));
  },
  text: formatLinear,
  failed: (r) => r.differs.length > 0 || r.taken.length > 0,
});
