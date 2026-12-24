import type { FrontBlock } from "@artifact/shared";
import { type Sql, sql } from "../../core/sql.ts";
import { KINDS, type Look, rowsOf } from "../kinds.ts";

export type PickBlock = Extract<FrontBlock, { show: "pick" }>;

/** A value of the field, with how many rows have it: of issues the open ones, and how many of all that there were are done. */
export interface PickRow {
  value: string | number;
  count: number;
  done: number | null;
  all: number | null;
}

const MOST = 30;

export function pickQuery({ of, field }: PickBlock, look: Look): Sql {
  const { from, value, rank } = KINDS[of];
  if (of === "issues") {
    const rows = rowsOf("issues", look, {}, { but: field, closed: true });
    const counts = sql`count(*) filter (where i.state not in ('done', 'canceled')) as count,
      count(*) filter (where i.state = 'done') as done, count(*) filter (where i.state <> 'canceled') as "all"`;
    if (field === "milestone")
      return sql`select m.name as value, coalesce(n.count, 0) as count, coalesce(n.done, 0) as done, coalesce(n."all", 0) as "all"
        from issue_milestones m left join (select i.milestone, ${counts} from ${from} where ${rows} group by i.milestone) n on n.milestone = m.id
        where m.project = ${look.project} and m.closed_at is null order by m.due is null, m.due, m.created_at limit ${MOST}`;
    if (field === "label")
      return sql`select l.label as value, ${counts} from ${from} join issue_labels l on l.issue_id = i.id
        where ${rows} group by l.label having count > 0 order by count desc, l.label limit ${MOST}`;
    return sql`select ${value[field] ?? sql`null`} as value, ${counts} from ${from} where ${rows} group by 1
      having count > 0 order by min(${rank[field] ?? sql`0`}) limit ${MOST}`;
  }
  return sql`select l.label as value, count(*) as count, null as done, null as "all" from ${from} join labels l on l.artifact_id = a.id
    where ${rowsOf(of, look, {}, { but: field })} group by l.label order by count desc, l.label limit ${MOST}`;
}
