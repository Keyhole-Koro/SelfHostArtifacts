/**
 * Links that are carried to where they are to open: out of a page's frame, whose script tells how the pointer moves
 * there, or out of a list on the screen. On a narrow desk nothing is carried: there is no room beside the page.
 */
import { carry as carryAll, type Point } from "../../ui/carry.browser.ts";
import type { Lang } from "../../ui/lang.ts";
import { open } from "./actions.browser.ts";
import type { Drop } from "./arrange.ts";
import type { Desk } from "./desk.browser.ts";
import { hideName, hold, letGo, showDrop, showName } from "./held.browser.ts";
import { fileName, type Item, type PageItem, pageOfPath } from "./items.ts";
import type { Sheet } from "./state.ts";
import { PAPER_WORDS } from "./words.ts";

const t = PAPER_WORDS[document.documentElement.lang as Lang];

/** What is carried out of a frame. */
let carry: { desk: Desk; from: Sheet; name: string; drop?: Drop | undefined } | undefined;
let silence: ReturnType<typeof setTimeout> | undefined;

/** The page that it is carried out of has to go on hearing of the pointer. */
export function startCarry(desk: Desk, item: Item, label: unknown, from: Sheet): void {
  const end = (done: boolean) => {
    const drop = carry?.drop;
    carry = undefined;
    clearTimeout(silence);
    if (done && drop) open(desk, item, drop.place);
  };
  hold({ desk, of: from, end });
  const name = typeof label === "string" ? label.trim().slice(0, 80) : "";
  carry = { desk, from, name: name || ("pdf" in item ? fileName(item.pdf) : t.page) };
  waitForNews();
}
/** What is carried from a sheet is at a point now. */
export function moveCarry({ x, y }: Point, from: Sheet): void {
  if (carry?.from !== from) return;
  waitForNews();
  const { desk, name } = carry;
  const bounds = desk.area.getBoundingClientRect();
  carry.drop = desk.dropUnder(x, y);
  showDrop(desk, carry.drop, "opens");
  if (carry.drop) showName(name, x, y, bounds);
  else hideName();
}
/** It is let go where it was last (`done`), or not carried any longer. */
export function endCarry(from: Sheet, done = false): void {
  if (carry?.from === from) letGo(done);
}

// Only the page in the frame knows what the pointer does, and it may never say that this is over. It is, when nothing has
// been heard for a while, when another page loads there, and when the pointer is pressed here.
function waitForNews(): void {
  clearTimeout(silence);
  silence = setTimeout(() => letGo(), 15_000);
}
document.addEventListener("load", ({ target }) => carry && target === carry.desk.frameOf(carry.from) && letGo(), true);
document.addEventListener("pointerdown", () => carry && letGo(), true);

/** The links to pages that stand around the desk, each with the row that it is in. The buttons there stay. */
export function carryFromLists(desk: Desk): void {
  const itemIn = (thing: Element | null): PageItem | undefined => {
    const link = thing?.matches("a") ? thing : thing?.querySelector("a[href]");
    return pageOfPath(link?.getAttribute("href"));
  };
  carryAll<Drop>(
    {
      taken(pressed) {
        if (desk.isNarrow || desk.area.contains(pressed)) return undefined;
        const thing = pressed.closest<HTMLElement>(".row") ?? pressed.closest<HTMLElement>("a[href]:not(.tool, .btn)");
        return itemIn(thing) && thing;
      },
      placeAt: ({ x, y }) => desk.dropUnder(x, y),
      show: (drop) => showDrop(desk, drop, "opens"),
      scrollers: () => [],
      land: (thing, { place }) => open(desk, itemIn(thing)!, place),
    },
    desk.stage.over,
  );
}
