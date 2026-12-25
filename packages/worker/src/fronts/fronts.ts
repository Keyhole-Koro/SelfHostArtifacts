import type { Shape } from "@artifact/shared";
import { audit } from "../core/audit.ts";
import { Refusal } from "../core/refusal.ts";
import { allOf, sql } from "../core/sql.ts";
import type { Work } from "../core/work.ts";
import { checkChange, type Known } from "./check.ts";
import { linksOf } from "./shape.ts";
import { STANDARD_SHAPES, type Standard, standardFor } from "./standard.ts";
import { type ChangeRow, changeBy, type FrontRow, keepStandard, readFront } from "./store.ts";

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

export const tell = (work: Work, action: string, project: string, change: number): Promise<void> =>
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

export const hostsWith = (front: Front, after: Shape): string[] => [
  ...new Set([...front.hosts, ...linksOf(after).map((link) => link.host)]),
];

export async function mustBeRight(work: Work, front: Front, after: Shape): Promise<void> {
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
