import type { FrontBlock, FrontKind, Region, Where } from "@artifact/shared";
import { projectAddress } from "../ui/frame.ts";
import type { Piece } from "../ui/html.ts";
import { addressWith, type Screen } from "../ui/screen.ts";
import type { AnyRows } from "./blocks/index.ts";
import type { Look } from "./kinds.ts";

/** Where a block is drawn, for whom, and what they have chosen. */
export interface Scene {
  screen: Screen;
  look: Look;
  region: Region;
  /** The key of the issue that is open beside the blocks. */
  open?: string | undefined;
  /** The page that is shown. */
  page?: string | undefined;
  /** They may answer what is asked: the owner, signed in with a passkey. */
  answers: boolean;
}

/** What the file of each block has for drawing it: nothing where there is nothing worth a block. */
export type Draw<Block extends FrontBlock, Rows extends AnyRows> = (block: Block, rows: Rows, scene: Scene) => Piece;

/** Where a row leads: an issue opens beside the list, a page in the place of it. */
export const rowAddress = ({ screen }: Scene, of: FrontKind, id: string): string =>
  of === "pages" ? `/a/${id}` : addressWith(screen.url, { open: id, panel: null });

/** Where the forms go that change the front of a project. */
export const frontAddress = (project: string): string => `${projectAddress(project)}/front`;

/** The full list of a kind, narrowed like a block. */
export function listAddress(project: string, of: FrontKind, where: Where = {}): string {
  const query = new URLSearchParams();
  for (const [field, values] of Object.entries(where))
    for (const value of [values].flat()) query.append(`${of}.${field}`, String(value));
  return `${projectAddress(project)}/${of}${query.size ? `?${query}` : ""}`;
}
