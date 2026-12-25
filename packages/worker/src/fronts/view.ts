import { REGIONS, type Shape } from "@artifact/shared";
import { type Html, html, type Piece } from "../ui/html.ts";
import { icon } from "../ui/icons.ts";
import { form, time, title } from "../ui/parts.ts";
import { addressWith } from "../ui/screen.ts";
import type { Around } from "./around.ts";
import { arrangeBar, bar } from "./arranging.ts";
import type { Front } from "./fronts.ts";
import { proposed } from "./owner.ts";
import { drawAddition, drawOffer } from "./panel.ts";
import type { Mark, Marks } from "./regions.ts";
import { frontAddress } from "./scene.ts";
import { blocksOf, differences, idsIn, movedIn, placeOf } from "./shape.ts";
import { STANDARD_SHAPES } from "./standard.ts";
import type { ChangeRow } from "./store.ts";
import { FRONT_WORDS } from "./words.ts";

/** A front as a screen shows it: as it is, as it was, or as it would be. */
export interface View {
  shape: Shape;
  marks: Marks;
  /** At the lower edge, unless it is the front as it is: what one looks at, and what can be done about it. */
  bar?: Html;
  /** Its blocks can be moved. */
  arranging?: boolean;
}

export async function viewOf(it: Around, front: Front): Promise<View> {
  const { spot, named, mayChange, look } = it;
  const none: Marks = new Map();
  if (spot.plain) return { shape: STANDARD_SHAPES[front.standard], marks: none };
  if (!mayChange) return { shape: front.shape, marks: none };

  if (spot.arrange !== undefined)
    return { shape: front.shape, marks: none, bar: arrangeBar(it, front, spot.arrange), arranging: true };

  if (spot.idea !== undefined && named?.state === "waits") {
    const idea = (await proposed(look.reader, front, named))?.shape;
    const [shape, other] = idea && !spot.now ? [idea, front.shape] : [front.shape, idea ?? front.shape];
    return { shape, marks: tapeOn(shape, other), bar: compareBar(it, named, !!idea) };
  }

  if (spot.look !== undefined && spot.look !== front.n && (spot.look === 0 || named?.state === "counts"))
    return { shape: named?.shape ?? STANDARD_SHAPES[front.standard], marks: none, bar: lookBar(it, named) };

  return { shape: front.shape, marks: marksOf(it, front.shape) };
}

/** Tape around what is other in this shape than in the one beside it. */
function tapeOn(shape: Shape, other: Shape): Marks {
  const changed = differences(other, shape).flatMap((part) => (part.startsWith("block:") ? [part.slice(6)] : []));
  const moved = REGIONS.flatMap((region) => movedIn(idsIn(other, region), idsIn(shape, region)));
  return new Map([...changed, ...moved].map((id) => [id, { tape: true }]));
}

/**
 * What agents did by themselves is said where it is: tape around what one of them added, and the idea that waits for a
 * word under the questions that do. While the panel says both, the blocks do not.
 */
function marksOf(it: Around, shape: Shape): Marks {
  const marks = new Map<string, Mark>();
  const inPanel = it.spot.panel === "ask";
  for (const change of it.open.filter(({ mark }) => mark === "new")) {
    const ids = change.steps.flatMap((step) => ("put" in step && placeOf(shape, step.put.id) ? [step.put.id] : []));
    for (const id of ids)
      marks.set(id, { tape: true, says: !inPanel && id === ids.at(-1) && drawAddition(it, change, ids.length === 1) });
  }
  const waits = it.open.find(({ state }) => state === "waits");
  const asks = blocksOf(shape).find(({ block }) => block.show === "ask")?.block.id;
  if (waits && asks && !inPanel) {
    const { tape, says } = marks.get(asks) ?? {};
    marks.set(asks, { ...(tape ? { tape } : {}), says: [says, drawOffer(it, waits)] });
  }
  return marks;
}

/** An agent's idea beside the front as it is, both with the real rows, so that one sees what it is good for. */
function compareBar({ screen, project, spot }: Around, { n, what, why }: ChangeRow, fits: boolean): Html {
  const t = FRONT_WORDS[screen.lang];
  const without = addressWith(screen.url, { idea: null, side: null });
  const side = (now: boolean, label: string) =>
    html`<a href="${addressWith(screen.url, { side: now ? "now" : null })}"${spot.now === now ? html` aria-current="true"` : null}>${label}</a>`;
  const answer = (deed: string, inner: Piece) =>
    form(screen, `${frontAddress(project.name)}/changes/${n}/${deed}`, { back: without }, inner);
  const reason = html`<textarea name="answer" rows="2" maxlength="300" aria-label="${t.change.whyNot}" placeholder="${t.change.whyNot}"></textarea><button class="btn">${t.compare.not}</button>`;
  return bar(
    t.compare.label,
    html`<p>${title(what)}<small>${title(fits ? (why ?? "") : t.compare.doesNotFit)}</small></p><div class="c">${
      fits ? html`<div class="seg">${side(true, t.compare.now)}${side(false, t.compare.idea)}</div>` : null
    }<details class="no" data-menu><summary class="btn flat">${t.compare.not}</summary>${answer("refuse", reason)}</details>${
      fits ? answer("accept", html`<button class="btn go">${t.compare.use}</button>`) : null
    }</div><a class="tool" href="${without}" data-close aria-label="${t.compare.close}">${icon("close", 20)}</a>`,
  );
}

/** The front as it was after a change, or as every project begins. */
function lookBar({ screen, project }: Around, change: ChangeRow | undefined): Html {
  const t = FRONT_WORDS[screen.lang];
  const without = { look: null, open: null };
  return bar(
    t.look.label,
    html`<p>${change ? t.look.of(time(change.created_at, screen.clock)) : t.look.first}<small>${title(change?.what ?? t.change.began)}</small></p><div class="c"><a class="btn flat" href="${addressWith(screen.url, { ...without, panel: "past" })}" data-close>${t.look.close}</a>${form(
      screen,
      `${frontAddress(project.name)}/changes/${change?.n ?? 0}/return`,
      { back: addressWith(screen.url, without) },
      html`<button class="btn go">${t.look.back}</button>`,
    )}</div>`,
  );
}
