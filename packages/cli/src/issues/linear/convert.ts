import {
  type IssueImport,
  type IssueState,
  isClosed,
  MAX_ISSUE_BODY,
  MAX_ISSUE_LABELS,
  stateFrom,
  webAddress,
} from "@artifact/shared";
import type { Attachment, LinearIssue, LinearProject, LinearTeam } from "./read.ts";
import { decoded, slug, textFrom } from "./text.ts";

/** A team's issues in the form that the site takes them in. */
export interface Converted {
  highest: number;
  milestones: NonNullable<IssueImport["milestones"]>;
  issues: NonNullable<IssueImport["issues"]>;
  relations: NonNullable<IssueImport["relations"]>;
  /** What does not come along, for the person to know. */
  left: string[];
}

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

type Ref = Converted["issues"][number]["refs"][number];

/** What an issue has attached: a pull request, a commit or a page. Undefined when it is no web address. */
function refOf(a: Attachment): Ref | undefined {
  const url = a.url.trim().replace(/^(https:\/\/[^/]+\/[^/]+\/[^/]+\/pull\/\d+)[/?#].*$/, "$1");
  if (!webAddress.safeParse(url).success) return undefined;
  const m = a.metadata ?? {};
  const title = String(m["title"] || a.title || "").slice(0, 1000) || null;
  if (/^https:\/\/[^/]+\/[^/]+\/[^/]+\/pull\/\d+$/.test(url)) {
    const status = String(m["status"] ?? "");
    const draft = m["draft"] === true || status === "draft";
    const state = status === "merged" || status === "closed" ? status : draft ? "draft" : "open";
    return { url, kind: "pull", title, state, closes: m["linkKind"] === "closes" };
  }
  return { url, kind: /\/commit\/[0-9a-f]{7,}/.test(url) ? "commit" : "link", title };
}

/** The branch somebody works on: that of the newest pull request that is still open. */
const branchOf = (i: LinearIssue): string | undefined =>
  i.attachments.nodes
    .filter((a) => ["open", "draft"].includes(refOf(a)?.state ?? ""))
    .map((a) => a.metadata?.["branch"])
    .filter((branch) => typeof branch === "string")
    .at(-1);

/** How texts read here, and which label says since when that an issue waits for a decision. */
interface Setting {
  text(md: string): string;
  waitingLabel: string | undefined;
  waiting: LinearTeam["waiting"];
}

function issueFrom(i: LinearIssue, { text, waitingLabel, waiting }: Setting): Converted["issues"][number] {
  const state = stateOf(i.state);
  const labels = i.labels.nodes.map((l) => l.name);
  const waits = !isClosed(state) && waitingLabel && labels.includes(waitingLabel);
  const worked = state === "in_progress" || state === "in_review";
  const quote = (md: string) =>
    `${text(md)
      .split("\n")
      .map((line) => `> ${line}`)
      .join("\n")}\n\n`;
  return {
    id: i.id,
    number: i.number,
    title: i.title.trim().slice(0, 1000) || "(no title)",
    body: `${i.dueDate ? `Due ${i.dueDate}.\n\n` : ""}${text(i.description ?? "")}`.slice(0, MAX_ISSUE_BODY),
    state,
    priority: i.priority >= 0 && i.priority <= 4 ? i.priority : 0,
    labels: [...new Set(labels.map((l) => l.replace(/,/g, " ").replace(/\s+/g, " ").trim().slice(0, 40)))]
      .filter((l) => l && l !== waitingLabel)
      .slice(0, MAX_ISSUE_LABELS),
    decision_at: waits ? (waiting.get(i.number) ?? i.updatedAt) : null,
    milestone: i.project?.id ?? null,
    branch: (worked ? branchOf(i)?.slice(0, 250) : undefined) ?? null,
    author: i.creator?.name ?? i.botActor?.name ?? "Linear",
    created_at: i.createdAt,
    updated_at: i.updatedAt,
    started_at: i.startedAt,
    closed_at: isClosed(state) ? (i.completedAt ?? i.canceledAt ?? i.updatedAt) : null,
    refs: i.attachments.nodes.map(refOf).filter((r) => r !== undefined),
    comments: i.comments.nodes
      .filter((c) => c.body.trim())
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .map((c) => ({
        id: c.id,
        reply_to: c.parent?.id ?? null,
        author: c.user?.name ?? c.externalUser?.name ?? c.botActor?.name ?? "Linear",
        body: `${c.quotedText ? quote(c.quotedText) : ""}${text(c.body)}`.slice(0, MAX_ISSUE_BODY),
        created_at: c.createdAt,
        edited_at: c.editedAt,
      })),
  };
}

/** A project there is a milestone here. */
const milestoneFrom = (p: LinearProject, text: Setting["text"]): Converted["milestones"][number] => ({
  id: p.id,
  name: p.name.replace(/\s+/g, " ").trim().slice(0, 100),
  body: [p.description, p.content]
    .flatMap((md) => (md?.trim() ? [text(md)] : []))
    .join("\n\n")
    .slice(0, MAX_ISSUE_BODY),
  due: /^\d{4}-\d{2}-\d{2}/.exec(p.targetDate ?? "")?.[0] ?? null,
  closed_at: p.completedAt ?? p.canceledAt,
  created_at: p.createdAt,
});

type Link = Converted["relations"]["links"][number];
const isLink = (r: { from: string; to: string; kind: string }): r is Link =>
  ["blocks", "related", "duplicate"].includes(r.kind);

export function convert(t: LinearTeam, files: ReadonlyMap<string, string>, waitingLabel?: string): Converted {
  const live = t.issues.filter((i) => !i.trashed).sort((a, b) => a.number - b.number);
  const there = new Set(live.map((i) => i.id));
  const attachments = live.flatMap((i) => i.attachments.nodes.map(refOf));
  const pulls = new Map(
    attachments.flatMap((r) => (r?.kind === "pull" && r.title ? [[slug(r.title), r.url] as const] : [])),
  );
  /** The addresses that still lead to Linear, each with where it stands. */
  const leading = new Map<string, string>();
  const textAt = (place: string) => (md: string) =>
    textFrom(md, { key: t.key, files, pulls, left: (url) => leading.set(url, place) });

  const issues = live.map((i) =>
    issueFrom(i, { text: textAt(`${t.key}-${i.number}`), waitingLabel, waiting: t.waiting }),
  );
  const used = t.projects.filter((p) => issues.some((i) => i.milestone === p.id));
  const milestones = used.map((p) => milestoneFrom(p, textAt(`The milestone "${p.name}"`)));
  const parts = live.flatMap((i) => (i.parent ? [{ child: i.id, parent: i.parent.id }] : []));
  const parents = parts.filter((p) => there.has(p.parent));
  const related = live.flatMap((i) =>
    i.relations.nodes.map((r) => ({ from: i.id, to: r.relatedIssue.id, kind: r.type })),
  );
  const links = related.filter(isLink).filter((r) => there.has(r.to));

  const left: [number, string][] = [
    [t.issues.length - live.length, "issues in Linear's trash"],
    [live.filter((i) => i.assignee).length, "issues have an assignee, which issues here do not have"],
    [live.filter((i) => i.estimate !== null).length, "issues have an estimate"],
    [parts.length - parents.length, "issues are part of one that is another team's, or in the trash"],
    [related.length - links.length, "links lead to another team's issues, or only say that two are similar"],
    [attachments.filter((r) => !r).length, "attachments are no web address"],
    [t.projects.length - used.length, "projects without issues"],
  ];
  return {
    // Those in the trash have their numbers still, and may come back.
    highest: Math.max(1, ...t.issues.map((i) => i.number)),
    milestones,
    issues,
    relations: { parents, links },
    left: [
      ...left.flatMap(([n, what]) => (n ? [`${n} ${what}`] : [])),
      ...[...leading].map(([url, place]) => `${place} still leads to ${decoded(url).slice(0, 160)}`),
    ],
  };
}
