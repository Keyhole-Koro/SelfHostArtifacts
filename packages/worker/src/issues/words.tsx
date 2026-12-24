import { type IssueState, STATE_NAMES } from "@artifact/shared";
import type { Child } from "hono/jsx";

/** The words of the issues' pages, kept in one place. */
export const ISSUES = {
  title: "Issues",
  lead: (open: number) => `${open} open`,
  none: "No issue here.",
  noneYet: "No issues yet",
  noneYetBody:
    "Issues are what is to be done in a project, and where each thing stands. Agents write and move them, pull requests move them too, and what needs your decision comes to the top.",
  startTitle: "Start a project's issues",
  startBody:
    "The key begins every issue's name: HAR makes HAR-1, HAR-2, … An agent can start them too: ask it to “make an issue for this”.",
  all: "All projects",
  newIssue: "New issue",
  create: "Create the issue",
  list: "List",
  board: "Board",
  search: "Search issues",
  anyLabel: "Any label",
  anyMilestone: "Any milestone",
  noMilestone: "In no milestone",
  clear: "Clear",
  decide: "Needs your decision",
  decideOthers: "Waiting for the owner's decision",
  asked: (who: string, when: Child): Child => (
    <>
      {who} asked {when}
    </>
  ),
  waitingSince: (when: Child): Child => <>Waiting since {when}</>,
  moreToDecide: (n: number) => `${n} more`,
  severalAsked: (n: number) => `${n} questions: `,
  waits: "your decision",
  openIssue: "Open the issue",
  nothingWaits: "Nothing waits for a decision.",
  askedAbove: "It waits for a decision, at the top of this page.",
  recentlyClosed: (state: string) => `${state} lately`,
  showAll: (n: number) => `All ${n}`,
  morePulls: (n: number) => `${n} more pull request${n === 1 ? "" : "s"}`,
  commentsN: (n: number) => `${n} comment${n === 1 ? "" : "s"}`,
  previous: "Previous",
  next: "Next",
  // An issue
  partOf: "Part of",
  answerPlaceholder: "Anything to add?",
  answerPlaceholderBare: "Your decision",
  answer: "Decide",
  nothingToDecide: "Nothing to decide",
  noQuestion: "It waits for your decision.",
  description: "Description",
  noDescription: "No description.",
  edit: "Edit",
  save: "Save",
  cancel: "Cancel",
  preview: "Preview",
  write: "Write",
  picture: "Add a picture",
  issueTitle: "Title",
  parts: "Parts",
  addPart: "Add a part",
  belongs: "Pull requests, pages and links",
  addLink: "Add a link",
  address: "Address",
  remove: "Remove",
  talk: "History and comments",
  comment: "Comment",
  commentPlaceholder: "Write a comment. Markdown works, and pictures can be pasted.",
  reply: "Reply",
  del: "Delete",
  deleteComment: "Delete this comment?",
  deleteIssue: "Delete the issue",
  deleteIssueSure: (key: string) => `Delete ${key}? It can be brought back for some time from the issues' settings.`,
  decided: "decision",
  question: "question",
  agent: "agent",
  edited: "edited",
  via: (device: string) => `through ${device}`,
  changes: (n: number) => `${n} changes`,
  before: "what it said before",
  anIssue: "an issue",
  aPage: "a page",
  everyProject: "every project",
  readOnly: "You can read and comment here. To change issues, ask the owner to make you an editor of this project.",
  viewOnly: "This browser only looks: it was signed in by a link from a computer. Sign in with your passkey to write.",
  /** What a refusal says to somebody at the page, where the message is one for agents. */
  problems: {
    which_question: "Something was asked here meanwhile. Read it before you decide.",
    settled: "That was decided already. The page shows what was said.",
    question_changed: "The question was changed while you were reading it. Read it again before you decide.",
    nothing_asked: "Nothing waits for a decision here any more.",
  } as Record<string, string>,
  // Beside it
  state: "State",
  priority: "Priority",
  labels: "Labels",
  milestone: "Milestone",
  parent: "Part of",
  blockedBy: "Blocked by",
  blocks: "Blocks",
  related: "Related",
  duplicateOf: "Duplicate of",
  duplicates: "Duplicates",
  branch: "Branch",
  copy: "Copy",
  copied: "Copied",
  created: "Created",
  updated: "Updated",
  noLabels: "None",
  newLabel: "A new label",
  linkIssue: "Link an issue",
  linkKinds: {
    blocked_by: "is blocked by",
    blocks: "blocks",
    related: "is related to",
    duplicate_of: "is a duplicate of",
    parent: "is a part of",
  } as Record<string, string>,
  add: "Add",
  putOnTop: "I have to decide this",
  priorities: ["No priority", "Urgent", "High", "Medium", "Low"],
};

