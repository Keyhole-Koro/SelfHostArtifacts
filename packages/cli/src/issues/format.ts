import {
  ISSUE_STATES,
  type IssueChangeResponse,
  type IssueCommentView,
  type IssueDetail,
  type IssueLinked,
  type IssueListResponse,
  type IssueQuestion,
  type IssueSprint,
  type IssueState,
  type IssueSummary,
  type IssueTry,
  PRIORITY_NAMES,
  STATE_NAMES,
} from "@codesk/shared";
import { localMinute, plural, withNote } from "../format.ts";
import { writtenBy } from "../words.ts";

/** How issues are told in words, to a person or to an agent. */

/** Who decides, as an agent is told of them; a person reads "you". */
export const USER = "the user";

/** The first line of a text, short enough to stand in another one. */
export const gist = (text: string): string => {
  const line = text.trim().split("\n")[0]!;
  return line.length > 100 ? `${line.slice(0, 99)}…` : line;
};

/** What there is to know about an issue besides its title and state, in one line. `who` decides: "you" or "the user". */
function about(i: IssueSummary, who: string): string[] {
  return [
    ...(i.decision_since ? [`waits for ${decidedBy(i, who)} decision`] : []),
    ...(i.reviewed_at ? ["reviewed"] : []),
    ...(i.state === "in_review" ? (i.accepted_at ? ["received, can be merged"] : receivedBy(i)) : []),
    ...(i.sprint && i.sprint.state !== "ended"
      ? [i.sprint.state === "running" ? "in the sprint" : "planned next"]
      : []),
    ...(i.doer ? [`${i.doer} does it`] : []),
    ...(i.priority ? [PRIORITY_NAMES[i.priority]!] : []),
    ...i.labels,
    ...(i.milestone ? [`in ${i.milestone}`] : []),
    ...(i.branch ? [`on ${i.branch}`] : []),
    ...(i.parent ? [`part of ${i.parent}`] : []),
    ...(i.blocked_by.length ? [`blocked by ${i.blocked_by.join(", ")}`] : []),
    ...(i.parts ? [`${i.parts.done}/${i.parts.total} parts done`] : []),
    ...(i.boxes ? [`${i.boxes.done}/${i.boxes.total} boxes`] : []),
    ...triedOf(i),
    ...i.pulls.map((p) => `PR ${p.state ?? ""} ${p.url}`.replace("  ", " ")),
  ];
}

/** How far a person is with what only they can tell of it. */
const triedOf = ({ tries }: IssueSummary): string[] =>
  tries ? [`${tries.tried}/${tries.total} tried${tries.bad ? `, ${tries.bad} not right` : ""}`] : [];

/** Whose decision it waits for: of the owner, unless somebody else is asked everything that is asked. */
function decidedBy({ questions }: Pick<IssueSummary, "questions">, who: string): string {
  const [to] = questions.map((question) => question.to ?? null);
  if (to && questions.every((question) => question.to === to)) return `${JSON.stringify(to)}'s`;
  return who === "you" ? "your" : `${who}'s`;
}

/** Who looks at what was made, if that is not the owner. */
const receivedBy = ({ receiver }: IssueSummary): string[] => (receiver ? [`waits for ${receiver} to receive it`] : []);

export function issueLine(i: IssueSummary, who = "you"): string {
  const more = about(i, who);
  return `${i.key} [${STATE_NAMES[i.state]}] ${i.title}${more.length ? `  (${more.join("; ")})` : ""}`;
}

