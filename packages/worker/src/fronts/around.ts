import type { FrontKind } from "@codesk/shared";
import type { Context } from "hono";
import { isOwner } from "../access/access.ts";
import type { AppEnv } from "../core/app.ts";
import { allOf, NOTHING, type Sql, sql } from "../core/sql.ts";
import { type JustSaid, justSaidQuery } from "../issues/asked.ts";
import { type InReview, inReviewQuery } from "../issues/receiving.ts";
import { howManyToTry } from "../issues/tries.ts";
import { isSameName } from "../projects/projects.ts";
import { railProjects, railQuery } from "../projects/rail.ts";
import { hasSprintsQuery } from "../sprints/rows.ts";
import { projectAddress, type RailProject } from "../ui/frame.ts";
import { addressWith, type Screen, screenOf } from "../ui/screen.ts";
import { knownOf } from "./check.ts";
import { type Front, frontIn } from "./fronts.ts";
import { type Look, rowsOf } from "./kinds.ts";
import { type CountRow, countQuery } from "./lists/counts.ts";
import { type Proposal, proposed } from "./owner.ts";
import { marksOf, pulseOf, pulseQuery } from "./pulse.ts";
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
  /** How many of its issues are in review, and how many of those whoever looks has to receive. */
  inReview: InReview;
  /** How much of what was made there they have to try, as only a person can tell of it. */
  toTry: number;
  /** They can plan a sprint in it, or look at one. */
  hasSprints: boolean;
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
  /** For the owner: what that change would make of the front, if it waits and still fits. */
  idea: Proposal | undefined;
  /** While they arrange: how many blocks they have moved. */
  moves: number;
  /** For the owner: what they wrote for the next agent. */
  wishes: WishRow[];
  said: JustSaid | undefined;
  /** By which the screen notices that something is new, and that a conversation on an issue stands otherwise. */
  pulse: string;
  marks: { now: string; at: string };
}

/**
 * All of it in one round trip, for the top of a project or for the full `list` of a kind; or what to answer when they see
 * no project of this name.
 */
export async function around(c: Context<AppEnv>, name: string, list?: FrontKind): Promise<Around | Response> {
  const { work } = c.var;
  const owner = isOwner(work.actor);
  const forOwner = <Row>(query: Sql<Row>): Sql<Row> => (owner ? query : NOTHING);
  const screen = screenOf(c, name);
  const spot = spotIn(screen.url, screen.onBoard);
  const look: Look = { reader: work, project: name, picked: pickedFor(work.actor, spot.picked) };
  const ifNamed = <Row>(n: number | undefined, query: (project: string, n: number) => Sql<Row>): Sql<Row> =>
    n === undefined ? NOTHING : forOwner(query(name, n));

  const [
    [pulse],
    rail,
    [stored],
    [inReview],
    [toTry],
    [sprints],
    [seen],
    counted,
    open,
    wishes,
    [change],
    [base],
    known,
    [moved],
    [said],
  ] = await allOf(work.db, [
    // First: what changes from here on is noticed the next time.
    pulseQuery(work, name),
    railQuery(work),
    frontQuery(name),
    inReviewQuery(work, name),
    howManyToTry(work, name),
    owner ? NOTHING : hasSprintsQuery(work, name),
    // Whoever sees a project sees all of its issues. The pages can be fewer than the front counts, but not for the owner.
    owner
      ? NOTHING
      : sql<{ pages: number }>`select count(*) as pages from artifacts a
            where ${rowsOf("pages", { ...look, picked: {} })}`,
    (list && countQuery(list, { ...look, text: spot.text })) ?? NOTHING,
    forOwner(openChangesQuery(name)),
    forOwner(openWishesQuery(name)),
    ifNamed(spot.idea ?? spot.look, changeQuery),
    ifNamed(spot.idea, baseQuery),
    ifNamed(spot.idea, knownQuery),
    ifNamed(spot.arrange, (project, since) => movesQuery(project, since, screen.viewer.userId)),
    justSaidQuery(screen),
  ]);
  const projects = railProjects(rail);
  const project = projects.find((it) => it.name === name);
  if (!project) return elsewhere(c, projects.find((it) => isSameName(it.name, name))?.name);

  const row = frontOfRow(name, stored!);
  const there = { issues: row.counts.issues, pages: (seen ?? row.counts).pages };
  // A front where they see nothing would tell somebody invited that something is kept from them.
  const front = owner || there.pages || row.hasIssues ? frontIn(row) : undefined;
  const named = change && changeOf(change);
  const read = base ? changeOf(base).shape : front && STANDARD_SHAPES[front.standard];
  const it = {
    screen,
    spot,
    look: { ...look, there },
    project,
    projects,
    there,
    keepsIssues: row.keepsIssues,
    inReview: inReview!,
    toTry: toTry!.n,
    hasSprints: row.keepsIssues && (owner || !!sprints?.there),
    counted,
    front,
    mayChange: owner && screen.viewer.sessionKind === "full",
    open: open.map(changeOf),
    named,
    idea:
      spot.idea && named?.state === "waits" && front && read ? proposed(front, named, read, knownOf(known)) : undefined,
    moves: moved?.moves ?? 0,
    wishes,
    said,
    pulse: pulseOf(pulse),
    marks: marksOf(pulse),
  };
  // From the first time that the owner opens it, a project keeps the front that it has.
  if (owner && front && !front.isKept) work.later("front", () => keepStandard(work.db, name, front.standard));
  return it;
}

/**
 * Another spelling of a project's name leads to it: in the path ("/p/harbor/issues"), or in "?project=harbor". It is
 * looked for among the projects that they see, so that nothing tells them of others.
 */
function elsewhere(c: Context<AppEnv>, name: string | undefined): Response | Promise<Response> {
  if (!name) return c.notFound();
  const url = new URL(c.req.url);
  if (!c.req.param("project")) return c.redirect(addressWith(url, { project: name }), 302);
  const [, , , ...inside] = url.pathname.split("/");
  return c.redirect([projectAddress(name), ...inside].join("/") + url.search, 302);
}
