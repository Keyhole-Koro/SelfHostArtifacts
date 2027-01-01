/** Where an issue stands, and how much it matters. */
export const ISSUE_STATES = ["backlog", "todo", "in_progress", "in_review", "done", "canceled"] as const;
export type IssueState = (typeof ISSUE_STATES)[number];
export const STATE_NAMES: Record<IssueState, string> = {
  backlog: "Backlog",
  todo: "Todo",
  in_progress: "In Progress",
  in_review: "In Review",
  done: "Done",
  canceled: "Canceled",
};
/** Nobody works on it any more. */
export const isClosed = (state: IssueState): boolean => state === "done" || state === "canceled";
/** Nobody has begun it yet. */
export const isToBegin = (state: IssueState): boolean => state === "backlog" || state === "todo";
export const OPEN_STATES = ISSUE_STATES.filter((state) => !isClosed(state));
export const CLOSED_STATES = ISSUE_STATES.filter(isClosed);

const OTHER_NAMES = new Map<string, IssueState>([
  ["cancelled", "canceled"],
  ["wont_do", "canceled"],
  ["duplicate", "canceled"],
  ["completed", "done"],
  ["closed", "done"],
  ["merged", "done"],
  ["doing", "in_progress"],
  ["started", "in_progress"],
  ["progress", "in_progress"],
  ["review", "in_review"],
  ["triage", "backlog"],
  ["later", "backlog"],
  ["to_do", "todo"],
  ["open", "todo"],
]);

/** "In Progress", "in-progress" and "in_progress" are the same state; undefined when there is none of that name. */
export function stateFrom(text: string): IssueState | undefined {
  const name = text
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
  return ISSUE_STATES.find((state) => state === name) ?? OTHER_NAMES.get(name);
}

/** By number: 0 none, 1 urgent, 2 high, 3 medium, 4 low. */
export const PRIORITY_NAMES = ["none", "urgent", "high", "medium", "low"] as const;
