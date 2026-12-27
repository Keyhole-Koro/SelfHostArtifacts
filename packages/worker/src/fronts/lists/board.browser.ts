/**
 * Carrying an issue on the board to the column of another state. The menu beside an issue does the same, so nothing depends
 * on this script.
 */
import { type IssueState, isClosed } from "@rolltop/shared/issue-states";
import { carry } from "../../ui/carry.browser.ts";
import { all, find, make } from "../../ui/dom.browser.ts";

const columnOf = (card: Element) => card.closest<HTMLElement>(".column")!;
const cardOf = (key: string) => document.querySelector<HTMLElement>(`.slips > [data-key="${key}"]`);
const columnFor = (state: string) => document.querySelector<HTMLElement>(`.column[data-state="${state}"]`);

interface Move {
  key: string;
  /** The states, which are the columns. */
  from: string;
  to: string;
  /** The card that it stood before. */
  before: string | undefined;
}

/** What the site has not answered yet, each with the form that tells it. */
const moves = new Map<HTMLFormElement, Move>();
/** On a card that is on its way: it looks so, and waits for the answer of the site before it is taken again. */
const ON_WAY = "on-way";

carry<HTMLElement>({
  taken(pressed) {
    const card = pressed.closest<HTMLElement>(".slips > [data-key]");
    // One that is on its way already waits for the answer of the site.
    return [...moves.values()].some(({ key }) => key === card?.dataset["key"]) ? undefined : card;
  },
  placeAt({ x, y }, card) {
    const column = document.elementsFromPoint(x, y).find((one) => one.matches(".column")) as HTMLElement | undefined;
    return column === columnOf(card) ? undefined : column;
  },
  show(column) {
    for (const one of all(".column")) one.classList.toggle("takes", one === column);
  },
  scrollers: () => all(".board"),
  land: move,
});

/** The card stands in its new column at once. */
function move(card: HTMLElement, column: HTMLElement): void {
  const { key = "" } = card.dataset;
  const [from = "", to = ""] = [columnOf(card).dataset["state"], column.dataset["state"]];
  const before = (card.nextElementSibling as HTMLElement | null)?.dataset["key"];

  // Several of them can be on their way at the same time, so each has a form of its own, which no answer takes away.
  const form = find<HTMLFormElement>("[data-carried] form").cloneNode(true) as HTMLFormElement;
  form.hidden = true;
  form.action += key;
  find<HTMLInputElement>("[name=state]", form).value = to;
  find<HTMLInputElement>("[name=back]", form).value += `.${key}.${from}`;
  moves.set(form, { key, from, to, before });

  bring(card, column);
  card.scrollIntoView({ block: "nearest", inline: "nearest" });
  document.body.append(form);
  form.requestSubmit();
}

/** The card before which it will stand: as the last that was changed, it is the first of those that are as urgent. */
function placeIn(column: HTMLElement, card: HTMLElement): HTMLElement | undefined {
  const isDone = isClosed(column.dataset["state"] as IssueState);
  const rank = (one: HTMLElement) => Number(one.dataset["rank"]);
  return all("[data-rank]", column).find((other) => isDone || rank(other) >= rank(card));
}

/** Without a card before which it stands, it is the last one. The heads of both columns count it where it is. */
function put(card: HTMLElement, column: HTMLElement, next?: HTMLElement | null): void {
  count(columnOf(card), -1);
  count(column, 1);
  find(".slips", column).insertBefore(card, next ?? column.querySelector(".slips > .more"));
}

/** To the column in which the site will have it, as one that is on its way there. */
function bring(card: HTMLElement, column: HTMLElement): void {
  if (columnOf(card) !== column) put(card, column, placeIn(column, card));
  card.classList.add(ON_WAY);
}

/** The number in the head of a column follows at once. Where the site counts no further ("100+"), it stays as it is. */
function count(column: HTMLElement, by: number): void {
  const head = find("h3", column);
  const said = head.querySelector(".n");
  const n = Number(said?.textContent ?? 0) + by;
  if (Number.isNaN(n)) return;
  if (said && n > 0) said.textContent = String(n);
  else if (said) said.remove();
  else if (n > 0) {
    const number = make("span", { className: "n" }, String(n));
    // A head that leads to all of its column has an arrow last.
    const arrow = head.querySelector("a > svg:last-child");
    if (arrow) arrow.before(number);
    else head.append(number);
  }
}

function forget(form: HTMLFormElement): void {
  cardOf(moves.get(form)?.key ?? "")?.classList.remove(ON_WAY);
  moves.delete(form);
  form.remove();
}

// An answer can be from before another card was moved. Until that has its own, it stays where it was let go.
document.addEventListener("turned", () => {
  for (const [form, { key, to }] of moves) {
    if (form.ariaBusy !== "true") {
      forget(form);
      continue;
    }
    const [card, column] = [cardOf(key), columnFor(to)];
    if (card && column) bring(card, column);
  }
});

// Nothing has come of it, and the screen is still as it was.
for (const end of ["unsent", "refused"])
  document.addEventListener(end, ({ target }) => {
    const form = target as HTMLFormElement;
    const it = moves.get(form);
    if (!it) return;
    forget(form);
    const [card, column] = [cardOf(it.key), columnFor(it.from)];
    if (card && column) put(card, column, it.before ? column.querySelector(`[data-key="${it.before}"]`) : null);
  });

// --- A move that is taken back ---

/** The card whose move the line at the lower edge takes back just now, and the column to which it returns. */
let comesBack: { key: string; to: string } | undefined;
document.addEventListener("submit", ({ target }) => {
  const form = target as HTMLFormElement;
  const [, key] = /\/issues\/([^/]+)$/.exec(form.action) ?? [];
  const state = form.elements.namedItem("state") as HTMLInputElement | null;
  if (key && state && form.closest(".toast")) comesBack = { key, to: state.value };
});
// It comes to stand first among those that are as urgent, which in a long column can be far from what is in sight: from
// where one looks, it would simply be gone.
document.addEventListener("turned", () => {
  const card = comesBack && cardOf(comesBack.key);
  if (!card || columnOf(card).dataset["state"] !== comesBack?.to) return;
  comesBack = undefined;
  card.scrollIntoView({ block: "nearest", inline: "nearest" });
});
for (const end of ["unsent", "refused"])
  document.addEventListener(end, ({ target }) => {
    if ((target as Element).closest(".toast")) comesBack = undefined;
  });
