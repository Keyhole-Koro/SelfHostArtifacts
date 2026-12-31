/** What the issues of a sprint have waited for, all together: told from their histories, once the sprint is over. */
import { type Sql, sql } from "../core/sql.ts";

/** Something that happened to an issue: a line of its history, or a question that was asked or settled. */
export interface Moment {
  issue: string;
  at: string;
  kind: "state" | "accepted" | "returned" | "asked" | "settled";
  /** Of a state: which one it has from then on. */
  to: string | null;
}

export const momentsQuery = (project: string, sprint: string): Sql<Moment> =>
  sql`select i.id as issue, e.at, case when e.kind = 'created' then 'state' else e.kind end as kind,
      case e.kind when 'created' then coalesce(json_extract(e.detail, '$.state'), 'todo') else json_extract(e.detail, '$.to') end as "to"
    from issues i join issue_events e on e.issue_id = i.id
    where i.project = ${project} and i.sprint = ${sprint} and e.kind in ('created', 'state', 'accepted', 'returned')
    union all select i.id, c.created_at, 'asked', c.id from issues i join issue_comments c on c.issue_id = i.id and c.asks = 1
      where i.project = ${project} and i.sprint = ${sprint}
    union all select i.id, c.settled_at, 'settled', c.id from issues i join issue_comments c on c.issue_id = i.id and c.asks = 1
      where i.project = ${project} and i.sprint = ${sprint} and c.settled_at is not null
    order by 2`;

/** Each in milliseconds: how long the issues waited for an answer, were worked on, and waited to be received. */
export interface Spent {
  answers: number;
  work: number;
  review: number;
  /** How often one was given back. */
  returned: number;
}

/** Between the start and the end of the sprint. An issue that waits for an answer is not worked on meanwhile. */
export function spentIn(moments: readonly Moment[], from: string, until: string): Spent {
  const spent: Spent = { answers: 0, work: 0, review: 0, returned: 0 };
  const [begins, ends] = [Date.parse(from), Date.parse(until)];
  const issues = new Map<string, Moment[]>();
  for (const one of moments) issues.set(one.issue, [...(issues.get(one.issue) ?? []), one]);
  for (const all of issues.values()) {
    const open = new Set<string>();
    let state = "todo";
    let since = begins;
    let isReceived = false;
    const pass = (at: number) => {
      const long = Math.max(0, Math.min(at, ends) - Math.max(since, begins));
      if (state !== "done" && state !== "canceled") {
        if (open.size) spent.answers += long;
        else if (state === "in_progress") spent.work += long;
        else if (state === "in_review" && !isReceived) spent.review += long;
      }
      since = at;
    };
    for (const { at, kind, to } of all) {
      const now = Date.parse(at);
      pass(now);
      if (kind === "asked") open.add(to!);
      else if (kind === "settled") open.delete(to!);
      else if (kind === "accepted") isReceived = true;
      else if (kind === "returned") spent.returned += now >= begins && now <= ends ? 1 : 0;
      else {
        state = to ?? state;
        isReceived &&= state === "in_review";
      }
    }
    pass(ends);
  }
  return spent;
}
