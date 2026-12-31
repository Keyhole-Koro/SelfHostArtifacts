import { shortened } from "../core/text.ts";
import { type Html, html, type Piece } from "../ui/html.ts";
import { time, title } from "../ui/parts.ts";
import type { Screen } from "../ui/screen.ts";
import { FRAME_WORDS } from "../ui/words.ts";
import type { AlarmRow } from "./store.ts";
import { ALARM_WORDS } from "./words.ts";

/**
 * What cannot wait, in full, at the top of home; every other screen has a line of it (ui/frame.ts). With a red edge it goes
 * on by itself. Red all over, it waits for the owner. It has no way to be sent away: it goes once it is over.
 */
export const band = (alarms: readonly AlarmRow[], screen: Screen): Piece =>
  alarms.length > 0 &&
  html`<section class="alarms" aria-label="${FRAME_WORDS[screen.lang].alarms}">${alarms.map((alarm) => one(alarm, screen))}</section>`;

function one({ key, title: called, project, since, waits, asks, begun }: AlarmRow, { lang, clock }: Screen): Html {
  const t = ALARM_WORDS[lang];
  const [before, after] = t.since;
  const says = waits ? (asks === null ? t.toReceive : firstLine(asks)) : begun ? t.goesOn : t.notBegun;
  const go = html`<p class="acts"><a class="btn" href="/issues/${key}${asks === null ? "" : "#ask"}">${asks === null ? t.look : t.answer}</a></p>`;
  return html`<article class="alarm${waits ? " yours" : ""}"><p class="top"><span class="kind">${FRAME_WORDS[lang].alarms}</span><span class="of">${project}</span><span class="age">${before}${time(since, clock)}${after}</span></p><h2><a href="/issues/${key}">${title(called)}</a></h2><p class="says">${title(says)}</p>${waits ? go : null}</article>`;
}

/** What a question asks, without the marks of its Markdown. */
const firstLine = (markdown: string): string => {
  const line = markdown.split("\n").find((one) => /[\p{L}\p{N}]/u.test(one)) ?? "";
  return shortened(line.replace(/^[\s#>*-]+|[*`_]+/g, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1"), 140);
};
