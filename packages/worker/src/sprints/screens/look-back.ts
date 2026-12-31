import { type Html, html } from "../../ui/html.ts";
import { title } from "../../ui/parts.ts";
import { type Moment, type Spent, spentIn } from "../times.ts";
import { SPRINT_WORDS } from "../words.ts";
import { howLong } from "./pieces.ts";
import type { Run } from "./run.ts";

const PARTS = ["answers", "work", "review"] as const;

/** What took the time, once all of it is done. Whom something waited for is not said: it is about how one works together. */
export function lookBack({ it, sprint, stories }: Run, moments: readonly Moment[]): Html {
  const { screen } = it;
  const t = SPRINT_WORDS[screen.lang];
  const until = sprint.ended_at ?? new Date(screen.clock.now).toISOString();
  const spent = spentIn(moments, sprint.started_at!, until);
  const most = PARTS.reduce((a, b) => (spent[b] > spent[a] ? b : a));
  const done = stories.filter(({ state }) => state === "done").length;
  const numbers = html`<dl class="numbers"><div><dt>${t.received}</dt><dd>${done}</dd></div><div><dt>${t.returned}</dt><dd>${spent.returned}</dd></div></dl>`;
  // What is told as no minute at all has no bar either.
  const isTold = (part: (typeof PARTS)[number]) => Math.round(spent[part] / 6e4) > 0;
  const line = (part: keyof Spent & (typeof PARTS)[number]) =>
    html`<div><dt>${t.spent[part]}</dt><dd><i style="width:${isTold(part) ? Math.max(1, Math.round((spent[part] / spent[most]) * 100)) : 0}%"${part === most && html` class="most"`}></i><span>${howLong(spent[part], screen.lang)}</span></dd></div>`;
  return html`<section class="block" data-block="back"><h2>${t.back}</h2>${numbers}${
    isTold(most) &&
    html`<div class="part spent"><h3>${title(t.longest[most])}</h3><dl>${[...PARTS].sort((a, b) => spent[b] - spent[a]).map(line)}</dl><p class="soft">${title(t.together)}</p></div>`
  }</section>`;
}
