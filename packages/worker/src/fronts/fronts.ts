import type { FrontChange, FrontStep, Shape } from "@artifact/shared";
import { audit } from "../core/audit.ts";
import { Refusal } from "../core/refusal.ts";
import { allOf, sql } from "../core/sql.ts";
import type { Work } from "../core/work.ts";
import { checkChange, type Known, listed } from "./check.ts";
import { type Consent, consentTo, ideaOf, type Past } from "./consent.ts";
import { blocksOf, differences, linksOf, placeOf } from "./shape.ts";
import { STANDARD_SHAPES, type Standard, standardFor } from "./standard.ts";
import { mergeSteps, partName, stepsBack, takeSteps } from "./steps.ts";
import {
  acceptChange,
  type ChangeRow,
  changeBy,
  changesSince,
  closeChange,
  decisionsOf,
  type FrontRow,
  insertChange,
  keepStandard,
  type NewChange,
  readFront,
  reopenChange,
  wishBy,
} from "./store.ts";

/** A project's front as it stands. */
export interface Front extends FrontRow {
  standard: Standard;
  shape: Shape;
}

/** The front of a project by what is kept of it; none while there is nothing in the project. */
export function frontIn(row: FrontRow): Front | undefined {
  const standard = row.standard ?? standardFor(row.counts);
  return standard && { ...row, standard, shape: row.shape ?? STANDARD_SHAPES[standard] };
}

/** The front of a project. The first time it is asked for, its standard front is chosen. */
export async function frontOf(work: Work, project: string): Promise<Front | undefined> {
  const row = await readFront(work.db, project);
  const front = frontIn(row);
  if (front && !row.standard) await keepStandard(work.db, project, front.standard);
  return front;
}

export async function needFront(work: Work, project: string): Promise<Front> {
  const front = await frontOf(work, project);
  if (front) return front;
  throw new Refusal(
    404,
    "nothing_there",
    `There is nothing in the project "${project}" yet, so it has no front. Publish a page in it, or start its issues, first.`,
  );
}

// --- What agents do ---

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

// --- What the owner does ---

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

// --- What both need ---

const tell = (work: Work, action: string, project: string, change: number): Promise<void> =>
  audit(work, action, { type: "project", id: project }, { metadata: { change } });

type Read = Pick<Work, "db">;

/** The shape that somebody read: the one in force after change `n`. */
export async function shapeAt(work: Read, front: Front, n: number): Promise<Shape> {
  if (n === front.n) return front.shape;
  if (n === 0) return STANDARD_SHAPES[front.standard];
  return (await countedChange(work, front, n)).shape;
}

async function countedChange(work: Read, front: Front, n: number): Promise<ChangeRow> {
  const change = await changeBy(work.db, front.project, n);
  if (change?.state === "counts") return change;
  const which = change ? `Change ${n} was never in force` : `There is no change ${n}`;
  throw new Refusal(
    400,
    "bad_change",
    `${which}. The front of ${front.project} is at change ${front.n}: read it again (front_read).`,
  );
}

/** The steps that take a change back. */
const backFrom = async (work: Read, front: Front, { base, shape }: ChangeRow) =>
  stepsBack(await shapeAt(work, front, base), shape, front.shape);

const hostsWith = (front: Front, after: Shape): string[] => [
  ...new Set([...front.hosts, ...linksOf(after).map((link) => link.host)]),
];

async function mustBeRight(work: Work, front: Front, after: Shape): Promise<void> {
  const wrong = checkChange(front.shape, after, await knownIn(work.db, front.project));
  if (wrong.length) throw new Refusal(400, "bad_front", wrong.join("\n"));
}

/** What a shape of this project can name. */
export async function knownIn(db: D1Database, project: string): Promise<Known> {
  const names = await allOf<{ name: string }[]>(db, [
    sql`select name from issue_milestones where project = ${project}`,
    sql`select distinct l.label as name from issue_labels l join issues i on i.id = l.issue_id
      where i.project = ${project} and i.deleted_at is null`,
    sql`select distinct l.label as name from labels l join artifacts a on a.id = l.artifact_id
      where a.project = ${project} and a.deleted_at is null`,
    sql`select id as name from artifacts where project = ${project} and deleted_at is null`,
  ]);
  const [milestones, issues, pages, ids] = names.map((rows) => rows.map((row) => row.name)) as [
    string[],
    string[],
    string[],
    string[],
  ];
  const there = new Set(ids);
  return { milestones, labels: { issues, pages }, hasPage: (id) => there.has(id) };
}
