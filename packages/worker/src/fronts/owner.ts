/** What the owner does to the front of a project: on the screen itself, and with what agents propose. */
import type { FrontStep, Shape } from "@artifact/shared";
import { Refusal } from "../core/refusal.ts";
import type { Work } from "../core/work.ts";
import { countedChange, type Front, hostsWith, mustBeRight, needFront, type Read, shapeAt, tell } from "./fronts.ts";
import { blocksOf, placeOf } from "./shape.ts";
import { STANDARD_SHAPES } from "./standard.ts";
import { mergeSteps, stepsBack, takeSteps } from "./steps.ts";
import {
  acceptChange,
  type ChangeRow,
  changeBy,
  closeChange,
  insertChange,
  type NewChange,
  reopenChange,
} from "./store.ts";

/** The front as a change that waits would make it. None when it does not fit any more, because others changed the same since. */
export async function proposed(
  work: Read,
  front: Front,
  change: ChangeRow,
): Promise<{ steps: FrontStep[]; shape: Shape } | undefined> {
  const { meet, ...idea } = mergeSteps(await shapeAt(work, front, change.base), front.shape, change.steps);
  return meet.length ? undefined : idea;
}

/** Yes or no to the change that waits. */
export async function decide(
  work: Work,
  project: string,
  n: number,
  { yes, answer }: { yes: boolean; answer: string | null },
): Promise<void> {
  const change = await changeBy(work.db, project, n);
  if (change?.state !== "waits") throw new Refusal(409, "decided", "This idea does not wait for an answer any more.");
  const now = new Date().toISOString();
  if (yes) {
    const front = await needFront(work, project);
    const idea = await proposed(work, front, change);
    if (!idea)
      throw new Refusal(
        409,
        "does_not_fit",
        "The front has changed since this idea was made, and it does not fit any more.",
      );
    await mustBeRight(work, front, idea.shape);
    const accepted = await acceptChange(
      work.db,
      front,
      { ...change, ...idea },
      { hosts: hostsWith(front, idea.shape), answer, now },
    );
    if (!accepted) throw changedMeanwhile();
  } else {
    await closeChange(work.db, change, { state: "turned_down", answer, now });
  }
  await tell(work, yes ? "front.accept" : "front.refuse", project, n);
}

/** The no to a change was a slip: it waits again, unless another one does by now. */
export async function reopen(work: Work, project: string, n: number): Promise<void> {
  if (!(await reopenChange(work.db, { project, n }))) throw changedMeanwhile();
  await tell(work, "front.reopen", project, n);
}

/** What the owner changes by hand: `steps` for the shape that they looked at, which change `base` made. */
export async function arrange(
  work: Work,
  project: string,
  { base, steps: stepsFor, what }: { base: number; steps: (read: Shape) => FrontStep[]; what: string },
): Promise<Front> {
  const front = await needFront(work, project);
  const read = await shapeAt(work, front, base);
  const { steps, shape, meet } = mergeSteps(read, front.shape, stepsFor(read));
  if (meet.length) throw changedMeanwhile();
  if (!steps.length) return front;
  await mustBeRight(work, front, shape);
  return putInForce(work, front, { steps, shape, undoes: null, what });
}

/**
 * Takes one change back, except for what was changed again since. An idea that is still marked as new does not come again,
 * and goes wherever it stands by now: `unwanted` is what the owner says to it. `what` is for the history.
 *
 * Gives the number of the new change; none when nothing was left to take back.
 */
export async function takeBack(
  work: Work,
  project: string,
  n: number,
  { what, unwanted }: { what: (change: ChangeRow) => string; unwanted?: string | null },
): Promise<number | undefined> {
  const front = await needFront(work, project);
  const change = await countedChange(work, front, n);
  const before = await shapeAt(work, front, change.base);
  const { steps } = stepsBack(before, change.shape, front.shape);
  if (unwanted !== undefined) {
    const added = blocksOf(change.shape).filter(
      ({ block }) => !placeOf(before, block.id) && placeOf(front.shape, block.id),
    );
    const gone = steps.flatMap((step) => ("take_out" in step ? [step.take_out] : []));
    steps.push(...added.filter(({ block }) => !gone.includes(block.id)).map(({ block }) => ({ take_out: block.id })));
  }
  if (!steps.length) return undefined;
  const back = { steps, shape: takeSteps(front.shape, steps), undoes: n, what: what(change) };
  return (await putInForce(work, front, back, unwanted)).n;
}

/**
 * Makes the front again what it was with change `n`; 0 is the standard one, of which `what` is told nothing. Gives the
 * number of the new change; none when the front is like that already.
 */
export async function goBackTo(
  work: Work,
  project: string,
  n: number,
  what: (change?: ChangeRow) => string,
): Promise<number | undefined> {
  const front = await needFront(work, project);
  const change = n ? await countedChange(work, front, n) : undefined;
  const { steps } = stepsBack(change?.shape ?? STANDARD_SHAPES[front.standard], front.shape, front.shape);
  if (!steps.length) return undefined;
  const shape = takeSteps(front.shape, steps);
  return (await putInForce(work, front, { steps, shape, undoes: null, what: what(change) })).n;
}

async function putInForce(
  work: Work,
  front: Front,
  change: Pick<NewChange, "steps" | "shape" | "undoes" | "what">,
  unwanted?: string | null,
): Promise<Front> {
  const now = new Date().toISOString();
  const hosts = hostsWith(front, change.shape);
  const row = {
    ...change,
    state: "counts" as const,
    base: front.n,
    idea: null,
    mark: null,
    why: null,
    asked: null,
    counts: front.counts,
    created_at: now,
    decided_at: now,
  };
  const along = { hosts, ...(unwanted === undefined ? {} : { unwanted }) };
  if (!(await insertChange(work.db, front, row, work.actor, along))) throw changedMeanwhile();
  const n = front.newest + 1;
  await tell(work, "front.change", front.project, n);
  return { ...front, n, newest: n, shape: change.shape, hosts };
}

const changedMeanwhile = () =>
  new Refusal(409, "changed_meanwhile", "The front was changed in the same moment. Look at it again, then try again.");
