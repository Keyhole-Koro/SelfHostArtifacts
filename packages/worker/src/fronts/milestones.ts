/** Blocks name milestones, which are renamed and deleted elsewhere. */
import type { FrontStep, Shape } from "@artifact/shared";
import { type Sql, sql } from "../core/sql.ts";
import type { Work } from "../core/work.ts";
import { isKnownStep } from "./check.ts";
import { countingNow, frontIn, shapeAt } from "./fronts.ts";
import { mergeSteps, stepsBack } from "./steps.ts";
import { adding, decisionsOf, inForce, readFront, rewriting } from "./store.ts";

/** By the name that a milestone had, the one that it gets. */
export type NewNames = ReadonlyMap<string, string>;

/**
 * Milestones of a project get new names, and its front goes on naming them: what belongs into the batch that renames them
 * (STALE). What agents have added by themselves, and what waits, says the new names too, so that the owner can still
 * remove the one and accept the other. An idea that was turned down is remembered by the old name.
 */
export async function renameOnFront(work: Work, project: string, names: NewNames): Promise<Sql[]> {
  if (!names.size) return [];
  const front = frontIn(await readFront(work.db, project));
  const decisions = await decisionsOf(work.db, project);
  const isNamed = (said: Shape | FrontStep[]) => milestonesIn(said).some((name) => names.has(name));
  if (!front || ![front.shape, ...decisions.map(({ steps }) => steps)].some(isNamed)) return [];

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
    if (change.mark && isNamed(change.steps)) statements.push(rewriting({ ...change, steps: renamed(change.steps) }));
    if (change.state === "waits" && change.steps.every(isKnownStep)) {
      const { steps, shape, meet } = mergeSteps(await shapeAt(work, front, change.base), front.shape, change.steps);
      // From now on it is made for the front with the new names, unless it did not fit before either.
      if (!meet.length)
        statements.push(rewriting({ ...change, base: n, steps: renamed(steps), shape: renamed(shape) }));
    }
  }
  return statements;
}

/** Of the milestones that blocks of a shape name, those that are not there any more, each as a row with its `name`. */
export const goneQuery = (project: string, shape: Shape): Sql =>
  sql`select value as name from json_each(${JSON.stringify(milestonesIn(shape))})
    where value not in (select name from issue_milestones where project = ${project})`;

/** The names of milestones in what blocks say, each once. */
function milestonesIn(said: Shape | FrontStep[]): string[] {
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
