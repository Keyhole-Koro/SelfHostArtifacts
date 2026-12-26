import { message } from "../ui/forms.ts";
import { type Beside, settingsAddress } from "../ui/frame.ts";
import { attributes, type Html, html, type Piece } from "../ui/html.ts";
import { icon } from "../ui/icons.ts";
import { form, time, title } from "../ui/parts.ts";
import { addressWith } from "../ui/screen.ts";
import type { Around } from "./around.ts";
import type { Front } from "./fronts.ts";
import { mini } from "./mini.ts";
import { frontAddress } from "./scene.ts";
import { blocksOf, newPlaces, placeOf } from "./shape.ts";
import { LOG, STANDARD_SHAPES, STANDARDS, type Standard } from "./standard.ts";
import { factsPut } from "./steps.ts";
import { type ChangeRow, dayOf } from "./store.ts";
import { FRONT_WORDS } from "./words.ts";

// The panel in which the owner changes the front of a project. It stands where the right pane stands, and covers nothing.

/** How many lines of the history it shows. */
export const HISTORY = 60;

/** `history` is undefined when nobody wants to see it, and when the database did not answer. */
export function drawPanel(it: Around, front: Front, history: readonly ChangeRow[] | undefined): Beside {
  const { screen, spot } = it;
  const t = FRONT_WORDS[screen.lang].change;
  const close = addressWith(screen.url, { panel: null, say: null });
  const tab = (panel: "ask" | "past", label: string) =>
    html`<a href="${addressWith(screen.url, { panel, say: null })}"${attributes({ "aria-current": spot.panel === panel && "true" })}>${label}</a>`;
  return {
    label: t.title,
    close,
    inner: html`<header><h2>${t.title}</h2><a class="tool" href="${close}" data-close aria-label="${t.close}">${icon("close")}</a></header>
<nav class="seg" aria-label="${t.title}">${tab("ask", t.ask)}${tab("past", t.past)}</nav>
<div class="body" data-key="${spot.panel!}">${spot.panel === "past" ? drawPast(it, front, history) : drawAsking(it, front)}</div>`,
  };
}

// --- Asking for something, and what an agent did or would like to do by itself ---

function drawAsking(it: Around, front: Front): Html {
  const { screen, project, open, wishes, spot } = it;
  const t = FRONT_WORDS[screen.lang].change;
  const action = `${frontAddress(project.name)}/wishes`;
  const back = addressWith(screen.url, { panel: "ask", say: null });
  const waits = open.find(({ state }) => state === "waits");
  const sentences = t.sentences[it.keepsIssues ? "issues" : "pages"];
  return html`${form(
    screen,
    action,
    { back },
    message({
      name: "text",
      max: 500,
      says: t.write,
      send: t.send,
      draft: `wish:${project.name}`,
      value: sentences[(spot.say ?? 0) - 1],
    }),
  )}<p class="hint">${title(t.hint)}</p>
${waits && drawOffer(it, waits)}${open.filter(({ mark }) => mark === "new").map((change) => drawAddition(it, change))}${
  wishes.length
    ? html`<h3>${t.left}</h3><ul class="wishes">${wishes.map(
        ({ id, text, created_at }) =>
          html`<li data-key="${id}"><p>${title(text)}<small>${time(created_at, screen.clock)}</small></p>${form(
            screen,
            `${action}/${id}/delete`,
            { back },
            html`<button class="btn flat">${t.takeAway}</button>`,
          )}</li>`,
      )}</ul>`
    : null
}<h3>${t.examples}</h3><div class="rows">${sentences.map((says, i) => leads(addressWith(screen.url, { panel: "ask", say: i + 1 }), says))}</div>
<h3>${t.byHand}</h3><div class="rows">${leads(addressWith(screen.url, { panel: null, say: null, open: null, arrange: front.n }), t.arrange)}${drawOthers(it, front)}${leads(settingsAddress(project.name), t.settings)}</div>
<details class="shape"><summary>${t.details}${icon("next", 16)}</summary><pre>${JSON.stringify(front.shape, null, 1)}</pre></details>`;
}

/** The ways to the other fronts that a project can begin with, as far as there is something for them to show. */
function drawOthers({ screen, project }: Around, front: Front): Piece {
  const { standard, shape, counts } = front;
  // It can have been switched since it began. Which one it is, its blocks tell, however they are arranged.
  const has = (name: Standard) =>
    blocksOf(STANDARD_SHAPES[name]).filter(({ block }) => placeOf(shape, block.id)).length;
  const [now] = [standard, ...STANDARDS.filter((name) => name !== standard)].sort((a, b) => has(b) - has(a));
  const shows = { work: counts.issues, read: counts.pages, log: counts.pages >= LOG };
  return STANDARDS.filter((name) => name !== now && shows[name]).map((to) =>
    form(
      screen,
      `${frontAddress(project.name)}/standard`,
      { to, back: addressWith(screen.url, {}) },
      html`<button class="row">${says(FRONT_WORDS[screen.lang].change.switch[to])}</button>`,
    ),
  );
}

