import type { FrontBlock, FrontKind, Region, Shape } from "@artifact/shared";
import type { Place } from "../ui/frame.ts";
import { attributes, type Html, html, type Piece } from "../ui/html.ts";
import type { Lang } from "../ui/lang.ts";
import { count } from "../ui/parts.ts";
import { KIND_WORDS } from "../ui/words.ts";
import type { Around } from "./around.ts";
import { type AnyRows, drawBlock, type Filled, type Rows } from "./blocks/index.ts";
import type { ListBlock, ListRow } from "./blocks/list.ts";
import { drawChips, type PickBlock, takeOff } from "./blocks/pick.ts";
import { type LeafRow, MOST_LEAVES, readOf } from "./blocks/tree.ts";
import { isKnown } from "./check.ts";
import { nameOfGroups, nameOfRows } from "./row-names.ts";
import { isPickedIn, lastingPicks, placeAddress, type Scene } from "./scene.ts";
import { blocksOf } from "./shape.ts";
import { FRONT_WORDS } from "./words.ts";

/** What is said of a block besides what it shows. */
export interface Mark {
  /** It is new or proposed, which the tape at its corners means. */
  tape?: boolean;
  /** Stands under it. In the header and the footer there is no room for that. */
  says?: Piece;
  /** It comes into sight as soon as the screen is there (ui/frame/sight.browser.ts). */
  isFirst?: boolean;
}
export type Marks = ReadonlyMap<string, Mark>;

/** Regions in which the blocks stand beside each other, in one line. */
export const isLine = (region: Region): boolean => region === "header" || region === "footer";

/** The blocks of one region; null when none of them has anything to show. */
export function drawRegion(shape: Shape, filled: Filled, scene: Scene, marks: Marks = new Map()): Piece {
  const drawn = (shape.frame[scene.region] ?? []).map((block) => {
    const { tape, says, isFirst } = marks.get(block.id) ?? {};
    const inner = drawWhole(block, filled.get(block.id), scene);
    const taped = tape ? " tape" : "";
    const its = attributes({ "data-block": block.id, "data-first": isFirst });
    if (isLine(scene.region)) return inner && html`<span class="cell${taped}"${its}>${inner}</span>`;
    if (!inner && !says) return null;
    return html`<section class="block is-${block.show}${taped}"${its}>${inner || heading(block, [], scene)}${says}</section>`;
  });
  return drawn.some(Boolean) ? drawn : null;
}

/** A block with its heading; null when it has nothing to show. */
export function drawWhole(block: FrontBlock, rows: AnyRows | undefined, scene: Scene): Html | null {
  const inner = drawBlock(block, rows, scene);
  if (!inner || (Array.isArray(inner) && !inner.some(Boolean))) return null;
  return html`${isLine(scene.region) ? null : heading(block, rows ?? [], scene)}${inner}`;
}

function heading(block: FrontBlock, rows: AnyRows, scene: Scene): Piece {
  const title = titleOf(block, scene.screen.lang);
  if (!title || (block.show === "list" && block.group && !block.title && rows.length)) return null;
  if (block.show === "ask") return html`<h2>${title}${count((rows as Rows["ask"])[0]?.total ?? 0)}</h2>`;
  const n = block.show === "list" && howMany(block, rows, scene);
  return html`<h2>${title}${n ? html`<span class="n">${n}</span>` : null}</h2>`;
}

/** How many rows there are; along the line on which one reads, also how far one is. */
function howMany({ as }: ListBlock, rows: AnyRows, { screen }: Scene): number | string | undefined {
  if (as !== "tree") return (rows as ListRow[])[0]?.total;
  const read = readOf(rows as LeafRow[]);
  return read ? FRONT_WORDS[screen.lang].doneOf(read, rows.length) : rows.length;
}

