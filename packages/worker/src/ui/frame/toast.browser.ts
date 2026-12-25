/** The line at the lower edge: what was just done, or what did not work. */
import { all, make } from "../dom.browser.ts";

let going: ReturnType<typeof setTimeout> | undefined;

/** The line stands above the bar that is there, and goes by itself, unless its button has the focus. */
export function toast(): void {
  clearTimeout(going);
  const line = document.querySelector<HTMLElement>(".toast");
  if (!line) return;
  const under = all(".mode, .dock").find((bar) => getComputedStyle(bar).display !== "none");
  if (under) line.style.bottom = `${innerHeight - under.getBoundingClientRect().top + 12}px`;
  const wait = () => {
    going = setTimeout(
      () => (line.contains(document.activeElement) ? wait() : line.remove()),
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
