/** What agents do to the front of a project. What they read about it is in guide.ts. */
import type { FrontChange, FrontStep, Shape } from "@artifact/shared";
import { Refusal } from "../core/refusal.ts";
import type { Work } from "../core/work.ts";
import { listed } from "./check.ts";
import { type Consent, consentTo, ideaOf, type Past } from "./consent.ts";
import { countedChange, type Front, hostsWith, mustBeRight, needFront, shapeAt, tell } from "./fronts.ts";
import { differences } from "./shape.ts";
import { mergeSteps, partName, stepsBack, takeSteps } from "./steps.ts";
import { type ChangeRow, changesSince, closeChange, decisionsOf, insertChange, wishBy } from "./store.ts";

/** What became of what an agent sent. */
export interface Outcome {
  n: number;
  /** `counts`: it is in force. `waits`: the owner has to say yes. `noted`: nothing was to change. */
  became: "counts" | "waits" | "noted";
  /** Why it waits. */
  because?: string;
  before: Shape;
  after: Shape;
  /** Parts that taking a change back leaves as they are, since somebody changed them again. */
  stays: string[];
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
  const past = pastOf(front, decisions);
  const n = front.newest + 1;
  const outcome = { n, before, after: before, stays: [] };

  const wish = change.wish === undefined ? undefined : await wishBy(work.db, project, change.wish);
  if (change.wish !== undefined && !wish)
    throw new Refusal(
      404,
      "no_wish",
      `No sentence ${change.wish} waits for an answer in ${project}. Read the front again (front_read).`,
    );
  const asked = wish?.text ?? change.asked;

  const now = new Date().toISOString();
  const row = {
    base: front.n,
    steps: [],
    shape: before,
    idea: null,
    mark: null,
    undoes: undo ?? null,
    what: change.what,
    why: change.why ?? null,
    asked: asked || null,
    counts: front.counts,
    created_at: now,
    decided_at: now,
  };
  const along = { hosts: front.hosts, ...(wish ? { wish: wish.id } : {}) };

  if (!change.steps && undo === undefined) {
    const noted = await insertChange(work.db, front, { ...row, state: "looked" }, work.actor, along);
    return noted ? { ...outcome, became: "noted" } : undefined;
  }
  if (undo !== undefined && undo === past.waiting) {
    await closeChange(work.db, { project, n: undo }, { state: "withdrawn", answer: null, now });
    return { ...outcome, n: undo, became: "noted" };
  }

  const { steps, stays } =
    undo === undefined
      ? { steps: await merged(work, front, base, change.steps!), stays: [] }
      : await backFrom(work, front, await countedChange(work, front, undo));
  if (!steps.length)
    throw undo === undefined
      ? new Refusal(409, "nothing_changes", "This changes nothing: the front is like that already.")
      : new Refusal(
          409,
          "changed_since",
          `Nothing is left to take back: all that change ${undo} did was changed again since.`,
        );
  const after = takeSteps(before, steps);
  await mustBeRight(work, front, after);

  // What the owner has not got used to yet, an agent may take away again.
  const stillNew = decisions.some((it) => it.n === undo && it.mark === "new");
  const consent: Consent = stillNew
    ? { counts: "now", marked: false }
    : consentTo({ before, after, asked: !!asked }, past);
  const counts = consent.counts === "now";
  const written = await insertChange(
    work.db,
    front,
    {
      ...row,
      state: counts ? "counts" : "waits",
      steps,
      shape: after,
      idea: asked ? null : ideaOf(before, after),
      mark: counts && consent.marked ? "new" : null,
      decided_at: counts ? now : null,
    },
    work.actor,
    { ...along, hosts: hostsWith(front, after), ...(!counts && consent.instead ? { instead: consent.instead } : {}) },
  );
  if (!written) return undefined;
  await tell(work, counts ? "front.change" : "front.propose", project, n);
  return {
    ...outcome,
    after,
    stays,
    became: counts ? "counts" : "waits",
    ...(counts ? {} : { because: consent.because }),
  };
}

/** What steps that were planned on an older front change in the one that is there now. */
async function merged(work: Work, front: Front, base: number, planned: FrontStep[]): Promise<FrontStep[]> {
  const read = await shapeAt(work, front, base);
  const { steps, meet } = mergeSteps(read, front.shape, planned);
  if (!meet.length) return steps;
  const since = await changesSince(work.db, front.project, base);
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

function pastOf(front: Front, decisions: ChangeRow[]): Past {
  const waiting = decisions.find((change) => change.state === "waits")?.n;
  const added = decisions.find((change) => change.mark === "new" || change.mark === "kept");
  return {
    hosts: front.hosts,
    ...(waiting === undefined ? {} : { waiting }),
    ...(added ? { added: { at: added.created_at, marked: added.mark === "new" } } : {}),
    turnedDown: decisions
      .filter((change) => change.idea && (change.state === "turned_down" || change.mark === "unwanted"))
      .map(({ n, idea, answer }) => ({ n, idea: idea!, ...(answer ? { answer } : {}) })),
  };
}

/** The steps that take a change back. */
const backFrom = async (work: Work, front: Front, { base, shape }: ChangeRow) =>
  stepsBack(await shapeAt(work, front, base), shape, front.shape);