/** The title of a block; without one, what it shows. Some speak for themselves. */
export function titleOf(block: FrontBlock, lang: Lang): string {
  if ("title" in block && typeof block.title === "string") return block.title;
  if (!isKnown(block)) return "";
  const t = FRONT_WORDS[lang];
  switch (block.show) {
    case "ask":
      return t.waiting;
    case "pick":
      return t.fields[block.field] ?? "";
    case "list": {
      const isLatest = block.of === "pages" && block.as !== "tree" && block.sort === "-updated" && !block.where;
      if (block.group) return nameOfGroups(lang, block.of, block.group, block.where);
      return isLatest ? t.recentPages : nameOfRows(lang, block.of, block.where);
    }
    default:
      return "";
  }
}

/** A block has the pages of the project in their order: as a tree, or by the months in which they came. */
const hasPages = (block: FrontBlock): block is ListBlock =>
  block.show === "list" &&
  block.of === "pages" &&
  (block.as === "tree" || !!block.group) &&
  !Object.keys(block.where ?? {}).length;

/** The left pane has them, so the page that is shown is marked there. */
export const marksPage = ({ frame }: Shape): boolean => !!frame.left?.some(hasPages);

/** The left pane has them in the order in which one reads them. */
export const hasTree = ({ frame }: Shape): boolean =>
  !!frame.left?.some((block) => hasPages(block) && block.as === "tree");

/** A place inside a project: its top, or the full list of a kind. */
export function placeIn({ look, there, screen }: Around, shape: Shape, to: FrontKind | "top"): Place {
  const { lang } = screen;
  const picked = lastingPicks(shape, look);
  const href = placeAddress({ project: look.project, picked }, to);
  if (to === "top") return { href, icon: "front", label: FRONT_WORDS[lang].top };
  // Narrowed by what is picked, a list has fewer rows than there are.
  const n = picked[to] ? undefined : there[to];
  return { href, icon: to === "issues" ? "issues" : "page", label: KIND_WORDS[lang][to], n };
}

/**
 * Where one can go inside a project: its top, and the full list of each kind that the left pane does not hold already, as
 * a tree of all pages does. None, when that leaves only the top. `isInside`: they are not at the list itself, but at one
 * thing of it.
 */
export function placesOf(it: Around, shape: Shape, at: FrontKind | "top", isInside = false): Place[] {
  const { keepsIssues, there } = it;
  const holdsAll = hasTree(shape) && there.pages <= MOST_LEAVES;
  const isThere = { issues: keepsIssues, pages: there.pages > 0 && !holdsAll };
  const kinds = (["issues", "pages"] as const).filter((of) => (at === of && !isInside) || isThere[of]);
  if (!kinds.length) return [];
  return (["top", ...kinds] as const).map((to) => ({ ...placeIn(it, shape, to), current: at === to }));
}

/** Chips above the lists: for each choice at the left while that pane is folded, and for whatever else is picked. */
export function chipsOf(shape: Shape, filled: Filled, scene: Scene): Piece {
  const picks = blocksOf(shape).filter(
    (placed): placed is { region: Region; block: PickBlock } => placed.block.show === "pick",
  );
  const others: Html[] = Object.entries(scene.look.picked).flatMap(([of, where]) =>
    Object.keys(where)
      .filter((field) => !isPickedIn(shape, of, field))
      .map((field) => takeOff(of as FrontKind, field, scene)),
  );
  return [
    others.length ? html`<div class="chips">${others}</div>` : null,
    ...picks
      .filter(({ region }) => region === "left")
      .map(({ block }) => drawChips(block, (filled.get(block.id) ?? []) as Rows["pick"], scene)),
  ];
}

/** Under a page that stands in the centre: the other pages, which the left pane has, while that is folded or away. */
export function pagesOf(shape: Shape, filled: Filled, scene: Scene, marks: Marks): Piece {
  const isWanted = (block: FrontBlock) => block.show === "list" && block.of === "pages" && !marks.get(block.id)?.tape;
  const centre = scene.page ? shape.frame.left?.filter(isWanted) : [];
  const drawn = drawRegion({ ...shape, frame: { centre } }, filled, scene);
  return drawn && html`<div class="of-left">${drawn}</div>`;
}
