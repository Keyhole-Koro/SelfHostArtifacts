/** The user's issues (HAR-12): what the `artifact issue` command and the MCP tools ask of the site, and how they tell it. */

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import {
  ISSUE_STATES,
  type IssueChangeResponse,
  type IssueCommentView,
  type IssueCreate,
  type IssueDetail,
  type IssueLinked,
  type IssueListResponse,
  type IssueQuestion,
  type IssueState,
  type IssueSummary,
  type IssueUpdate,
  issueRef,
  MAX_ISSUE_FILE_BYTES,
  PRIORITY_NAMES,
  type Pull,
  type PullRelation,
  STATE_NAMES,
  type TrackerSummary,
} from "@artifact/shared";
import { ArtifactError, session, sha256Hex, signedFetch, signedJson } from "./client.ts";
import { uploadMissing } from "./operations.ts";
import { detectProject } from "./project.ts";

const API = "/api/v1/issues";

/** What is sent, as it is written: keys as text ("HAR-12"), states and priorities by name. */
type Written<T> = {
  [K in keyof T]?: K extends "parent" | "duplicate_of"
    ? string | null
    : K extends "blocks" | "blocked_by" | "related" | "unlink"
      ? string[]
      : K extends "state" | "priority"
        ? string | number
        : T[K];
};
export type NewIssue = Written<Omit<IssueCreate, "project" | "title">> & {
  title: string;
  project?: string;
  pictures?: string[];
};
export type IssueChange = Written<IssueUpdate> & { pictures?: string[] };

export interface IssueQuery {
  /** Undefined: the project of the git repository this runs in. Null: every project. */
  project?: string | null;
  /** "open" (the default), "closed", "all", or states: "in_progress,in_review". */
  state?: string;
  /** It has all of these. */
  labels?: string[];
  /** A milestone's name; "none": those in none. */
  milestone?: string;
  parent?: string;
  text?: string;
  /** Only those that wait for the owner's decision. */
  deciding?: boolean;
  since?: string;
  limit?: number;
}

export async function trackers(): Promise<TrackerSummary[]> {
  return (await signedJson<{ trackers: TrackerSummary[] }>(session(), "GET", `${API}/trackers`)).trackers;
}

/** Another value than before: an issue changed since, in any project. */
export async function pulse(): Promise<string> {
  return (await signedJson<{ v: string }>(session(), "GET", `${API}/pulse`)).v;
}

export const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

export async function issues(q: IssueQuery): Promise<IssueListResponse & { project: string | null }> {
  const project = q.project === undefined ? (detectProject() ?? null) : q.project;
  const p = new URLSearchParams();
  const set = (name: string, value: string | undefined | null) => value && p.set(name, value);
  set("project", project);
  set("state", q.state);
  set("label", q.labels?.join(","));
  set("milestone", q.milestone);
  set("parent", q.parent && (await keyOf(q.parent)));
  set("q", q.text);
  set("deciding", q.deciding ? "1" : undefined);
  set("since", q.since);
  set("limit", q.limit ? String(q.limit) : undefined);
  return { ...(await signedJson<IssueListResponse>(session(), "GET", `${API}?${p}`)), project };
}

/** When a project keeps no issues: that, and which do. Undefined when it keeps some. */
export function noIssuesIn(project: string, all: TrackerSummary[]): string | undefined {
  if (all.some((t) => same(t.project, project))) return undefined;
  return `The project ${project} keeps no issues.${all.length ? ` These do: ${all.map((t) => `${t.project} (${t.key}, ${t.open} open)`).join(", ")}.` : ""}`;
}

/** "har-12", its address, or only "12" for an issue of the project one works in → "HAR-12". */
export async function keyOf(text: string): Promise<string> {
  const ref = issueRef(text);
  if (ref) return `${ref.key}-${ref.number}`;
  const number = /^#?(\d{1,7})$/.exec(text.trim())?.[1];
  const project = number && detectProject();
  const tracker = project && (await trackers()).find((t) => same(t.project, project));
  if (tracker) return `${tracker.key}-${Number(number)}`;
  throw new ArtifactError(`"${text.slice(0, 40)}" is not an issue; write one as HAR-12.`, "bad_issue");
}

