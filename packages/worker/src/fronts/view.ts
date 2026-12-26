import { REGIONS, type Region, type Shape } from "@artifact/shared";
import { type Html, html, type Piece } from "../ui/html.ts";
import { icon } from "../ui/icons.ts";
import { form, time, title } from "../ui/parts.ts";
import { addressWith, isFolded, type Pane } from "../ui/screen.ts";
import type { Around } from "./around.ts";
import { arrangeBar, bar } from "./arranging.ts";
import type { Front } from "./fronts.ts";
import { changesBetween } from "./names.ts";
import { drawAddition, drawNewPlaces, drawOffer } from "./panel.ts";
import { isLine, type Mark, type Marks } from "./regions.ts";
import { frontAddress } from "./scene.ts";
import { differences, idsIn, movedIn, placeOf, written } from "./shape.ts";
import { STANDARD_SHAPES } from "./standard.ts";
import { type ChangeRow, dayOf } from "./store.ts";
import { FRONT_WORDS } from "./words.ts";

/** A front as a screen shows it: as it is, as it was, or as it would be. */
export interface View {
  shape: Shape;
  marks: Marks;
  /** Said at the top of the centre, where no block is there to say it under. */
  above?: Piece;
  /** Something in it is marked as new. */
  hasNew?: boolean;
  /** At the lower edge, unless it is the front as it is: what one looks at, and what can be done about it. */
  bar?: Html;
  /** Two fronts are compared, so whatever is other in this one has to be in sight. */
  compares?: boolean;
  /** Its blocks can be moved. */
  arranging?: boolean;
}

const NO_MARKS: Marks = new Map();

export function viewOf(it: Around, front: Front): View {
  const { spot, named, mayChange } = it;
  if (spot.plain) return { shape: STANDARD_SHAPES[front.standard], marks: NO_MARKS };
  if (!mayChange) return { shape: front.shape, marks: NO_MARKS };

  if (spot.arrange !== undefined)
    return { shape: front.shape, marks: NO_MARKS, bar: arrangeBar(it, front, spot.arrange), arranging: true };

  if (spot.idea !== undefined && named?.state === "waits") {
    const idea = it.idea?.shape ?? front.shape;
    const [shape, other] = spot.now ? [front.shape, idea] : [idea, front.shape];
    return { shape, marks: tapeOn(shape, other), bar: compareBar(it, front, named), compares: true };
  }

  if (spot.look !== undefined && spot.look !== front.n && (spot.look === 0 || named?.state === "counts"))
    return { shape: named?.shape ?? STANDARD_SHAPES[front.standard], marks: NO_MARKS, bar: lookBar(it, named) };

  return { shape: front.shape, ...marksOf(it, front.shape) };
}

/** Tape around what is other in this shape than in the one beside it; in each region one looks first where that begins. */
function tapeOn(shape: Shape, other: Shape): Marks {
  const changed = differences(other, shape).flatMap((part) => (part.startsWith("block:") ? [part.slice(6)] : []));
  const moved = REGIONS.flatMap((region) => movedIn(idsIn(other, region), idsIn(shape, region)));
  const marks = new Map<string, Mark>([...changed, ...moved].map((id) => [id, { tape: true }]));
  for (const region of REGIONS) {
    const [is, was] = [idsIn(shape, region), idsIn(other, region)];
    // Where a block has gone, the next one has come up to its place, unless it was the last one.
    const first =
      is.find((id, i) => marks.has(id) || id !== was[i]) ?? (is.length < was.length ? is.at(-1) : undefined);
    if (first) marks.set(first, { ...marks.get(first), isFirst: true });
  }
  return marks;
}

/** The panes in which something is marked. */
export const panesWith = (marks: Marks, { frame }: Shape): Pane[] =>
  (["left", "right"] as const).filter((pane) => frame[pane]?.some(({ id }) => marks.has(id)));

/**
 * What agents did by themselves is said where it is: tape around what one of them added, and under it what can be said to
 * that. Where a line has no room for words, where a pane is folded, and for a sign, they stand in the centre, and so does
 * the idea that waits: under the questions that do, or else at the top. While the panel says all of it, the blocks do not.
 */
