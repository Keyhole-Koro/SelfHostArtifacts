/**
 * Where an issue can stand. It has an entry of its own (@artifact/shared/issue-states) for the script of the issues'
 * pages, because the rest of this package brings zod along.
 */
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
export const isClosed = (s: IssueState): boolean => s === "done" || s === "canceled";
