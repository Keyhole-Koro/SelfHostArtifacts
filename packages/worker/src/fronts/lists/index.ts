import type { FrontKind } from "@artifact/shared";
import type { Sql } from "../../core/sql.ts";
import { drawPane, type PaneRow, paneQuery } from "../../issues/pane.ts";
import type { Asset } from "../../ui/assets.ts";
import { settingsAddress } from "../../ui/frame.ts";
import { type Html, html, type Piece } from "../../ui/html.ts";
import { addressWith } from "../../ui/screen.ts";
import { KIND_WORDS } from "../../ui/words.ts";
import type { Around } from "../around.ts";
import type { AnyRows } from "../blocks/index.ts";
import { inside } from "../inside.ts";
import type { WideLook } from "../kinds.ts";
import { hasTree } from "../regions.ts";
import { isPickedIn, placeAddress, type Scene } from "../scene.ts";
import type { Order } from "../spot.ts";
import { issueList } from "./issues.ts";
import { pageList } from "./pages.ts";
import { LIST_WORDS } from "./words.ts";

/** What a full list has to know of the place where it stands: a project, or the whole site (site/lists.ts). */
export interface ListPlace extends Pick<Around, "screen" | "spot" | "counted" | "mayChange"> {
  look: WideLook;
  /** The orders that there are for pages. They stand in the first one, unless the address names another. */
  orders: readonly Order[];
  /** Whether the pane at the left is there to pick a value of this field, too. */
  isBeside(of: FrontKind, field: string): boolean;
}

/** What the full list of a kind asks the database, and how it draws the answers. */
export interface FullList {
  /** How many rows a part of the list has, and all parts together. */
  size: number;
  total: number;
  queries: Sql[];
  scripts?: readonly Asset[] | undefined;
  /** An answer is undefined where the database gave none. */
  draw(answers: (AnyRows | undefined)[], scene: Scene): Piece;
}

export const LISTS: Record<FrontKind, (it: ListPlace) => FullList> = { issues: issueList, pages: pageList };

/** Everything of a kind that there is in a project. Undefined: this part of the list is not there any more. */
export async function listScreen(it: Around, kind: FrontKind): Promise<Html | undefined> {
  const { screen, spot, front, mayChange } = it;
  if (kind === "issues" && !it.keepsIssues) return inside(it, { at: kind, draw: () => ({ centre: noIssues(it) }) });
  const look = { ...it.look, text: spot.text };
  const { project, picked } = look;
  const list = LISTS[kind]({
    ...it,
    look,
    // Whoever comes to read begins at the beginning.
    orders: front && hasTree(front.shape) ? ["read", "new"] : ["new", "read"],
    isBeside: (of, field) => !!front && isPickedIn(front.shape, of, field),
  });
  if (spot.part > 1 && (spot.part - 1) * list.size >= list.total) return undefined;
  const { open } = spot;
  return inside(it, {
    at: kind,
    place: [placeAddress({ project, picked }, kind), spot.order, spot.as, spot.part].join(" "),
    queries: open ? [...list.queries, paneQuery(look.reader, project, open)] : list.queries,
    scripts: list.scripts,
    draw: (answers, scene) => ({
      centre: list.draw(answers, { ...scene, look }),
      chosen: open
        ? {
            label: open,
            inner: drawPane(answers.at(-1) as PaneRow[] | undefined, screen, { mayAnswer: mayChange }),
            close: addressWith(screen.url, { open: null }),
          }
        : undefined,
    }),
  });
}

/** The project keeps no issues. The owner can begin with them. */
function noIssues({ screen, mayChange, project }: Around): Html {
  const t = LIST_WORDS[screen.lang];
  const start = html`<p><a class="btn go" href="${settingsAddress(project.name)}#issues">${t.begin}</a></p>`;
  return html`<section class="block"><h2>${KIND_WORDS[screen.lang].issues}</h2><p class="empty">${t.notUsed}</p>${mayChange && start}</section>`;
}
