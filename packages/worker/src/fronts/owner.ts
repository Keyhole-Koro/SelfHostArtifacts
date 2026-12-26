/** What the owner does to the front of a project: on the screen itself, and with what agents propose. */
import type { FrontStep, Shape } from "@artifact/shared";
import { Refusal } from "../core/refusal.ts";
import type { Actor, Work } from "../core/work.ts";
import { checkChange, isKnownStep, type Known } from "./check.ts";
import {
  countedChange,
  countingNow,
  type Front,
  knownIn,
  marksAfter,
  mustBeRight,
  needFront,
  shapeAt,
  stepsBackFrom,
  tell,
} from "./fronts.ts";
import { stepsWithout, takenOff } from "./ideas.ts";
import { differences } from "./shape.ts";
import { STANDARD_SHAPES, type Standard } from "./standard.ts";
import { mergeSteps, stepsBack, takeSteps } from "./steps.ts";
import {
  acceptChange,
  type ChangeRow,
  changeBy,
  changesSince,
  decisionsOf,
  dropMarked,
  explainRefusal,
  insertChange,
  keepMarked,
  type Marks,
  refuseChange,
  reopenChange,
} from "./store.ts";

// --- What agents propose ---

/** What a change that waits would make of the front as it is now. */
export interface Proposal {
  steps: FrontStep[];
  shape: Shape;
}

/**
 * A change that waits, in the front as it is now; `read` is the one that it was made for. None when it does not fit any
 * more, because others changed the same, or took the room or a name that it needs, or because the site is an older
 * version by now.
 */
export function proposed(front: Front, change: ChangeRow, read: Shape, known: Known): Proposal | undefined {
  if (!change.steps.every(isKnownStep)) return undefined;
  const { steps, shape, meet } = mergeSteps(read, front.shape, change.steps);
  return meet.length || checkChange([front.shape], shape, known).length ? undefined : { steps, shape };
}

/** The owner says yes to the change that waits. */
export async function accept(work: Work, project: string, n: number): Promise<void> {
  const change = await changeBy(work.db, project, n);
  if (change?.state !== "waits") throw decided();
  const front = await needFront(work, project);
  const [read, known] = await Promise.all([
    shapeAt(work, front, change.base),
    knownIn(work.db, project, [front.shape, change.shape]),
  ]);
  const idea = proposed(front, change, read, known);
  if (!idea)
    throw new Refusal(
      409,
      "does_not_fit",
      "The front has changed since this idea was made, and it does not fit any more.",
    );
  const marks = await marksOf(work, front, idea.shape, "agent");
  const took_off = takenOff(front.shape, idea.shape);
  const now = new Date().toISOString();
  if (!(await acceptChange(work.db, front, { ...idea, n, took_off }, { marks, now }))) throw changedMeanwhile();
  await tell(work, "front.accept", project, n);
}

/** The owner says no to the change that waits. */
export async function refuse(work: Work, project: string, n: number): Promise<void> {
  if (!(await refuseChange(work.db, { project, n }, new Date().toISOString()))) throw decided();
  await tell(work, "front.refuse", project, n);
}

/** …and why, if they like. Agents read it in the history, and when they try the same again. */
export async function explain(work: Work, project: string, n: number, answer: string): Promise<void> {
  if (!(await explainRefusal(work.db, { project, n }, answer))) throw changedMeanwhile();
}

/** The no to a change was a slip: it waits again, unless another one does by now. */
export async function reopen(work: Work, project: string, n: number): Promise<void> {
  if (!(await reopenChange(work.db, { project, n }))) {
    const still = (await changeBy(work.db, project, n))?.state === "turned_down";
    throw still
      ? new Refusal(409, "another_waits", "Another idea waits by now, and only one can.")
      : changedMeanwhile();
  }
  await tell(work, "front.reopen", project, n);
}

/** What an agent has added by itself can stay. It is not new any more. */
export async function keep(work: Work, project: string, n: number): Promise<void> {
  if (!(await keepMarked(work.db, project, n))) throw decided();
}

/** What the history says of a change, by the front before and after it. */
type Told = (before: Shape, after: Shape) => string;

/**
 * The owner does not want what an agent has added by itself. It goes, wherever it stands by now, and the no is remembered
 * in any case. Gives the number of the new change; none when nothing of it was left.
 */
export async function remove(work: Work, project: string, n: number, what: Told): Promise<number | undefined> {
  const front = await needFront(work, project);
  const change = await countedChange(work, front, n);
  if (!change.mark) throw decided();
  const steps = stepsWithout(front.shape, change.steps);
  if (!steps.length) {
    await dropMarked(work.db, project, n);
    return undefined;
  }
  const shape = takeSteps(front.shape, steps);
  await mustBeRight(work, front, shape);
  // Also when something stands there still that says the same.
  const row = { steps, shape, undoes: n, what: what(front.shape, shape) };
  return putInForce(work, front, row, [{ n, mark: "unwanted" }]);
}

// --- What they change themselves ---

/** What the history says of a deed, by the change that it is about. */
type Says = (change: ChangeRow) => string;

/**
 * Who arranges blocks makes many small changes. Those of which the same is said are told as one, as long as there is no
 * longer break between them.
 */
const BREAK = 30 * 60_000;

/**
 * What the owner moves by hand: `steps` for the shape that they looked at, which change `base` made. Gives the number of
 * the new change; none when nothing had to be done.
 */