const text = (v: unknown): string => (typeof v === "string" ? v : "");
const list = (v: unknown): string => (Array.isArray(v) ? v.map((x) => `“${text(x)}”`).join(", ") : "");
const stateName = (v: unknown): string => STATE_NAMES[text(v) as IssueState] ?? text(v);

/** One line of an issue's history. `link` turns an issue's key or an address into a link. */
export function happened(
  kind: string,
  d: Record<string, unknown>,
  link: (target: string, title?: string) => Child,
): Child {
  const target = (v: unknown, title?: unknown) => link(text(v), text(title) || undefined);
  switch (kind) {
    case "created":
      return <>wrote it</>;
    case "imported":
      return <>brought it from {text(d["from"]).replace(/^./, (c) => c.toUpperCase())}</>;
    case "title":
      return <>renamed it from “{text(d["from"])}”</>;
    case "body":
      return <>rewrote the description</>;
    case "boxes":
      return (
        <>
          {list(d["done"]) && <>ticked {list(d["done"])}</>}
          {list(d["done"]) && list(d["cleared"]) && " and "}
          {list(d["cleared"]) && <>cleared {list(d["cleared"])}</>}
          {Array.isArray(d["of"]) && ` (${d["of"][0]} of ${d["of"][1]})`}
        </>
      );
    case "state":
      return (
        <>
          moved it from {stateName(d["from"])} to <b>{stateName(d["to"])}</b>
          {d["by"] ? <> with {target(d["by"])}</> : null}
        </>
      );
    case "priority":
      return d["to"] ? (
        <>set its priority to {ISSUES.priorities[Number(d["to"])]?.toLowerCase()}</>
      ) : (
        <>took its priority off</>
      );
    case "labels":
      return (
        <>
          {list(d["added"]) && <>labeled it {list(d["added"])}</>}
          {list(d["added"]) && list(d["removed"]) && " and "}
          {list(d["removed"]) && <>took {list(d["removed"])} off</>}
        </>
      );
    case "parent":
      return d["to"] ? <>made it a part of {target(d["to"])}</> : <>took it out of {target(d["from"])}</>;
    case "milestone":
      return d["to"] ? <>put it in {text(d["to"])}</> : <>took it out of {text(d["from"])}</>;
    case "branch":
      return (
        <>
          works on it on <code>{text(d["to"])}</code>
        </>
      );
    case "link": {
      const other = target(d["issue"]);
      const how = text(d["kind"]);
      if (how === "blocks") return <>noted that it blocks {other}</>;
      if (how === "blocked_by") return <>noted that {other} blocks it</>;
      if (how === "duplicate_of") return <>marked it as a duplicate of {other}</>;
      if (how === "duplicate") return <>marked {other} as a duplicate of it</>;
      return <>linked it with {other}</>;
    }
    case "unlink":
      return <>unlinked it from {target(d["issue"])}</>;
    case "ref":
      return <>linked {target(d["url"], d["title"])}</>;
    case "unref":
      return <>unlinked {target(d["url"], d["title"])}</>;
    case "pull": {
      const did =
        { draft: "drafted", open: "opened", merged: "merged", closed: "closed" }[text(d["state"])] ?? "changed";
      return (
        <>
          {did} {target(d["url"])}
        </>
      );
    }
    case "commit":
      return <>pushed {target(d["url"], d["title"])}</>;
    case "comment_deleted":
      return <>deleted a comment of {text(d["author"]) || "somebody"}</>;
    case "waiting":
      return <>put it among what the owner has to decide</>;
    case "settled":
      return <>found nothing left to decide</>;
    default:
      return <>changed it</>;
  }
}
