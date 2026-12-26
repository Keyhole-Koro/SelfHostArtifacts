import type { FrontStep, Shape } from "@artifact/shared";
import { type AuditAction, audit } from "../core/audit.ts";
import { Refusal } from "../core/refusal.ts";
import { all } from "../core/sql.ts";
import type { Work } from "../core/work.ts";
import { namesInUse } from "../projects/store.ts";
import { checkChange, type Known, knownOf, notOne } from "./check.ts";
import { stepsWithout } from "./ideas.ts";
import { namesLabels } from "./shape.ts";
import { STANDARD_SHAPES, type Standard, standardFor } from "./standard.ts";
import { stepsBack } from "./steps.ts";
import {
  type ChangeRow,
  changeBy,
  type FrontRow,
  keepStandard,
  knownButLabelsQuery,
  knownQuery,
  type Mark,
  type Marks,
  type NewChange,
  readFront,
} from "./store.ts";

/** A project's front as it stands. */
export interface Front extends FrontRow {
  /** The one that it began with. */
  standard: Standard;
  /** The one that it would begin with today, which can be another one. */
  fits: Standard;
  shape: Shape;
}

/** The front of a project by what is kept of it; none while there is nothing in the project. */
export function frontIn(row: FrontRow): Front | undefined {
  const now = standardFor(row);
  const standard = row.standard ?? now;
  return standard && { ...row, standard, fits: now ?? standard, shape: row.shape ?? STANDARD_SHAPES[standard] };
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
  // Whoever has the name wrong must not begin another project with it.
  const names = await namesInUse(work.db);
  const none = names.includes(project)
    ? `There is nothing in the project "${project}" yet.`
    : notOne("project", project, names);
  throw new Refusal(404, "nothing_there", `${none} A project has a front from its first page or issue on.`);
}

export const tell = (work: Work, action: AuditAction, project: string, change: number): Promise<void> =>
  audit(work, action, { type: "project", id: project }, { metadata: { change } });

export type Read = Pick<Work, "db">;

/** The shape that somebody read: the one in force after change `n`. */
export async function shapeAt(work: Read, front: Front, n: number): Promise<Shape> {
  if (n === front.n) return front.shape;
  if (n === 0) return STANDARD_SHAPES[front.standard];
  return (await countedChange(work, front, n)).shape;
}

export async function countedChange(work: Read, front: Front, n: number): Promise<ChangeRow> {
  const change = await changeBy(work.db, front.project, n);
  if (change?.state === "counts") return change;
  const which = change ? `Change ${n} was never in force` : `There is no change ${n}`;
  throw new Refusal(
    400,
    "bad_change",
    `${which}. The front of ${front.project} is at change ${front.n}: read it again (front_read).`,
  );
}

/**
 * What is taken back is a change as well, and what comes out of it has to be right. `earlier`: a shape that was in force
 * once, of which a part comes back. What has become wrong in it since is no reason not to go back.
 */
export async function mustBeRight(work: Work, front: Front, after: Shape, earlier?: Shape): Promise<void> {
  const already = earlier ? [front.shape, earlier] : [front.shape];
  const wrong = checkChange(already, after, await knownIn(work.db, front.project, [...already, after]));
  if (wrong.length) throw new Refusal(400, after.frame.centre ? "bad_front" : "empty_centre", wrong.join("\n"));
}

/** A change that is in force at once, since nobody has to be asked about it. */
export function countingNow(
  { n, counts }: Front,
  change: Pick<NewChange, "steps" | "shape" | "what"> & Partial<Pick<NewChange, "undoes" | "began" | "took_off">>,
): NewChange {
  const now = new Date().toISOString();
  return {
    undoes: null,
    began: null,
    took_off: null,
    ...change,
    state: "counts",
    base: n,
    idea: null,
    mark: null,
    why: null,
    asked: null,
    counts,
    created_at: now,
    decided_at: now,
  };
}

/** The steps that take a change back, what stays as somebody changed it since, and the front as it was before. */
export async function stepsBackFrom(
  work: Read,
  front: Front,
  change: ChangeRow,
): Promise<{ steps: FrontStep[]; stays: string[]; earlier: Shape }> {
  // Moves by hand that are told as one go together.
  const { base } = change.began === null ? change : await countedChange(work, front, change.began);
  const earlier = await shapeAt(work, front, base);
  return { ...stepsBack(earlier, change.shape, front.shape), earlier };
}

/**
 * The mark of what agents have added by themselves, when nothing of it stands there any more and when it does again: by
 * the owner's hand on the site, or by an agent's change, which they asked for or said yes to.
 */
const TURNS: Record<"owner" | "agent", { gone: Mark; back: Mark }> = {
  owner: { gone: "unwanted", back: "new" },
  agent: { gone: "withdrawn", back: "kept" },
};

/** What becomes of the marks of earlier ideas when a change comes into force. */
export function marksAfter(
  ideas: readonly ChangeRow[],
  { before, after, by }: { before: Shape; after: Shape; by: keyof typeof TURNS },
): Marks {
  return ideas.flatMap(({ n, mark, steps }) => {
    if (!mark) return [];
    const [stood, stands] = [before, after].map((shape) => stepsWithout(shape, steps).length > 0);
    return stood === stands ? [] : { n, mark: TURNS[by][stands ? "back" : "gone"] };
  });
}

/** What there is in this project, as far as it takes to check these shapes. */
export const knownIn = async (db: D1Database, project: string, shapes: readonly Shape[]): Promise<Known> =>
  knownOf(await all(db, shapes.some(namesLabels) ? knownQuery(project) : knownButLabelsQuery(project)));
