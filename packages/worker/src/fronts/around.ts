import type { FrontKind } from "@artifact/shared";
import type { Context } from "hono";
import { isOwner } from "../access/access.ts";
import type { AppEnv } from "../core/app.ts";
import { allOf, type Sql, sql } from "../core/sql.ts";
import { type RailRow, railProjects, railQuery } from "../projects/rail.ts";
import type { RailProject } from "../ui/frame.ts";
import { type Screen, screenOf } from "../ui/screen.ts";
import { type KnownRow, knownOf } from "./check.ts";
import { type Front, frontIn } from "./fronts.ts";
import { type Look, rowsOf } from "./kinds.ts";
import { type Proposal, proposed } from "./owner.ts";
import { type PulseRow, pulseOf, pulseQuery } from "./pulse.ts";
import { type Spot, spotIn } from "./spot.ts";
import { STANDARD_SHAPES } from "./standard.ts";
import {
  baseQuery,
  type ChangeRow,
  changeOf,
  changeQuery,
  frontOfRow,
  frontQuery,
  keepStandard,
  knownQuery,
  movesQuery,
  openChangesQuery,
  openWishesQuery,
  type StoredChange,
  type StoredFront,
  type WishRow,
} from "./store.ts";

/** How many of each kind the reader sees in the project. */
export type HowMany = Record<FrontKind, number>;
type Moves = { moves: number };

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
  /** For the owner: what that change would make of the front, if it waits and still fits. */
  idea: Proposal | undefined;
  /** While they arrange: how many blocks they have moved. */
  moves: number;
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
  const ifNamed = (n: number | undefined, query: (project: string, n: number) => Sql) =>
    n === undefined ? NOTHING : forOwner(query(name, n));

  const [[pulse], rail, [stored], [there], open, wishes, [change], [base], known, [moved]] = await allOf<
    [PulseRow, RailRow, StoredFront, HowMany, StoredChange, WishRow, StoredChange, StoredChange, KnownRow, Moves]
  >(work.db, [
    // First: what changes from here on is noticed the next time.
    pulseQuery(work, name),
    railQuery(work),
    frontQuery(name),
    sql`select (select count(*) from issues i where ${rowsOf("issues", everything)}) as issues,
      (select count(*) from artifacts a where ${rowsOf("pages", everything)}) as pages`,
    forOwner(openChangesQuery(name)),
    forOwner(openWishesQuery(name)),
    ifNamed(spot.idea ?? spot.look, changeQuery),
    ifNamed(spot.idea, baseQuery),
    ifNamed(spot.idea, knownQuery),
    ifNamed(spot.arrange, (project, since) => movesQuery(project, since, screen.viewer.userId)),
  ]);
  const projects = railProjects(rail);
  const project = projects.find((it) => it.name === name);
  if (!project) return undefined;

  const row = frontOfRow(name, stored!);
  const front = frontIn(row);
  const named = change && changeOf(change);
  const read = base ? changeOf(base).shape : front && STANDARD_SHAPES[front.standard];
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
    named,
    idea:
      spot.idea && named?.state === "waits" && front && read ? proposed(front, named, read, knownOf(known)) : undefined,
    moves: moved?.moves ?? 0,
    wishes,
    pulse: pulseOf(screen.viewer, pulse),
  };
  // From the first time that the owner opens it, a project keeps the front that it has.
  if (owner && front && !row.standard) work.later("front", () => keepStandard(work.db, name, front.standard));
  return it;
}
