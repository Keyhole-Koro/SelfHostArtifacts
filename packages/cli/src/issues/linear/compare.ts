import type { IssueListResponse } from "@artifact/shared";
import type { Converted } from "./convert.ts";

/** Compares what was sent with what the site has now. */
export function differences(c: Converted, key: string, others: ReadonlySet<string>, here: IssueListResponse): string[] {
  const out: string[] = [];
  const by = new Map(here.issues.map((i) => [i.key, i]));
  const names = new Map(c.milestones.map((m) => [m.id, m.name]));
  const keys = new Map(c.issues.map((i) => [i.id, `${key}-${i.number}`]));
  const parents = new Map(c.relations.parents.map((p) => [p.child, keys.get(p.parent)]));
  for (const i of c.issues) {
    const k = `${key}-${i.number}`;
    if (others.has(k)) continue;
    const now = by.get(k);
    if (!now) {
      if (!here.more) out.push(`${k} is not there`);
      continue;
    }
    const check = (what: string, a: unknown, b: unknown) =>
      JSON.stringify(a) !== JSON.stringify(b) &&
      out.push(`${k}: ${what} is ${JSON.stringify(b)}, not ${JSON.stringify(a)}`);
    const sorted = (l: string[]) => l.map((x) => x.toLowerCase()).sort();
    check("the title", i.title, now.title);
    check("the state", i.state, now.state);
    check("the priority", i.priority, now.priority);
    check("the labels", sorted(i.labels), sorted(now.labels));
    check("the number of comments", i.comments.length, now.comments);
    check("the milestone", (i.milestone && names.get(i.milestone)) ?? null, now.milestone);
    check("what it is part of", parents.get(i.id) ?? null, now.parent);
    check("the wait for a decision", i.decision_at !== null, now.decision_since !== null);
    check(
      "the number of pull requests",
      new Set(i.refs.filter((r) => r.kind === "pull").map((r) => r.url)).size,
      now.pulls.length,
    );
  }
  if (here.more) out.push(`Only the first ${here.issues.length} were compared.`);
  return out;
}
