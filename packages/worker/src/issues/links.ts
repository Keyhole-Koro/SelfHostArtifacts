/** What an issue has to do with other issues: links between two of them, and the one that it is a part of. */
import type { IssueUpdate } from "@codesk/shared";
import { projectVisibleTo } from "../access/access.ts";
import { Refusal } from "../core/refusal.ts";
import { all, type Sql, sql } from "../core/sql.ts";
import type { Reader, Work } from "../core/work.ts";
import { eventNaming, type Stamp } from "./history.ts";
import { needIssues } from "./issues.ts";
import { CLOSED, type IssueRow, keyOf, type LinkRow } from "./rows.ts";
import { issueEvenDeleted } from "./store.ts";
import { type Change, tell } from "./writing.ts";

/**
 * What an issue can say of its link to another one: as which kind the link is kept, whether it is kept from the other
 * one's side, and what the other says of it.
 */
const KINDS = {
  blocks: { kept: "blocks", fromOther: false, there: "blocked_by" },
  blocked_by: { kept: "blocks", fromOther: true, there: "blocks" },
  related: { kept: "related", fromOther: false, there: "related" },
  duplicate_of: { kept: "duplicate", fromOther: false, there: "duplicate" },
  duplicate: { kept: "duplicate", fromOther: true, there: "duplicate_of" },
} as const;
type LinkKind = keyof typeof KINDS;

/** A link as it is kept: of "related" there is one, whichever of the two names the other. */
export function linkRow(issueId: string, kind: LinkKind, otherId: string): LinkRow {
  const { kept, fromOther } = KINDS[kind];
  const turned = kept === "related" ? otherId < issueId : fromOther;
  return { kind: kept, from_id: turned ? otherId : issueId, to_id: turned ? issueId : otherId };
}

export const insertLink = ({ from_id, to_id, kind }: LinkRow): Sql =>
  sql`insert or ignore into issue_links (from_id, to_id, kind) values (${from_id}, ${to_id}, ${kind})`;

/** The open issues that block the issue `i` of a query, by their keys as JSON: those that whoever asks may see. */
export const blockersOfRow = ({ actor }: Pick<Reader, "actor">): Sql =>
  sql`(select json_group_array(key) from (select k.key || '-' || b.number as key from issue_links l
    join issues b on b.id = l.from_id join issue_trackers k on k.project = b.project
    where l.to_id = i.id and l.kind = 'blocks' and b.deleted_at is null and b.state not in ${CLOSED}
      and ${projectVisibleTo(actor, sql`b.project`)} order by k.key, b.number))`;

/** Links an issue with another one, and has both histories tell so. */
export const link = (stamp: Stamp, kind: LinkKind, otherId: string): Sql[] => [
  insertLink(linkRow(stamp.issueId, kind, otherId)),
  eventNaming(stamp, otherId, "link", { kind }),
  eventNaming({ ...stamp, issueId: otherId }, stamp.issueId, "link", { kind: KINDS[kind].there }),
];

/** Takes off whatever link there is between the two. */
const unlink = (stamp: Stamp, otherId: string): Sql[] => [
  sql`delete from issue_links where (from_id = ${stamp.issueId} and to_id = ${otherId})
    or (from_id = ${otherId} and to_id = ${stamp.issueId})`,
  eventNaming(stamp, otherId, "unlink", {}),
  eventNaming({ ...stamp, issueId: otherId }, stamp.issueId, "unlink", {}),
];

/** An issue of `project` can be a part of `parent`: that is of the same project, and is not `child` or a part of it. */
export async function checkParent(db: D1Database, project: string, parent: IssueRow, child?: IssueRow): Promise<void> {
  if (parent.project !== project)
    throw new Refusal(
      400,
      "bad_parent",
      `${keyOf(parent)} is an issue of ${parent.project}; an issue and what it is a part of share one project.`,
    );
  if (!child) return;
  let above: IssueRow | undefined = parent;
  for (let n = 0; above && n < 20; n++) {
    if (above.id === child.id)
      throw new Refusal(400, "bad_parent", `${keyOf(parent)} is ${keyOf(child)} itself, or a part of it.`);
    above = above.parent ? await issueEvenDeleted(db, above.parent) : undefined;
  }
}

/** Links it with other issues, takes links off, and puts it under another one. Returns what else there is to say. */
export async function changeLinks(work: Work, change: Change, update: IssueUpdate): Promise<string[]> {
  const { issue, fields, statements } = change;
  const { unlink: off = [], parent } = update;
  const wanted = (["blocks", "blocked_by", "related", "duplicate_of"] as const).flatMap((kind) =>
    [update[kind] ?? []].flat().map((ref) => ({ kind, ref })),
  );
  const others = await needIssues(work, [...wanted.map(({ ref }) => ref), ...off, ...(parent ? [parent] : [])]);
  const notes: string[] = [];

  const links =
    wanted.length || off.length
      ? await all<LinkRow>(work.db, sql`select * from issue_links where from_id = ${issue.id} or to_id = ${issue.id}`)
      : [];
  for (const { kind, ref } of wanted) {
    const other = others(ref);
    if (other.id === issue.id) throw new Refusal(400, "bad_link", "An issue cannot be linked with itself.");
    const row = linkRow(issue.id, kind, other.id);
    if (!links.some((has) => has.kind === row.kind && has.from_id === row.from_id && has.to_id === row.to_id))
      statements.push(...link(change, kind, other.id));
  }
  for (const ref of off) {
    const other = others(ref);
    if (links.some((has) => has.from_id === other.id || has.to_id === other.id))
      statements.push(...unlink(change, other.id));
    else notes.push(`${keyOf(other)} was not linked with ${keyOf(issue)}.`);
  }

  if (parent === undefined) return notes;
  const to = parent === null ? undefined : others(parent);
  if ((to?.id ?? null) === issue.parent) return notes;
  if (to) await checkParent(work.db, issue.project, to, issue);
  const from = issue.parent ? await issueEvenDeleted(work.db, issue.parent) : undefined;
  fields.parent = to?.id ?? null;
  tell(change, "parent", { from: from ? keyOf(from) : null, to: to ? keyOf(to) : null });
  return notes;
}
