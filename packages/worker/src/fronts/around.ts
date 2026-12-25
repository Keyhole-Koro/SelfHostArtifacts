import type { FrontKind } from "@artifact/shared";
import type { Context } from "hono";
import { isOwner } from "../access/access.ts";
import type { AppEnv } from "../core/app.ts";
import { allOf, type Sql, sql } from "../core/sql.ts";
import type { Work } from "../core/work.ts";
import { type RailRow, railProjects, railQuery } from "../projects/rail.ts";
import type { RailProject } from "../ui/frame.ts";
import { type Screen, screenOf } from "../ui/screen.ts";
import { type Front, frontIn } from "./fronts.ts";
import { type Look, rowsOf } from "./kinds.ts";
import { type PulseRow, pulseOf, pulseQuery } from "./pulse.ts";
import { type Spot, spotIn } from "./spot.ts";
import {
  type ChangeRow,
  changeOf,
  changeQuery,
  frontOfRow,
  frontQuery,
  keepStandard,
  openChangesQuery,
  openWishesQuery,
  type StoredChange,
  type StoredFront,
  seeMarked,
  type WishRow,
} from "./store.ts";

/** How many of each kind the reader sees in the project. */
export type HowMany = Record<FrontKind, number>;

/** What every screen of a project needs to know. */
export interface Around {
  screen: Screen;
  spot: Spot;
  look: Look;
  project: RailProject;
  projects: RailProject[];
  there: HowMany;
  /** None while there is nothing in the project. */
  front: Front | undefined;
  /** They may change the front: the owner, signed in with a passkey. They are also who can answer. */
  mayChange: boolean;
  /** For the owner: the change that waits for a yes or no, and those that are still marked as new. */
  open: ChangeRow[];
  /** For the owner: the change that the address names. */
  named: ChangeRow | undefined;
  /** For the owner: what they wrote for the next agent. */
  wishes: WishRow[];
  /** By which the screen notices that something is new. */
  pulse: string;
}

const NOTHING = sql`select null where false`;

/** All of it in one round trip. Undefined: there is no such project, or they do not see it. */
export async function around(c: Context<AppEnv>, name: string): Promise<Around | undefined> {
  const { work } = c.var;
  const owner = isOwner(work.actor);
  const forOwner = (query: Sql) => (owner ? query : NOTHING);
  const screen = screenOf(c);
  const spot = spotIn(screen.url);
  const look = { reader: work, project: name, picked: spot.picked };
  const everything = { ...look, picked: {} };
  const asked = spot.idea ?? spot.look;

  const [[pulse], rail, [stored], [there], open, [named], wishes] = await allOf<
    [PulseRow[], RailRow[], StoredFront[], HowMany[], StoredChange[], StoredChange[], WishRow[]]
  >(work.db, [
    // First: what changes from here on is noticed the next time.
    pulseQuery(work, name),
    railQuery(work),
    frontQuery(name),
    sql`select (select count(*) from issues i where ${rowsOf("issues", everything)}) as issues,
      (select count(*) from artifacts a where ${rowsOf("pages", everything)}) as pages`,
    forOwner(openChangesQuery(name)),
    asked === undefined ? NOTHING : forOwner(changeQuery(name, asked)),
    forOwner(openWishesQuery(name)),
  ]);
  const projects = railProjects(rail);
  const project = projects.find((it) => it.name === name);
  if (!project) return undefined;

  const row = frontOfRow(name, stored!);
  const front = frontIn(row);
  const it = {
    screen,
    spot,
    look,
    project,
    projects,
    there: there!,
    front,
    mayChange: owner && screen.viewer.sessionKind === "full",
    open: open.map(changeOf),
    named: named && changeOf(named),
    wishes,
    pulse: pulseOf(screen.viewer, pulse),
  };
  if (owner && front) opened(work, front, !row.standard, it.open);
  return it;
}

/** The owner opened it: from now on it keeps the front that it has, and what is new in it is new for a day less. */
function opened(work: Work, { project, standard }: Front, first: boolean, open: ChangeRow[]): void {
  if (first) work.later("front", () => keepStandard(work.db, project, standard));
  if (open.some(({ mark }) => mark === "new"))
    work.later("front", () => seeMarked(work.db, project, new Date().toISOString().slice(0, 10)));
}