export async function issue(key: string): Promise<IssueDetail> {
  return signedJson<IssueDetail>(session(), "GET", `${API}/${await keyOf(key)}`);
}

export async function createIssue(input: NewIssue): Promise<IssueChangeResponse> {
  const { pictures, ...rest } = input;
  const project = input.project ?? detectProject();
  if (!project)
    throw new ArtifactError(
      "Name the project the issue belongs to: this is not a git repository with one.",
      "no_project",
    );
  const body = await withPictures(project, input.body, pictures);
  return signedJson<IssueChangeResponse>(session(), "POST", API, {
    ...rest,
    project,
    ...(body !== undefined ? { body } : {}),
  });
}

export async function changeIssue(key: string, change: IssueChange): Promise<IssueChangeResponse> {
  const { pictures, ...rest } = change;
  const k = await keyOf(key);
  if (pictures?.length) {
    const now = await issue(k);
    rest.base ??= now.body;
    rest.body = await withPictures(now.project, rest.body ?? now.body, pictures);
  }
  return signedJson<IssueChangeResponse>(session(), "PATCH", `${API}/${k}`, rest);
}

export interface NewComment {
  body: string;
  reply_to?: string;
  /** A question for the owner, and what they can pick from. */
  ask?: boolean;
  choices?: string[];
  /** Written by the person at this computer, not an agent; decides: it is the owner's answer to the question in reply_to, as it read then (as_of). */
  as_me?: boolean;
  decides?: boolean;
  as_of?: string;
  /** It tells what the owner decided elsewhere: of the question in reply_to, or of all that is asked. */
  settles?: boolean;
  pictures?: string[];
}

interface Commented {
  id: string;
  url: string;
  issue: IssueSummary;
}

export async function commentOnIssue(key: string, input: NewComment): Promise<Commented> {
  const { pictures, ...rest } = input;
  const k = await keyOf(key);
  const body = pictures?.length ? await withPictures((await issue(k)).project, rest.body, pictures) : rest.body;
  return signedJson(session(), "POST", `${API}/${k}/comments`, { ...rest, body });
}

/** The first line of a text, short enough to stand in another one. */
export const gist = (text: string): string => {
  const line = text.trim().split("\n")[0]!;
  return line.length > 100 ? `${line.slice(0, 99)}…` : line;
};

/**
 * The owner's decision. `question`: the id of the comment that asks it, and after an "@" the as_of of the text they read; without it,
 * the only thing that is asked. Also returns which one it was, unless as_of was given: then the caller knows it.
 */
export async function answerIssue(
  key: string,
  body: string,
  question?: string,
  pictures?: string[],
): Promise<Commented & { question?: IssueQuestion }> {
  const say = (reply_to: string | undefined, as_of: string | undefined) =>
    commentOnIssue(key, {
      body,
      as_me: true,
      decides: true,
      ...(reply_to ? { reply_to } : {}),
      ...(as_of ? { as_of } : {}),
      ...(pictures ? { pictures } : {}),
    });
  const at = question?.indexOf("@") ?? -1;
  if (question && at > 0) return say(question.slice(0, at), question.slice(at + 1));
  const d = await issue(key);
  if (!question && d.questions.length > 1) {
    const asked = d.questions.map(
      (q) => `  ${q.id}  ${gist(q.body)}${q.choices.length ? `  (${q.choices.join(" / ")})` : ""}`,
    );
    throw new ArtifactError(
      `${d.key} asks ${d.questions.length} things. Say with --question which one this answers:\n${asked.join("\n")}`,
      "which_question",
    );
  }
  const q = question ? d.questions.find((x) => x.id === question) : d.questions[0];
  // Of one that is not open the site says what became of it.
  const r = await say(question ?? q?.id, q?.as_of);
  return q ? { ...r, question: q } : r;
}