const leads = (href: string, to: string): Html => html`<a class="row" href="${href}">${says(to)}</a>`;
const says = (text: string): Html =>
  html`<span class="t">${title(text)}</span><span class="ic">${icon("next", 18)}</span>`;

/** What an agent would like to change. It waits until the owner has looked at it. */
export function drawOffer(it: Around, change: ChangeRow): Html {
  const t = FRONT_WORDS[it.screen.lang].change;
  const preview = addressWith(it.screen.url, { idea: change.n, panel: null, say: null, open: null });
  return offer(
    html`<small>${t.offered}</small>${title(change.what)}${reasonOf(change)}${drawNewPlaces(it, change)}`,
    html`<a class="btn" href="${preview}">${t.preview}</a>${deed(it, change.n, "refuse", t.later)}`,
  );
}

/**
 * Where an idea would lead that this screen does not lead to yet, in the site's own words and with the whole address: its
 * label and its sentence are an agent's, who may have them from anywhere.
 */
export const drawNewPlaces = ({ screen, front }: Around, { steps }: ChangeRow): Piece =>
  newPlaces(front!.shape, factsPut(steps)).map(
    ({ host, href }) =>
      html`<small class="leads">${FRONT_WORDS[screen.lang].change.leads(host)} <b>${href}</b></small>`,
  );

/** What an agent added. It counts already, and one tap takes it away again. Under the block itself it needs no name. */
export function drawAddition(it: Around, change: ChangeRow, isHere = false): Html {
  const t = FRONT_WORDS[it.screen.lang].change;
  return offer(
    html`<small>${t.isNew}</small>${isHere ? null : title(change.what)}${reasonOf(change)}`,
    html`${deed(it, change.n, "keep", t.keep)}${deed(it, change.n, "remove", t.unwanted)}`,
  );
}

const reasonOf = ({ why }: ChangeRow): Piece => why && html`<small>${title(why)}</small>`;

const offer = (says: Html, buttons: Html): Html =>
  html`<div class="offer"><span class="ic">${icon("front", 20)}</span><p>${says}</p><div class="c">${buttons}</div></div>`;

/** A button that does something with a change. They are on the same screen afterwards, or on the one `back`. */
const deed = ({ screen, project }: Around, n: number, name: string, says: string, back = addressWith(screen.url, {})) =>
  form(
    screen,
    `${frontAddress(project.name)}/changes/${n}/${name}`,
    { back },
    html`<button class="btn flat">${says}</button>`,
  );

// --- What it was before ---

function drawPast(it: Around, front: Front, history: readonly ChangeRow[] | undefined): Html {
  const { screen } = it;
  if (!history) return html`<p class="empty">${FRONT_WORDS[screen.lang].cannotShow}</p>`;
  const isWaiting = history.some(({ state }) => state === "waits");
  const t = FRONT_WORDS[screen.lang].change;
  const to = (says: Record<string, number>) => addressWith(screen.url, { panel: null, say: null, open: null, ...says });
  return html`<ol class="hist">${history.map(drawChange)}${drawBeginning()}</ol>`;

  function drawChange(change: ChangeRow): Html {
    const { n, state, shape, what, why, asked, answer, author_name } = change;
    const became: Partial<Record<ChangeRow["state"], string>> = {
      waits: t.waits,
      turned_down: t.turnedDown,
      lapsed: t.lapsed,
      withdrawn: t.withdrawn,
    };
    const href = state === "waits" ? to({ idea: n }) : state === "counts" ? to({ look: n }) : undefined;
    const now = n === front.n ? html`<b>${t.current}</b>` : became[state];
    const more = [asked && t.asked(asked), why, answer && t.you(answer)].filter(Boolean) as string[];
    // Whoever thinks again sees it beside the screen as it is. Only one idea waits at a time.
    const again = state === "turned_down" && !isWaiting && deed(it, n, "reopen", t.again, to({ idea: n }));
    return pastRow(
      n === front.n ? undefined : href,
      n === front.n,
      html`${mini(shape)}<span class="t"><small>${time(dayOf(change), screen.clock)}<span>${author_name}</span>${now}</small>${title(what)}${more.map(
        (says) => html`<small class="why">${title(says)}</small>`,
      )}${again}</span>`,
    );
  }

  function drawBeginning(): Html {
    const now = front.n === 0 && html`<small><b>${t.current}</b></small>`;
    return pastRow(
      now ? undefined : to({ look: 0 }),
      !!now,
      html`${mini(STANDARD_SHAPES[front.standard])}<span class="t">${now}${title(FRONT_WORDS[screen.lang].look.first)}</span>`,
    );
  }
}

const pastRow = (href: string | undefined, current: boolean, inner: Piece): Html =>
  html`<li>${href ? html`<a class="row" href="${href}">${inner}</a>` : html`<div class="row"${attributes({ "aria-current": current && "true" })}>${inner}</div>`}</li>`;