export function formatIssues(r: Pick<IssueListResponse, "issues" | "more">, who = "you"): string {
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

/** What a question can be answered with, and which of it whoever asks would take. */
export const choicesOf = ({ choices, recommended }: Pick<IssueQuestion, "choices" | "recommended">): string[] =>
  choices.map((choice) => (choice === recommended ? `${choice} (recommended)` : choice));

/** Something to try, and how it was. */
function tryText({ title, expect, device, url, result, tried_by, tried_at, comment }: IssueTry): string {
  const how =
    result === null
      ? "not tried yet"
      : `${result === "good" ? "right" : "NOT RIGHT"}, says ${tried_by ?? "somebody"}${tried_at ? ` ${localMinute(tried_at)}` : ""}${comment ? `, in comment ${comment}` : ""}`;
  return `${device ? `${device}: ` : ""}${title} — ${expect}${url ? `  ${url}` : ""}  [${how}]`;
}

const linked = (i: IssueLinked) => `${i.key} [${STATE_NAMES[i.state]}] ${i.title}`;

function commentText(c: IssueCommentView, who: string): string {
  const marks = [
    c.asks ? (c.settled ? `asked ${who} to decide; settled` : `asks ${who} to decide`) : "",
    c.answers ? "the decision" : "",
    c.reports ? "the report" : "",
    c.checked ? `checked: ${c.checked}` : "",
    c.reply_to ? `a reply to ${c.reply_to}` : "",
    c.edited_at ? "edited" : "",
  ].filter(Boolean);
  const choices = choicesOf(c).map((x, n) => `  ${n + 1}. ${x}`);
  return [
    `[${c.id}] ${writtenBy(c)}, ${localMinute(c.created_at)}${marks.length ? ` — ${marks.join(", ")}` : ""}`,
    // Moved in, so that nothing in it looks like the beginning of another comment.
    c.body.trim().replace(/^/gm, "  "),
    ...(choices.length ? ["Choices:", ...choices] : []),
  ].join("\n");
}

/** In a description, what looks like the head of a comment, which says who wrote it. It is moved in by a space. */
const LIKE_A_HEAD = /^(?=\[\w+\] )/gm;

/** Which sprint it is in, and what that is about. */
function sprintOf({ n, goal, state, why }: IssueSprint): string {
  const when = { planned: "planned next", running: "runs now", ended: "is over" }[state];
  return `Sprint ${n}, ${when}${goal ? `: ${goal}` : ""}${why ? ` (this issue, because: ${why})` : ""}`;
}

/** Comments beyond this many characters are left out, the oldest first, unless all are asked for. */
const TALK = 40_000;

/** An issue whole: what it says, what it hangs together with, and the talk under it. */
export function formatIssue(
  d: IssueDetail,
  {
    who = "you",
    all = false,
    pictures = [],
  }: { who?: string; all?: boolean | undefined; pictures?: { path: string; file: string }[] } = {},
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
    `Made by ${writtenBy(d)} ${localMinute(d.created_at)}, last changed ${localMinute(d.updated_at)}`,
    ...(d.decision_since
      ? [
          `Waits for ${decidedBy(d, who)} decision since ${localMinute(d.decision_since)}${d.questions.length ? `; ${d.questions.length > 1 ? "the questions are comments" : "the question is comment"} ${d.questions.map((q) => q.id).join(", ")}` : ""}`,
        ]
      : []),
    ...(d.reviewed_at
      ? [`Reviewed by ${who} ${localMinute(d.reviewed_at)}: an agent may take it up without being told to`]
      : []),
    ...(d.accepted_at
      ? [
          `Received${d.accepted_by ? ` by ${d.accepted_by}` : ""} ${localMinute(d.accepted_at)}${d.state === "in_review" ? ": its pull requests can be merged as they are now, and it is done with that" : ""}`,
        ]
      : []),
    ...(d.sprint ? [sprintOf(d.sprint)] : []),
    ...list("Done by", d.doer ? [d.doer] : []),
    ...list("Receiver", d.receiver ? [d.receiver] : []),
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
    ...list("To try, by a person", (d.try_list ?? []).map(tryText)),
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
    d.body.trim().replace(LIKE_A_HEAD, " ") || "(none)",
    ...(talk.length
      ? [
          "",
          `--- ${plural(talk.length, "comment")} ---`,
          ...(from ? [`(The ${from} oldest are left out.)`] : []),
          talk.slice(from).join("\n\n"),
        ]
      : []),
    "",
    `--- End of ${d.key} ---`, // Ours is the last line, not one of what somebody wrote (withNote).
  ].join("\n");
}

/** What came of a change: where the issue stands now, and what else there is to say. */
export function formatChange(r: IssueChangeResponse, verb = "Now", who = "you"): string {
  return withNote([`${verb}: ${issueLine(r.issue, who)}  ${r.issue.url}`, ...r.notes].join("\n"), r);
}
