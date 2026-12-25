import {
  ISSUE_STATES,
  type IssueChangeResponse,
  type IssueCommentView,
  type IssueDetail,
  type IssueLinked,
  type IssueListResponse,
  type IssueState,
  type IssueSummary,
  PRIORITY_NAMES,
  STATE_NAMES,
} from "@artifact/shared";

/** How issues are told in words, to a person or to an agent. */

/** Who decides, as an agent is told of them; a person reads "you". */
export const USER = "the user";

/** "2027-01-31 09:30", in this computer's time zone. */
export const minute = (at: string) => {
  const d = new Date(at);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`;
};

export const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** The first line of a text, short enough to stand in another one. */
export const gist = (text: string): string => {
  const line = text.trim().split("\n")[0]!;
  return line.length > 100 ? `${line.slice(0, 99)}…` : line;
};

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

/** What came of a change: where the issue stands now, and what else there is to say. */
export function formatChange(r: IssueChangeResponse, verb = "Now", who = "you"): string {
  return [`${verb}: ${issueLine(r.issue, who)}  ${r.issue.url}`, ...r.notes].join("\n");
}
