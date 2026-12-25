/** The issue that somebody means. To somebody who may not see it there is no such issue. */
import { type IssueRef, issueRef } from "@artifact/shared";
import { isOwner, projectChangeableBy } from "../access/access.ts";
import { Refusal } from "../core/refusal.ts";
import { first, sql } from "../core/sql.ts";
import type { Reader } from "../core/work.ts";
import { type CommentRow, type IssueRow, keyOf, refKey } from "./rows.ts";
import { findComment, findIssues } from "./store.ts";
import { listTrackers } from "./trackers.ts";

export const findIssue = async (reader: Reader, ref: IssueRef): Promise<IssueRow | undefined> =>
  (await findIssues(reader, [ref]))[0];

/** The issue that an agent names. When there is none, it is told which there are. */
export async function needIssue(reader: Reader, key: string): Promise<IssueRow> {
  const ref = issueRef(key);
  if (!ref) throw new Refusal(400, "bad_issue", `"${key.slice(0, 40)}" is not an issue; write one as HAR-12.`);
  const issue = await findIssue(reader, ref);
  if (issue) return issue;
  const trackers = await listTrackers(reader);
  const known = trackers.find((tracker) => tracker.key === ref.key);
  throw new Refusal(
    404,
    "not_found",
    known
      ? `There is no issue ${refKey(ref)} (or it was deleted); the newest of ${known.project} is ${known.key}-${known.next - 1}.`
      : `No project has the key ${ref.key}.${trackers.length ? ` There are: ${trackers.map((t) => `${t.key} (${t.project})`).join(", ")}.` : ""}`,
  );
}

/** A way to look up these issues, each of which has to be there. */
export async function needIssues(reader: Reader, refs: IssueRef[]): Promise<(ref: IssueRef) => IssueRow> {
  const issues = new Map((await findIssues(reader, refs)).map((issue) => [keyOf(issue), issue]));
  const missing = refs.map(refKey).filter((key) => !issues.has(key));
  if (missing.length) throw new Refusal(404, "not_found", `There is no issue ${missing.join(", ")}.`);
  return (ref) => issues.get(refKey(ref))!;
}

export async function needComment(db: D1Database, issue: IssueRow, id: string): Promise<CommentRow> {
  const comment = await findComment(db, issue.id, id);
  if (comment) return comment;
  throw new Refusal(404, "not_found", `${keyOf(issue)} has no comment ${id.slice(0, 40)}.`);
}

/** Whether whoever asks may change the issues of a project, and not only comment on them. */
export async function mayChange({ db, actor }: Reader, project: string): Promise<boolean> {
  if (isOwner(actor)) return true;
  const theirs = sql`select 1 from issue_trackers t where t.project = ${project} and ${projectChangeableBy(actor, sql`t.project`)}`;
  return (await first(db, theirs)) !== undefined;
}
