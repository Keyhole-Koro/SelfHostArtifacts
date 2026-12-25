import type { IssueListResponse } from "@artifact/shared";
import type { Converted } from "./convert.ts";

/** What the site says of the issues that are not here as they are at Linear. */
export interface Told {
  /** Issues changed here since the last time, left as they are. */
  kept: string[];
  /** Issues that stay in the state to which a pull request has moved them here. */
  moved: string[];
  /** Keys that another issue has here already: those there did not come. */
  taken: string[];
  /** Issues that are here under another key, and stay there. */
  elsewhere: { key: string; here: string }[];
}

/** Those that are in another project here, where they are left as they were. */
export const inOthers = (key: string, { elsewhere }: Told): Told["elsewhere"] =>
  elsewhere.filter(({ here }) => !here.startsWith(`${key}-`));

/** Compares what was sent with what the site has now. */
export function differences(c: Converted, key: string, told: Told, here: IssueListResponse): string[] {
  const out: string[] = [];
  const by = new Map(here.issues.map((i) => [i.key, i]));
  const names = new Map(c.milestones.map((m) => [m.id, m.name]));
  const elsewhere = new Map(told.elsewhere.map((one) => [one.key, one.here]));
  const keyHere = (number: number) => elsewhere.get(`${key}-${number}`) ?? `${key}-${number}`;
  const keys = new Map(c.issues.map((i) => [i.id, keyHere(i.number)]));
  const parents = new Map(c.relations.parents.map((p) => [p.child, keys.get(p.parent)]));
  const left = new Set([...told.kept, ...told.taken, ...inOthers(key, told).map((one) => one.here)]);
  for (const i of c.issues) {
    const k = keyHere(i.number);
    if (left.has(k)) continue;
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
    if (!told.moved.includes(k)) {
      check("the state", i.state, now.state);
      check("the wait for a decision", i.decision_at !== null, now.decision_since !== null);
    }
    check("the priority", i.priority, now.priority);
    check("the labels", sorted(i.labels), sorted(now.labels));
    check("the number of comments", i.comments.length, now.comments);
    check("the milestone", (i.milestone && names.get(i.milestone)) ?? null, now.milestone);
    check("what it is part of", parents.get(i.id) ?? null, now.parent);
    // GitHub may have told of more of them here since.
    const pulls = new Set(i.refs.filter((r) => r.kind === "pull").map((r) => r.url)).size;
    check("the number of pull requests", pulls, Math.min(pulls, now.pulls.length));
  }
  if (here.more) out.push(`Only the first ${here.issues.length} were compared.`);
  return out;
}
