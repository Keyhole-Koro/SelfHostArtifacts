/** What agents do to the front of a project. What they read about it is in guide.ts. */
import type { FrontChange, FrontStep, Shape } from "@artifact/shared";
import { Refusal } from "../core/refusal.ts";
import type { Work } from "../core/work.ts";
import { listed } from "./check.ts";
import { type Consent, consentTo, type Past } from "./consent.ts";
import {
  countedChange,
  type Front,
  marksAfter,
  mustBeRight,
  needFront,
  shapeAt,
  stepsBackFrom,
  tell,
} from "./fronts.ts";
import { ideaOf, stepsWithout, takenOff } from "./ideas.ts";
import { differences } from "./shape.ts";
import { mergeSteps, partName, takeSteps } from "./steps.ts";
import {
  type ChangeRow,
  changesSince,
  decisionsOf,
  insertChange,
  type WishRow,
  wishBy,
  withdrawChange,
} from "./store.ts";

/** What became of what an agent sent. */
export interface Outcome {
  n: number;
  /** The change that is in force afterwards. */
  base: number;
  /**
   * `counts`: it is in force. `waits`: the owner has to say yes. `withdrawn`: it waited, and was taken back. `noted`:
   * nothing was to change.
   */
  became: "counts" | "waits" | "withdrawn" | "noted";
  /** It is in force without anybody having asked for it, so it stands there as something new. */
  marked?: boolean;
  /** Why it waits. */
  because?: string;
  before: Shape;
  after: Shape;
  /** Parts that taking a change back leaves as they are, since somebody changed them again. */
  stays: string[];
  /** The idea of an agent that waited until now, and that this one takes the place of. */
  withdrew?: ChangeRow;
}

/** Somebody else can change the front in the same moment: how often it is tried again on what they left. */
const TRIES = 4;

/** An agent changes the front of a project, takes a change of it back, or says that nothing needs to change. */
export async function changeFront(work: Work, change: FrontChange): Promise<Outcome> {
  for (let n = 0; n < TRIES; n++) {
    const done = await tryChange(work, change);
    if (done) return done;
  }
  throw new Refusal(
    409,
    "busy",
    "This front is being changed all the time. Read it again (front_read), then try again.",
  );
}

async function tryChange(work: Work, change: FrontChange): Promise<Outcome | undefined> {
  const { project, base, undo } = change;
  const front = await needFront(work, project);
  const before = front.shape;
  const decisions = await decisionsOf(work.db, project);
  const waiting = decisions.find(({ state }) => state === "waits");
  const wish = change.wish === undefined ? undefined : await needWish(work, project, change.wish);
  const asked = wish?.text ?? change.asked;
  const now = new Date().toISOString();

  const outcome: Outcome = {
    n: front.newest + 1,
    base: front.n,
    became: "noted",
    before,
    after: before,
    stays: [],
  };
  const row = {
    state: "looked" as const,
    base: front.n,
    steps: [],
    shape: before,
    idea: null,
    took_off: null,
    mark: null,
    undoes: undo ?? null,
    began: null,
    what: change.what,
    why: change.why ?? null,
    asked: asked ?? null,
    counts: front.counts,
    created_at: now,
    decided_at: now,
  };

  if (undo !== undefined && undo === waiting?.n) {
    const withdrawn = await withdrawChange(work.db, waiting, { wish: wish?.id, now });
    return withdrawn ? { ...outcome, n: undo, became: "withdrawn" } : undefined;
  }
  if (undo === undefined && !change.steps) {
    const noted = await insertChange(work.db, front, row, work.actor, { wish: wish?.id });
    return noted ? outcome : undefined;
  }

  const undone = undo === undefined ? undefined : await countedChange(work, front, undo);
  const { steps, stays, earlier } = undone
    ? await takenBack(work, front, undone)
    : await merged(work, front, base, change.steps!);
  if (!steps.length) throw undone ? nothingLeft(undone) : nothingChanges(change);
  const after = takeSteps(before, steps);
  await mustBeRight(work, front, after, earlier);

  // What is still new to the owner, an agent may take away again by itself.
  const consent: Consent =
    undone?.mark === "new"
      ? { counts: "now", marked: false }
      : consentTo({ before, after, whose: wish ? "wrote" : asked ? "asked" : "agent" }, pastOf(decisions));
  const counts = consent.counts === "now";
  const marked = counts && consent.marked;
  const instead = counts ? undefined : consent.instead;
  const written = await insertChange(
    work.db,
    front,
    {
      ...row,
      state: counts ? "counts" : "waits",
      steps,
      shape: after,
      idea: counts && !marked ? null : ideaOf(before, after),
      took_off: counts ? takenOff(before, after) : null,
      mark: marked ? "new" : null,
      decided_at: counts ? now : null,
    },
    work.actor,
    {
      marks: counts ? marksAfter(decisions, { before, after, by: "agent" }) : [],
      waiting: waiting?.n ?? null,
      instead,
      wish: wish?.id,
    },
  );
  if (!written) return undefined;
  await tell(work, counts ? "front.change" : "front.propose", project, outcome.n);
  return {
    ...outcome,
    after,
    stays,
    ...(counts ? { became: "counts", base: outcome.n, marked } : { became: "waits", because: consent.because }),
    ...(instead && waiting ? { withdrew: waiting } : {}),
  };
}