export async function arrange(
  work: Work,
  project: string,
  { base, steps: stepsFor, what }: { base: number; steps: (read: Shape) => FrontStep[]; what: Told },
): Promise<number | undefined> {
  const front = await needFront(work, project);
  const read = await shapeAt(work, front, base);
  const { steps, shape, meet } = mergeSteps(read, front.shape, stepsFor(read));
  if (meet.length) throw changedMeanwhile();
  if (!steps.length) return undefined;
  await mustBeRight(work, front, shape);
  const [says, last] = [what(front.shape, shape), await changeBy(work.db, project, front.n)];
  const isOneMore = last && isMove(last, work.actor) && last.what === says;
  const goesOn = isOneMore && Date.now() - Date.parse(last.created_at) < BREAK;
  return putInForce(work, front, { steps, shape, what: says, began: goesOn ? last.began : front.newest + 1 });
}

const isMove = ({ began, author_user }: ChangeRow, by: Actor): boolean =>
  began !== null && by.type === "user" && author_user === by.id;

/** What came of taking something back: the number of the new change, unless nothing was left, and the parts that stay. */
export interface TakenBack {
  n?: number;
  stays: string[];
}

/** Takes one change back, and leaves what was changed again since. */
export async function takeBack(work: Work, project: string, n: number, what: Says): Promise<TakenBack> {
  const front = await needFront(work, project);
  const change = await countedChange(work, front, n);
  const { steps, stays, earlier } = await stepsBackFrom(work, front, change);
  if (!steps.length) return { stays };
  const shape = takeSteps(front.shape, steps);
  await mustBeRight(work, front, shape, earlier);
  // What takes back a move by hand is one too: whoever goes on arranging can take back all of them at once.
  const began = isMove(change, work.actor) ? front.newest + 1 : null;
  return { n: await putInForce(work, front, { steps, shape, undoes: n, began, what: what(change) }), stays };
}

/** Takes back all that this person has moved by hand since change `since`, and nothing of anybody else. */
export async function takeBackMoves(work: Work, project: string, since: number, what: string): Promise<TakenBack> {
  const front = await needFront(work, project);
  const changes = await changesSince(work.db, project, since);
  const shapes = [...changes.map(({ shape }) => shape), await shapeAt(work, front, since)];
  const start = shapes.at(-1)!;
  const changedSince: string[] = [];
  let shape = front.shape;
  for (let i = 0; i < changes.length; i++) {
    if (!isMove(changes[i]!, work.actor)) continue;
    const last = i;
    // Those with nothing of others between them go together.
    while (changes[i + 1] && isMove(changes[i + 1]!, work.actor)) i++;
    const back = stepsBack(shapes[i + 1]!, shapes[last]!, shape);
    shape = takeSteps(shape, back.steps);
    changedSince.push(...back.stays);
  }
  // A block that they moved several times can have come back all the same.
  const stays = differences(start, shape).filter((part) => changedSince.includes(part));
  const { steps } = stepsBack(shape, front.shape, front.shape);
  if (!steps.length) return { stays };
  await mustBeRight(work, front, shape, start);
  return { n: await putInForce(work, front, { steps, shape, what }), stays };
}

/**
 * Makes the front again what it was with change `n`; 0 is the standard one, of which `what` is told nothing. It was right
 * when it was in force; a block that names what is gone since says so. Gives the number of the new change, none when the
 * front is like that already.
 */
export async function goBackTo(
  work: Work,
  project: string,
  n: number,
  what: (change?: ChangeRow) => string,
): Promise<number | undefined> {
  const front = await needFront(work, project);
  const change = n ? await countedChange(work, front, n) : undefined;
  return becomes(work, front, change?.shape ?? STANDARD_SHAPES[front.standard], what(change));
}

/** Puts one of the standard fronts in force, whichever the project began with. Gives what `goBackTo` gives. */
export const switchTo = async (
  work: Work,
  project: string,
  standard: Standard,
  what: string,
): Promise<number | undefined> => becomes(work, await needFront(work, project), STANDARD_SHAPES[standard], what);

/** Gives the number of the new change; none when the front is like that already. */
async function becomes(work: Work, front: Front, shape: Shape, what: string): Promise<number | undefined> {
  const { steps } = stepsBack(shape, front.shape, front.shape);
  return steps.length ? putInForce(work, front, { steps, shape, what }) : undefined;
}

/** Gives the number of the new change. `said`: what they say of earlier ideas with it. */
async function putInForce(
  work: Work,
  front: Front,
  change: Parameters<typeof countingNow>[1],
  said: Marks = [],
): Promise<number> {
  const marks = [...(await marksOf(work, front, change.shape, "owner")), ...said];
  const row = countingNow(front, { ...change, took_off: takenOff(front.shape, change.shape) });
  if (!(await insertChange(work.db, front, row, work.actor, { marks }))) throw changedMeanwhile();
  const n = front.newest + 1;
  await tell(work, "front.change", front.project, n);
  return n;
}

const marksOf = async (work: Work, front: Front, after: Shape, by: "owner" | "agent") =>
  marksAfter(await decisionsOf(work.db, front.project), { before: front.shape, after, by });

const decided = () => new Refusal(409, "decided", "This idea does not wait for an answer any more.");

const changedMeanwhile = () =>
  new Refusal(409, "changed_meanwhile", "The front was changed in the same moment. Look at it again, then try again.");