export async function editIssueComment(
  key: string,
  id: string,
  text: string,
  pictures?: string[],
): Promise<IssueChangeResponse> {
  const k = await keyOf(key);
  const body = pictures?.length ? await withPictures((await issue(k)).project, text, pictures) : text;
  return signedJson<IssueChangeResponse>(session(), "PATCH", `${API}/${k}/comments/${encodeURIComponent(id)}`, {
    body,
  });
}

export interface MilestoneChange {
  project?: string;
  name: string;
  rename?: string;
  body?: string;
  due?: string | null;
  closed?: boolean;
}

export async function milestone(
  m: MilestoneChange,
): Promise<{ project: string; name: string; due: string | null; closed: boolean; created: boolean }> {
  const project = m.project ?? detectProject();
  if (!project) throw new ArtifactError("Name the milestone's project.", "no_project");
  return signedJson(session(), "POST", `${API}/milestones`, { ...m, project });
}

/**
 * Uploads pictures and puts each where the text shows it: ![what it shows](shot.png), by its name or its path; one that
 * the text does not show goes to the end. Only files that are named here are sent, never one that a text happens to name.
 */
async function withPictures<T extends string | undefined>(
  project: string,
  text: T,
  pictures: string[] | undefined,
): Promise<T | string> {
  if (!pictures?.length) return text;
  const s = session();
  let out = text ?? "";
  for (const given of pictures) {
    const local = resolve(given);
    const name = basename(local);
    let size: number;
    try {
      size = statSync(local).size;
    } catch {
      throw new ArtifactError(`The picture ${local} does not exist.`, "not_found");
    }
    if (size > MAX_ISSUE_FILE_BYTES)
      throw new ArtifactError(
        `A picture in an issue is at most ${MAX_ISSUE_FILE_BYTES / 1048576}MB; ${name} is ${Math.ceil(size / 1048576)}MB.`,
        "too_large",
      );
    const bytes = readFileSync(local);
    const sha256 = sha256Hex(bytes);
    await uploadMissing(s, [{ sha256, bytes }]);
    const { path } = await signedJson<{ path: string }>(s, "POST", `${API}/files`, { project, sha256, name });
    let shown = false;
    for (const as of new Set([given, local, name])) {
      for (const written of new Set([`](${as})`, `](<${as}>)`, `](${encodeURI(as)})`])) {
        if (!out.includes(written)) continue;
        out = out.replaceAll(written, `](${path})`);
        shown = true;
      }
    }
    if (!shown) out = `${out.trimEnd()}${out.trim() ? "\n\n" : ""}![${name.replace(/[[\]\\]/g, "")}](${path})`;
  }
  return out;
}

/** Saves the pictures that an issue and its comments show into a folder, for an agent to open. Returns where each is. */
export async function savePictures(d: IssueDetail, dir: string): Promise<{ path: string; file: string }[]> {
  const s = session();
  const names = new Set(
    [d.body, ...d.comment_list.map((c) => c.body)].flatMap((t) =>
      [...t.matchAll(/\/issues\/files\/([0-9a-f]{64}\.[a-z]{3,4})(?![\w.])/g)].map((m) => m[1]!),
    ),
  );
  return Promise.all(
    [...names].slice(0, 20).map(async (name) => {
      const file = join(dir, name);
      if (!existsSync(file)) {
        // The text can be read without it.
        const res = await signedFetch(s, "GET", `${API}/files/${name}`).catch(() => undefined);
        const bytes = res?.ok ? await res.arrayBuffer().catch(() => undefined) : undefined;
        if (!bytes)
          return {
            path: `/issues/files/${name}`,
            file: res?.status === 404 ? "(it is gone)" : "(it could not be fetched; read the issue again for it)",
          };
        writeFileSync(file, Buffer.from(bytes));
      }
      return { path: `/issues/files/${name}`, file };
    }),
  );
}

// --- Pull requests, as `gh` tells of them ---

