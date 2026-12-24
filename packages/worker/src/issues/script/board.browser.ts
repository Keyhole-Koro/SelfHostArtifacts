/** Another state for an issue, by dragging its card to another column of the board. */
import { all, elementOf, find } from "../../ui/dom.browser.ts";
import { move } from "./states.browser.ts";

let lifted: HTMLElement | undefined;

export function liftCard(card: HTMLElement, { dataTransfer }: DragEvent): void {
  lifted = card;
  dataTransfer!.setData("text/plain", card.dataset["key"]!);
  dataTransfer!.effectAllowed = "move";
  setTimeout(() => card.classList.add("lifted")); // when the browser has its picture of the card
}

export function letCardGo(): void {
  lifted?.classList.remove("lifted");
  lifted = undefined;
  markColumn();
}

/** The column that a card is held over. */
const columnUnder = ({ target }: DragEvent) => lifted && elementOf(target)?.closest<HTMLElement>("[data-column]");

/** Shows into which column the card would fall. */
export function markColumn(under?: HTMLElement | null): void {
  for (const column of all("[data-column]")) column.classList.toggle("over", column === under);
}

export function holdCard(e: DragEvent): void {
  const column = columnUnder(e);
  markColumn(column);
  if (column) e.preventDefault();
}

export function dropCard(e: DragEvent): void {
  const column = columnUnder(e);
  if (!lifted || !column) return;
  e.preventDefault();
  markColumn();
  if (lifted.closest("[data-column]") === column) return;
  find(".cards", column).prepend(lifted);
  void move(lifted.dataset["key"]!, column.dataset["column"]!, lifted);
}