const nothingChanges = ({ wish }: FrontChange) =>
  new Refusal(
    409,
    "nothing_changes",
    `This changes nothing: the front is like that already.${wish ? " To answer the wish with that, send it without steps." : ""}`,
  );

const nothingLeft = ({ n }: ChangeRow) =>
  new Refusal(409, "changed_since", `Nothing is left to take back: all that change ${n} did was changed again since.`);

async function needWish(work: Work, project: string, id: number): Promise<WishRow> {
  const wish = await wishBy(work.db, project, id);
  if (wish) return wish;
  throw new Refusal(
    404,
    "no_wish",
    `No sentence ${id} waits for an answer in ${project}. Read the front again (front_read).`,
  );
}

interface Planned {
  /** For the front that is there now. */
  steps: FrontStep[];
  stays: string[];
  /** The shape of which a part comes back. */
  earlier?: Shape;
}

/** What takes a change back. An addition that is still new to the owner goes from wherever it stands by now. */
const takenBack = async (work: Work, front: Front, change: ChangeRow): Promise<Planned> =>
  change.mark === "new"
    ? { steps: stepsWithout(front.shape, change.steps), stays: [] }
    : stepsBackFrom(work, front, change);

/** Among how many changes it is looked for who has changed something since an agent read the front. */
const MOST_NAMED = 100;

/** What steps that were planned on an older front change in the one that is there now. */
async function merged(work: Work, front: Front, base: number, planned: FrontStep[]): Promise<Planned> {
  const read = await shapeAt(work, front, base);
  const { steps, meet } = mergeSteps(read, front.shape, planned);
  if (!meet.length) return { steps, stays: [] };
  const since = await changesSince(work.db, front.project, base, MOST_NAMED);
  const changed = meet.map((part) => {
    const by = since.find(({ shape }, i) => differences(since[i + 1]?.shape ?? read, shape).includes(part));
    return partName(part) + (by ? ` (change ${by.n}, by ${by.author_name}: "${by.what}")` : "");
  });
  throw new Refusal(
    409,
    "changed_meanwhile",
    `Since you read this front, somebody else changed ${listed(changed)}. Read it again (front_read), then decide.`,
  );
}

/** What the front has seen, from what was decided about it so far. */
function pastOf(decisions: readonly ChangeRow[]): Past {
  const waiting = decisions.find(({ state }) => state === "waits");
  const added = decisions.find(({ mark }) => mark);
  return {
    ...(waiting ? { waiting: { n: waiting.n, asked: !!waiting.asked } } : {}),
    ...(added ? { added: { at: added.created_at, marked: added.mark === "new" } } : {}),
    turnedDown: decisions
      .filter(({ idea, state, mark }) => idea && (state === "turned_down" || mark === "unwanted"))
      .map(({ n, idea, answer }) => ({ n, idea: idea!, ...(answer ? { answer } : {}) })),
    takenOff: decisions.flatMap(({ n, took_off }) => (took_off ? [{ n, idea: took_off }] : [])),
  };
}