export interface SyncResult {
  repo: string;
  read: number;
  pulls: { url: string; issues: { key: string; state: IssueState; relation: PullRelation }[] }[];
}

interface GhPull {
  url: string;
  title: string;
  body: string;
  headRefName: string;
  baseRefName: string;
  state: "OPEN" | "CLOSED" | "MERGED";
  isDraft: boolean;
  isCrossRepository: boolean;
  createdAt: string;
  mergedAt: string | null;
  closedAt: string | null;
  updatedAt: string;
  author?: { login?: string };
}

/** `input` is what gh reads with `--input -`: it is seen in no list of processes. */
export function gh(args: string[], input = ""): string {
  try {
    return execFileSync("gh", args, {
      encoding: "utf8",
      maxBuffer: 256 * 1024 * 1024,
      input,
      stdio: ["pipe", "pipe", "pipe"],
    });
  } catch (e) {
    const err = e as { code?: string; stderr?: string; message: string };
    throw new ArtifactError(
      err.code === "ENOENT"
        ? "This needs GitHub's command line, gh: https://cli.github.com"
        : `gh says: ${(err.stderr || err.message).trim()}`,
      "gh",
    );
  }
}

export function pullOf(p: GhPull, defaultBranch: string): Pull {
  return {
    url: p.url,
    title: p.title.slice(0, 1000),
    body: p.body.slice(0, 300_000),
    branch: p.headRefName,
    state: p.state === "MERGED" ? "merged" : p.state === "CLOSED" ? "closed" : p.isDraft ? "draft" : "open",
    at: p.updatedAt,
    since: p.mergedAt ?? p.closedAt ?? p.createdAt,
    into_default: p.baseRefName === defaultBranch,
    ...(p.author?.login ? { by: p.author.login } : {}),
  };
}

/** Tells the site of a repository's latest pull requests: for repositories whose webhook is not set up, or was missed. */
export async function syncPulls(repo?: string, limit = 50): Promise<SyncResult> {
  const about = JSON.parse(
    gh(["repo", "view", ...(repo ? [repo] : []), "--json", "nameWithOwner,defaultBranchRef"]),
  ) as { nameWithOwner: string; defaultBranchRef: { name: string } };
  const list = JSON.parse(
    gh([
      "pr",
      "list",
      "-R",
      about.nameWithOwner,
      "--state",
      "all",
      "--limit",
      String(limit),
      "--json",
      "url,title,body,headRefName,baseRefName,state,isDraft,isCrossRepository,createdAt,mergedAt,closedAt,updatedAt,author",
    ]),
  ) as GhPull[];
  // Anybody can open one from a fork, so what those say moves nothing. Oldest first, so that the history tells it in order.
  const pulls = list
    .filter((p) => !p.isCrossRepository)
    .map((p) => pullOf(p, about.defaultBranchRef.name))
    .sort((a, b) => a.at!.localeCompare(b.at!));
  const out: SyncResult = { repo: about.nameWithOwner, read: pulls.length, pulls: [] };
  const s = session();
  for (let i = 0; i < pulls.length; i += 5) {
    const r = await signedJson<{ pulls: SyncResult["pulls"] }>(s, "POST", `${API}/pulls`, {
      pulls: pulls.slice(i, i + 5),
    });
    out.pulls.push(...r.pulls.filter((p) => p.issues.length));
  }
  return out;
}

/** The branch one works on, unless it is the repository's main one. */
export function workingBranch(cwd = process.cwd()): string | undefined {
  const git = (...args: string[]) => {
    try {
      return execFileSync("git", ["-C", cwd, ...args], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
        timeout: 3000,
      }).trim();
    } catch {
      return "";
    }
  };
  const branch = git("symbolic-ref", "--short", "-q", "HEAD");
  const main = git("symbolic-ref", "--short", "-q", "refs/remotes/origin/HEAD").replace(/^origin\//, "");
  return !branch || branch === main || /^(main|master|develop|trunk)$/.test(branch) ? undefined : branch;
}

// --- In words ---

