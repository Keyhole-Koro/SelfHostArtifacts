/** The line at the lower edge: what was just done, or what did not work. */
import { all, make } from "../dom.browser.ts";

let going: ReturnType<typeof setTimeout> | undefined;

/**
 * The line stands above a bar or a field that it would cover, and goes by itself, unless something in it has the focus or
 * is open.
 */
export function toast(): void {
  clearTimeout(going);
  const line = document.querySelector<HTMLElement>(".toast");
  if (!line) return;
  const place = line.getBoundingClientRect();
  const covered = all(".mode, .dock, .tell")
    .map((bar) => bar.getBoundingClientRect())
    .filter((bar) => bar.left < place.right && bar.right > place.left)
    .filter((bar) => bar.top < place.bottom && bar.bottom > place.top);
  if (covered.length) line.style.bottom = `${innerHeight - Math.min(...covered.map(({ top }) => top)) + 12}px`;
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
