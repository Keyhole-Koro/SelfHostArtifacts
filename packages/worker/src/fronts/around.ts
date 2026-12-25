import type { FrontKind } from "@artifact/shared";
import type { Context } from "hono";
import { isOwner } from "../access/access.ts";
import type { AppEnv } from "../core/app.ts";
import { allOf, type Sql, sql } from "../core/sql.ts";
import type { Work } from "../core/work.ts";
import { isSameName } from "../projects/projects.ts";
import { type RailRow, railProjects, railQuery } from "../projects/rail.ts";
import { projectAddress, type RailProject } from "../ui/frame.ts";
import { type Screen, screenOf } from "../ui/screen.ts";
import { type Front, frontIn } from "./fronts.ts";
import { type Look, rowsOf } from "./kinds.ts";
import { type CountRow, countQuery } from "./lists/counts.ts";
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
import { pickedFor } from "./waiting.ts";

/** How many pages the reader sees in the project, and how many open issues. */
export type HowMany = Record<FrontKind, number>;

/** What every screen of a project needs to know. */
export interface Around {
  screen: Screen;
  spot: Spot;
  look: Look;
  project: RailProject;
  projects: RailProject[];
  there: HowMany;
  /** Issues can be filed in it. */
  keepsIssues: boolean;
  /** For the full list of a kind: how many rows it has. */
  counted: CountRow[];
  /** None while there is nothing in the project for whoever looks. */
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

/**
 * All of it in one round trip, for the top of a project or for the full `list` of a kind; or what to answer when they see
 * no project of this name.
 */
export async function around(c: Context<AppEnv>, name: string, list?: FrontKind): Promise<Around | Response> {
  const { work } = c.var;
  const owner = isOwner(work.actor);
  const forOwner = (query: Sql) => (owner ? query : NOTHING);
  const screen = screenOf(c);
  const spot = spotIn(screen.url);
  const look: Look = { reader: work, project: name, picked: pickedFor(work.actor, spot.picked) };
  const asked = spot.idea ?? spot.look;

  const [[pulse], rail, [stored], [seen], counted, open, [named], wishes] = await allOf<
    [PulseRow, RailRow, StoredFront, { pages: number }, CountRow, StoredChange, StoredChange, WishRow]
  >(work.db, [
    // First: what changes from here on is noticed the next time.
    pulseQuery(work, name),
    railQuery(work),
    frontQuery(name),
    // Whoever sees a project sees all of its issues. The pages can be fewer than the front counts, but not for the owner.
    owner ? NOTHING : sql`select count(*) as pages from artifacts a where ${rowsOf("pages", { ...look, picked: {} })}`,
    (list && countQuery(list, { ...look, text: spot.text })) ?? NOTHING,
    forOwner(openChangesQuery(name)),
    asked === undefined ? NOTHING : forOwner(changeQuery(name, asked)),
    forOwner(openWishesQuery(name)),
  ]);
  const projects = railProjects(rail);
  const project = projects.find((it) => it.name === name);
  if (!project) return elsewhere(c, projects.find((it) => isSameName(it.name, name))?.name);

  const row = frontOfRow(name, stored!);
  const there = { issues: row.counts.issues, pages: (seen ?? row.counts).pages };
  // A front where they see nothing would tell somebody invited that something is kept from them.
  const front = owner || there.pages || row.hasIssues ? frontIn(row) : undefined;
  const it = {
    screen,
    spot,
    look: { ...look, there },
    project,
    projects,
    there,
    keepsIssues: row.keepsIssues,
    counted,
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

/**
 * Another spelling of a project's name leads to it. It is looked for among the projects that they see, so that nothing
 * tells them of others.
 */
function elsewhere(c: Context<AppEnv>, name: string | undefined): Response | Promise<Response> {
  if (!name) return c.notFound();
  const { pathname, search } = new URL(c.req.url);
  const [, , , ...inside] = pathname.split("/");
  return c.redirect([projectAddress(name), ...inside].join("/") + search, 302);
}

/** The owner opened it: from now on it keeps the front that it has, and what is new in it is new for a day less. */
function opened(work: Work, { project, standard }: Front, first: boolean, open: ChangeRow[]): void {
  if (first) work.later("front", () => keepStandard(work.db, project, standard));
  if (open.some(({ mark }) => mark === "new"))
    work.later("front", () => seeMarked(work.db, project, new Date().toISOString().slice(0, 10)));
}
