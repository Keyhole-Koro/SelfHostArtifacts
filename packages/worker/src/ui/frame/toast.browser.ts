/** The line at the lower edge: what was just done, or what did not work. */
import { all, make } from "../dom.browser.ts";

let going: ReturnType<typeof setTimeout> | undefined;

const lineNow = () => document.querySelector<HTMLElement>(".toast");

/** It stands above a bar that it would cover, and above the field in which one writes, unless that leaves no room there. */
function clear(): void {
  const line = lineNow();
  if (!line) return;
  line.style.bottom = "";
  const place = line.getBoundingClientRect();
  const covered = all(".mode, .dock, .tell, :is(.write, .writer):focus-within")
    .map((bar) => bar.getBoundingClientRect())
    .filter((bar) => bar.left < place.right && bar.right > place.left)
    .filter((bar) => bar.top < place.bottom && bar.bottom > place.top)
    .filter((bar) => bar.top > place.height + 24);
  if (covered.length) line.style.bottom = `${innerHeight - Math.min(...covered.map(({ top }) => top)) + 12}px`;
}
// As soon as the field is in sight. Whoever leaves it to press the line finds that where it was.
document.addEventListener("focusin", ({ target }) => {
  if ((target as Element).closest(".write, .writer")) requestAnimationFrame(clear);
});

/** It goes by itself, unless something in it has the focus or is open. */
export function toast(): void {
  clearTimeout(going);
  const line = lineNow();
  if (!line) return;
  clear();
  const wait = () => {
    going = setTimeout(
      () => (line.contains(document.activeElement) || line.querySelector("[open]") ? wait() : line.remove()),
      line.querySelector("button, a") ? 8000 : 4000,
    );
  };
  wait();
}

/** Says something that no screen says. `act` is what can be done about it. */
export function say(text: string, act?: HTMLElement): void {
  document.querySelector(".toast")?.remove();
  const words = make("span", { className: "w" }, text.trim().slice(0, 300));
  const line = make("div", { className: "toast", role: "status" }, make("p", {}, words));
  if (act) line.append(act);
  document.querySelector(".app")?.append(line);
  document.dispatchEvent(new Event("said"));
  toast();
}