/** "2027-01-31 09:30", in this computer's time zone. */
export const minute = (at: string) => {
  const d = new Date(at);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`;
};
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** What there is to know about an issue besides its title and state, in one line. `who` decides: "you" or "the user". */
function about(i: IssueSummary, who: string): string[] {
  return [
    ...(i.decision_since ? [`waits for ${who === "you" ? "your" : `${who}'s`} decision`] : []),
    ...(i.priority ? [PRIORITY_NAMES[i.priority]!] : []),
    ...i.labels,
    ...(i.milestone ? [`in ${i.milestone}`] : []),
    ...(i.branch ? [`on ${i.branch}`] : []),
    ...(i.parent ? [`part of ${i.parent}`] : []),
    ...(i.blocked_by.length ? [`blocked by ${i.blocked_by.join(", ")}`] : []),
    ...(i.parts ? [`${i.parts.done}/${i.parts.total} parts done`] : []),
    ...(i.boxes ? [`${i.boxes.done}/${i.boxes.total} boxes`] : []),
    ...i.pulls.map((p) => `PR ${p.state ?? ""} ${p.url}`.replace("  ", " ")),
  ];
}

export function issueLine(i: IssueSummary, who = "you"): string {
  const more = about(i, who);
  return `${i.key} [${STATE_NAMES[i.state]}] ${i.title}${more.length ? `  (${more.join("; ")})` : ""}`;
}

export function formatIssues(r: IssueListResponse, who = "you"): string {
  return [
    ...r.issues.map((i) => issueLine(i, who)),
    ...(r.more ? [`… and more: narrow it down, or raise the limit above ${r.issues.length}.`] : []),
  ].join("\n");
}

/** "5 In Progress, 26 In Review" */
export const formatCounts = (counts: Record<IssueState, number>): string =>
  ISSUE_STATES.filter((s) => counts[s])
    .map((s) => `${counts[s]} ${STATE_NAMES[s]}`)
    .join(", ") || "none";

export function formatTracker(t: TrackerSummary): string {
  const open = t.milestones.filter((m) => !m.closed);
  return [
    `${t.project} (${t.key}-…): ${t.open} open${t.deciding ? `, ${t.deciding} waiting for a decision` : ""}  ${t.url}`,
    ...(open.length
      ? [
          `  Milestones: ${open.map((m) => `${m.name} (${m.done}/${m.total}${m.due ? `, due ${m.due}` : ""})`).join("; ")}`,
        ]
      : []),
    ...(t.labels.length ? [`  Labels: ${t.labels.join(", ")}`] : []),
  ].join("\n");
}

const linked = (i: IssueLinked) => `${i.key} [${STATE_NAMES[i.state]}] ${i.title}`;

function commentText(c: IssueCommentView, who: string): string {
  const by = `${c.author}${c.by_agent ? ` (agent${c.agent_of ? ` of ${c.agent_of}` : ""})` : ""}`;
  const marks = [
    c.asks ? (c.settled ? `asked ${who} to decide; settled` : `asks ${who} to decide`) : "",
    c.answers ? "the decision" : "",
    c.reply_to ? `a reply to ${c.reply_to}` : "",
    c.edited_at ? "edited" : "",
  ].filter(Boolean);
  const choices = c.choices.map((x, n) => `  ${n + 1}. ${x}`);
  return [
    `[${c.id}] ${by}, ${minute(c.created_at)}${marks.length ? ` — ${marks.join(", ")}` : ""}`,
    c.body.trim(),
    ...(choices.length ? ["Choices:", ...choices] : []),
  ].join("\n");
}

/** Comments beyond this many characters are left out, the oldest first, unless all are asked for. */
const TALK = 40_000;

/** An issue whole: what it says, what it hangs together with, and the talk under it. */
export function formatIssue(
  d: IssueDetail,
  { who = "you", all = false, pictures = [] as { path: string; file: string }[] } = {},
): string {
  const list = (name: string, items: string[]) =>
    items.length
      ? [items.length === 1 ? `${name}: ${items[0]}` : `${name}:\n${items.map((x) => `  ${x}`).join("\n")}`]
      : [];
  const talk = d.comment_list.map((c) => commentText(c, who));
  let from = 0;
  for (let size = talk.reduce((n, t) => n + t.length, 0); !all && size > TALK && from < talk.length - 1; from++)
    size -= talk[from]!.length;
  return [
    `${d.key} ${d.title}`,
    [STATE_NAMES[d.state], ...(d.priority ? [PRIORITY_NAMES[d.priority]!] : []), d.project, d.url].join(" · "),
    `Made by ${d.author}${d.by_agent ? " (agent)" : ""} ${minute(d.created_at)}, last changed ${minute(d.updated_at)}`,
    ...(d.decision_since
      ? [
          `Waits for ${who === "you" ? "your" : `${who}'s`} decision since ${minute(d.decision_since)}${d.questions.length ? `; ${d.questions.length > 1 ? "the questions are comments" : "the question is comment"} ${d.questions.map((q) => q.id).join(", ")}` : ""}`,
        ]
      : []),
    ...list("Labels", d.labels.length ? [d.labels.join(", ")] : []),
    ...list("Milestone", d.milestone ? [d.milestone] : []),
    ...list("Branch", d.branch ? [d.branch] : []),
    ...list("Part of", d.parent_issue ? [linked(d.parent_issue)] : []),
    ...list("Parts", d.parts_list.map(linked)),
    ...list("Blocked by", d.blocked_by_list.map(linked)),
    ...list("Blocks", d.blocks.map(linked)),
    ...list("Related", d.related.map(linked)),
    ...list("Duplicate of", d.duplicate_of.map(linked)),
    ...list("Duplicates", d.duplicates.map(linked)),
    ...list(
      "Pull requests",
      d.pulls.map((p) =>
        `${p.state ?? "?"}${p.closes ? ", ends it when merged" : ""}  ${p.url}  ${p.title ?? ""}`.trimEnd(),
      ),
    ),
    ...list(
      "Links",
      d.links.map((l) => `${l.url}${l.title ? `  ${l.title}` : ""}`),
    ),
    ...list(
      "Pictures, saved here to open",
      pictures.map((p) => `${p.path}  ${p.file}`),
    ),
    "",
    "--- Description ---",
    d.body.trim() || "(none)",
    ...(talk.length
      ? [
          "",
          `--- ${plural(talk.length, "comment")} ---`,
          ...(from ? [`(The ${from} oldest are left out.)`] : []),
          talk.slice(from).join("\n\n"),
        ]
      : []),
  ].join("\n");
}

/**
 * A description with parts of it replaced. Each old text must stand in it exactly once, so that nothing else is hit.
 */
export function withEdits(body: string, edits: { old: string; new: string }[]): string {
  let out = body;
  for (const e of edits) {
    const n = e.old ? out.split(e.old).length - 1 : 0;
    if (n !== 1) {
      const which = e.old ? `"${e.old.slice(0, 80)}${e.old.length > 80 ? "…" : ""}"` : "an empty text";
      throw new ArtifactError(
        n
          ? `The description has ${which} ${n} times; give more of the text around the one you mean.`
          : `The description does not have ${which}. Read the issue again for what it says now.`,
        "bad_edit",
      );
    }
    out = out.replace(e.old, () => e.new);
  }
  return out;
}

/** What came of a change: where the issue stands now, and what else there is to say. */
export function formatChange(r: IssueChangeResponse, verb = "Now", who = "you"): string {
  return [`${verb}: ${issueLine(r.issue, who)}  ${r.issue.url}`, ...r.notes].join("\n");
}

export function formatSync(r: SyncResult): string {
  const lines = r.pulls.map((p) => `${p.url}  ${p.issues.map((i) => `${i.key} [${STATE_NAMES[i.state]}]`).join(", ")}`);
  return [
    `Read ${plural(r.read, "pull request")} of ${r.repo}; belonging to issues: ${r.pulls.length}.`,
    ...lines,
  ].join("\n");
}
