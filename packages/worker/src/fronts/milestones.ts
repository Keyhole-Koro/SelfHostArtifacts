/** Blocks name milestones, which are renamed and deleted elsewhere. */
import type { FrontBlock, Shape } from "@rolltop/shared";
import { type Sql, sql } from "../core/sql.ts";
import type { Work } from "../core/work.ts";
import { isKnownStep } from "./check.ts";
import { countingNow, frontIn, shapeAt } from "./fronts.ts";
import { mergeSteps, stepsBack } from "./steps.ts";
import { adding, type ChangeRow, decisionsOf, inForce, readFront, rewriting } from "./store.ts";

/** By the name that a milestone had, the one that it gets. */
export type NewNames = ReadonlyMap<string, string>;

/**
 * Milestones of a project get new names, and its front goes on naming them: what belongs into the batch that renames them
 * (STALE). Ideas say the new names too, so that the owner can still accept what waits and remove what was added, and what
 * they did not want does not come again under another name.
 */
export async function renameOnFront(work: Work, project: string, names: NewNames): Promise<Sql[]> {
  const front = names.size ? frontIn(await readFront(work.db, project)) : undefined;
  if (!front) return [];
  const decisions = await decisionsOf(work.db, project);
  const isNamed = (said: unknown) => milestonesIn(said).some((name) => names.has(name));
  const isNamedBy = ({ steps, idea, took_off }: ChangeRow) => isNamed([steps, idea, took_off]);
  // Somebody can begin to name one in this moment.
  if (!isNamed(front.shape) && !decisions.some(isNamedBy)) return [inForce(front, front)];

  const renamed = <T>(said: T): T => withNames(said, names);
  const shape = renamed(front.shape);
  const { steps } = stepsBack(shape, front.shape, front.shape);
  const n = steps.length ? front.newest + 1 : front.n;
  const here = [...names].filter(([was]) => milestonesIn(front.shape).includes(was));
  const what = here.map(([was, is]) => `${was} → ${is}`).join(", ");
  const statements = steps.length
    ? adding(front, countingNow(front, { steps, shape, what }), work.actor)
    : [inForce(front, front)];

  for (const change of decisions) {
    // What waits was made for a front that says the old names, also when it says none itself.
    if (change.state !== "waits" && !isNamedBy(change)) continue;
    let says = {
      ...change,
      steps: renamed(change.steps),
      idea: renamed(change.idea),
      took_off: renamed(change.took_off),
    };
    if (change.state === "waits" && change.steps.every(isKnownStep)) {
      const { steps, shape, meet } = mergeSteps(await shapeAt(work, front, change.base), front.shape, change.steps);
      // From now on it is made for the front with the new names, unless it did not fit before either.
      if (!meet.length) says = { ...says, base: n, steps: renamed(steps), shape: renamed(shape) };
    }
    statements.push(rewriting(says));
  }
  return statements;
}

/** Of the milestones that a block names, or one of a shape, those that are not there any more, each as a row with its `name`. */
export const goneQuery = (project: string, named: Shape | FrontBlock): Sql<{ name: string }> =>
  sql`select value as name from json_each(${JSON.stringify(milestonesIn(named))})
    where value not in (select name from issue_milestones where project = ${project})`;

/** The names of milestones in what blocks say, each once. */
function milestonesIn(said: unknown): string[] {
  const names = new Set<string>();
  JSON.stringify(said, (word, value) => {
    if (word === "milestone") for (const name of [value].flat()) names.add(name);
    return value;
  });
  return [...names];
}

/** What blocks say, with the new names: in their `where`, and as their own name when that was the milestone's. */
function withNames<T>(said: T, names: NewNames): T {
  const renamed = (name: string) => names.get(name) ?? name;
  return JSON.parse(JSON.stringify(said), (_, it) => {
    const milestone = it?.where?.milestone;
    if (!milestone) return it;
    const own = ["title", "label"].filter((word) => [milestone].flat().includes(it[word]));
    return {
      ...it,
      ...Object.fromEntries(own.map((word) => [word, renamed(it[word])])),
      where: { ...it.where, milestone: Array.isArray(milestone) ? milestone.map(renamed) : renamed(milestone) },
    };
  });
}
