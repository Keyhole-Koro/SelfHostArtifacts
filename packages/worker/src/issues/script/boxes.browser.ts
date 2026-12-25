/** The boxes in a description, which are ticked for everybody (data-box is the line that one stands in). */
import { all, find } from "../../ui/dom.browser.ts";

interface Tick {
  line: string;
  text: string;
  done: boolean;
}

/** Those that the site has not been told of yet. It is told of one after the other, by a form that waits for its answer. */
let ticks: Tick[] = [];

const tickOf = ({ dataset, checked }: HTMLInputElement): Tick => ({
  line: dataset["box"]!,
  text: dataset["text"]!,
  done: checked,
});

export function tick(box: HTMLInputElement): void {
  ticks.push(tickOf(box));
  sendNext();
}

function sendNext(): void {
  const form = document.querySelector<HTMLFormElement>("[data-ticks] form");
  const [next] = ticks;
  if (!form || !next || form.ariaBusy === "true") return;
  ticks.shift();
  const values = { line: next.line, text: next.text, done: next.done ? "1" : "0" };
  for (const [name, value] of Object.entries(values)) find<HTMLInputElement>(`[name=${name}]`, form).value = value;
  form.requestSubmit();
}

/** The screen is another one now: it shows what the site knows, and what it will be told next. */
export function showBoxes(): void {
  for (const box of all<HTMLInputElement>("input[data-box]")) {
    const { line, text } = tickOf(box);
    box.checked = ticks.findLast((one) => one.line === line && one.text === text)?.done ?? box.defaultChecked;
  }
  sendNext();
}

/** The site cannot be told. */
export function forgetTicks(): void {
  ticks = [];
  showBoxes();
}
