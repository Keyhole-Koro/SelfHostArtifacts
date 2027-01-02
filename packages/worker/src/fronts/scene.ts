import type { FrontBlock, FrontKind, Region, Shape, Where } from "@codesk/shared";
import { projectAddress, type RailProject } from "../ui/frame.ts";
import type { Html, Piece } from "../ui/html.ts";
import { hueOf, projectSign } from "../ui/looks.ts";
import { addressWith, type Screen } from "../ui/screen.ts";
import type { AnyRows } from "./blocks/index.ts";
import type { Look, WideLook } from "./kinds.ts";
import { blocksOf } from "./shape.ts";
import type { Spot } from "./spot.ts";

/** Where a block is drawn, for whom, and what they have chosen. */
export interface Scene {
  screen: Screen;
  look: WideLook;
  region: Region;
  /** The key of the issue that is open beside the blocks. */
  open?: string | undefined;
  /** The page that is shown, or that the front offers. */
  page?: string | undefined;
  /** They may answer what is asked: the owner, signed in with a passkey. */
  answers: boolean;
  /** Milestones that blocks name, and that are not there any more. */
  gone?: readonly string[];
  /** Where rows of several projects stand together: these projects. Each row says then of which one it is. */
  projects?: readonly RailProject[];
}

/** What the file of each block has for drawing it: nothing where there is nothing worth a block. */
export type Draw<Block extends FrontBlock, Rows extends AnyRows> = (block: Block, rows: Rows, scene: Scene) => Piece;

/** Before a row that stands among those of other projects: of which one it is. */
export const signOf = ({ projects }: Scene, name: string | null | undefined): Html | undefined =>
  projects && projectSign(projects, name);

/** The hue of that project, for what such a row shows in its colour: nothing around the row has it. */
export const hueIn = ({ projects }: Scene, name: string | null | undefined): number | undefined =>
  projects && name ? hueOf(projects.find((project) => project.name === name) ?? { name }) : undefined;

/**
 * The places inside a project: its top, what it does now and next (sprints/screens/), what is to be received there
 * (issues/screens/receive.ts), what is to be tried (issues/screens/tries.ts), and all of a kind.
 */
export type At = "top" | "sprint" | "review" | "try" | FrontKind;

/** Where whoever receives what was made looks at one issue after the other; `key` is the one that they begin with. */
export const reviewAddress = (project: string, key?: string): string =>
  `${projectAddress(project)}/review${key ? `?${new URLSearchParams({ issue: key })}` : ""}`;

/** Where they try what only a person can tell of what was made; `on`: of that, what is tried on this device. */
export const tryAddress = (project: string, on?: string): string =>
  `${projectAddress(project)}/try${on === undefined ? "" : `?${new URLSearchParams({ on })}`}`;

/** Where a row leads: an issue opens beside the list, a page in the place of it. */
export const rowAddress = ({ screen }: Scene, of: FrontKind, id: string): string =>
  of === "pages" ? `/a/${id}` : addressWith(screen.url, { open: id, panel: null });

/** Where the forms go that change the front of a project. */
export const frontAddress = (project: string): string => `${projectAddress(project)}/front`;

/** The milestones in a `where` that are not there any more. */
export const goneIn = ({ gone = [] }: Scene, where: Where = {}): string[] =>
  gone.filter((name) => [where["milestone"]].flat().includes(name));

/** The full list of a kind, narrowed like a block and by what is picked already. */
export const listAddress = ({ project, picked, text }: WideLook, of: FrontKind, where: Where = {}): string =>
  placeAddress({ project, picked: { ...picked, [of]: { ...picked[of], ...where } }, text }, of);

/** The top of a project, or the full list of a kind in some order, narrowed to what is picked. That of all projects is home. */
export function placeAddress(
  { project, picked, text, order }: Pick<WideLook, "project" | "picked" | "text"> & Pick<Spot, "order">,
  at: "top" | FrontKind,
): string {
  const query = new URLSearchParams();
  if (project === null) query.set("project", "");
  for (const [kind, where] of Object.entries(picked))
    for (const [field, values] of Object.entries(where))
      for (const value of [values].flat()) query.append(`${kind}.${field}`, String(value));
  if (text) query.set("q", text);
  if (order) query.set("order", order);
  const top = project ? projectAddress(project) : "";
  const place = at === "top" ? top || "/" : `${top}/${at}`;
  return query.size ? `${place}?${query}` : place;
}

/** Whether a block of the shape is there to pick a value of this field. */
export const isPickedIn = (shape: Shape, of: string, field: string): boolean =>
  blocksOf(shape).some(({ block }) => block.show === "pick" && block.of === of && block.field === field);

/** What was picked in the blocks of a shape: it stays picked in every place of the project. All else is of one list. */
export const lastingPicks = (shape: Shape, { picked }: Pick<Look, "picked">): Look["picked"] =>
  Object.fromEntries(
    Object.entries(picked).flatMap(([of, where]) => {
      const kept = Object.entries(where).filter(([field]) => isPickedIn(shape, of, field));
      return kept.length ? [[of, Object.fromEntries(kept)]] : [];
    }),
  );
