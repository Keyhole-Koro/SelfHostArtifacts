/**
 * The panes of a project change their size when others come or go beside them. They glide there instead of jumping
 * (style/base.css).
 */
import { calm, phone } from "./sheets.browser.ts";
import type { How } from "./turn.browser.ts";

const root = document.documentElement;
let gliding: ViewTransition | undefined;

/** Does `change`, which makes one screen into the next. */
export async function glide(from: Element, to: Element, how: How, change: () => void): Promise<void> {
  const isAlreadyThere = how === "back" && isDrawn;
  if (!hasOtherPanes(from, to) || isAlreadyThere || !document.startViewTransition || calm.matches || phone.matches)
    return change();
  root.classList.add("glide");
  gliding = document.startViewTransition(change);
  gliding.ready.catch(() => {}); // The browser had something better to do.
  await gliding.updateCallbackDone;
  void gliding.finished.finally(() => root.classList.remove("glide"));
}

/** Safari draws the way back itself, under a finger that comes from the edge. Then nothing glides there once more. */
let isDrawn = false;
addEventListener("popstate", ({ hasUAVisualTransition }) => {
  isDrawn = hasUAVisualTransition;
});

function hasOtherPanes(from: Element, to: Element): boolean {
  const [project, next] = [from, to].map((root) => root.querySelector(".head > .line > .name")?.getAttribute("href"));
  return !!project && project === next && panesOf(from) !== panesOf(to);
}
const panesOf = (root: Element) => root.querySelector(".proj")?.className;

/**
 * Meanwhile the browser shows a picture of the panes, and a press on them is one on the root of the page. The panes are in
 * their place at once then, and what lies there is pressed. Under a finger the browser finds that by itself.
 */
let pressed: HTMLElement | null = null;
const at = ({ clientX, clientY }: MouseEvent) => document.elementFromPoint(clientX, clientY) as HTMLElement | null;
root.addEventListener("pointerdown", (event) => {
  if (event.target !== root) return;
  gliding?.skipTransition();
  pressed = at(event);
});
root.addEventListener("click", (event) => {
  if (event.target === root && event.isTrusted && pressed === at(event)) pressed?.click();
});