function marksOf(it: Around, shape: Shape): Pick<View, "marks" | "above" | "hasNew"> {
  const marks = new Map<string, Mark>();
  const inPanel = it.spot.panel === "ask";
  const isAway = (region: Region) =>
    (region === "left" || region === "right") && isFolded(it.screen, region, shape.folded);
  const say = (id: string, says: Piece) =>
    inPanel || marks.set(id, { ...marks.get(id), says: [marks.get(id)?.says, says] });

  const added = it.open.filter(({ mark }) => mark === "new");
  const inCentre = it.open.filter(({ state }) => state === "waits").map((change) => drawOffer(it, change));
  for (const change of added) {
    const [step] = change.steps; // An addition is one step (`onlyAdds`).
    const put = step && "put" in step ? step.put : undefined;
    const placed = put && placeOf(shape, put.id);
    if (placed) marks.set(put.id, { ...marks.get(put.id), tape: true });
    if (placed && !isLine(placed.region) && !isAway(placed.region))
      say(put.id, drawAddition(it, change, "show" in put));
    else inCentre.push(drawAddition(it, change));
  }
  const hasNew = added.length > 0;
  if (!inCentre.length || inPanel) return { marks, hasNew };
  const ideas = html`<h2 class="h">${FRONT_WORDS[it.screen.lang].change.about}</h2>${inCentre}`;
  const asks = shape.frame.centre?.find(({ show }) => show === "ask")?.id;
  if (!asks) return { marks, hasNew, above: html`<section class="block">${ideas}</section>` };
  return { marks: marks.set(asks, { ...marks.get(asks), ideas }), hasNew };
}

/** What an idea does that looks different in a window without room for panes, where choices stand above the lists. */
function narrowIn(now: Shape, idea: Shape): (Pane | "folded")[] {
  const inPane = ({ frame }: Shape, pane: Pane) =>
    written((frame[pane] ?? []).filter(({ show }) => pane === "right" || show !== "pick"));
  const panes = (["left", "right"] as const).filter((pane) => inPane(now, pane) !== inPane(idea, pane));
  return differences(now, idea).includes("folded") ? [...panes, "folded"] : panes;
}

/** An agent's idea beside the front as it is, both with the real rows, so that one sees what it is good for. */
function compareBar(it: Around, front: Front, change: ChangeRow): Html {
  const { screen, project, spot, idea } = it;
  const t = FRONT_WORDS[screen.lang];
  const without = addressWith(screen.url, { idea: null, side: null });
  const side = (now: boolean, label: string) =>
    html`<a href="${addressWith(screen.url, { side: now ? "now" : null })}"${spot.now === now ? html` aria-current="true"` : null}>${label}</a>`;
  const answer = (deed: string, says: string, kind: string) =>
    form(
      screen,
      `${frontAddress(project.name)}/changes/${change.n}/${deed}`,
      { back: without },
      html`<button class="btn ${kind}">${says}</button>`,
    );
  const lines = idea ? [change.why, ...changesBetween(front.shape, idea.shape, screen.lang)] : [t.compare.doesNotFit];
  const narrow = idea ? narrowIn(front.shape, idea.shape) : [];
  return bar(
    t.compare.label,
    html`<p><small>${t.change.offered}</small>${title(change.what)}${lines.map((line) => line && html`<small>${title(line)}</small>`)}${narrow.map((what) => html`<small class="narrow">${title(t.compare.narrow[what])}</small>`)}${drawNewPlaces(it, change)}</p><div class="c">${
      idea ? html`<div class="seg">${side(true, t.compare.now)}${side(false, t.compare.idea)}</div>` : null
    }${answer("refuse", t.compare.not, "flat")}${idea ? answer("accept", t.compare.use, "go") : null}</div><a class="tool" href="${without}" data-close aria-label="${t.compare.close}">${icon("close", 20)}</a>`,
  );
}

/** The front as it was after a change, or as the project began. */
function lookBar({ screen, project }: Around, change: ChangeRow | undefined): Html {
  const t = FRONT_WORDS[screen.lang];
  const without = { look: null, open: null };
  const deed = (name: string, says: string, kind: string) =>
    form(
      screen,
      `${frontAddress(project.name)}/changes/${change?.n ?? 0}/${name}`,
      { back: addressWith(screen.url, without) },
      html`<button class="btn ${kind}">${says}</button>`,
    );
  const deeds = html`${change && deed("undo", t.look.undo, "flat")}${deed("return", t.look.back, "go")}`;
  const close = addressWith(screen.url, { ...without, panel: "past" });
  return bar(
    t.look.label,
    html`<p>${change ? t.look.of(time(dayOf(change), screen.clock)) : t.look.first}<small>${title(change?.what ?? t.change.began)}</small></p><div class="c">${deeds}</div><a class="tool" href="${close}" data-close aria-label="${t.look.close}">${icon("close", 20)}</a>`,
  );
}
