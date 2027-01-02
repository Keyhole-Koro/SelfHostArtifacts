import { type Html, html, type Piece } from "../ui/html.ts";
import { form, more, time, title } from "../ui/parts.ts";
import type { Screen } from "../ui/screen.ts";
import { timeOfDay } from "../ui/when.ts";
import { FRAME_WORDS } from "../ui/words.ts";
import { firstLine } from "./says.ts";
import type { AlarmRow } from "./store.ts";
import { ALARM_WORDS } from "./words.ts";

/**
 * What cannot wait, in full, at the top of home; every other screen has a line of it (ui/frame.ts). With a red edge it goes
 * on by itself. Red all over, it waits for the owner. It has no way to be sent away, only to ring no more for today: it goes
 * once it is over.
 */
export function band(alarms: readonly AlarmRow[], screen: Screen): Piece {
  if (!alarms.length) return null;
  const t = ALARM_WORDS[screen.lang];
  const silent = !alarms[0]!.heard && screen.viewer.sessionKind === "full";
  return html`<section class="alarms" aria-label="${FRAME_WORDS[screen.lang].alarms}">${alarms.map((alarm) => one(alarm, screen))}${
    silent && html`<p class="silent">${title(t.silent)} ${more("/account#bells", t.letRing)}</p>`
  }</section>`;
}

function one(alarm: AlarmRow, screen: Screen): Html {
  const { key, title: called, project, since, waits, asks, begun, step, pull, at_pull } = alarm;
  const { lang, clock } = screen;
  const t = ALARM_WORDS[lang];
  const [before, after] = t.since;
  const says = waits ? (asks === null ? t.toReceive : firstLine(asks)) : (step ?? (begun ? t.goesOn : t.notBegun));
  const there = pull && html`<a class="btn" href="${pull}">${t.openPull(/\d+$/.exec(pull)![0])}</a>`;
  const go =
    (at_pull && there) ||
    html`<a class="btn" href="/issues/${key}${asks === null ? "" : "#ask"}">${asks === null ? t.look : t.answer}</a>`;
  return html`<article class="alarm${waits ? " yours" : ""}"><p class="top"><span class="kind">${FRAME_WORDS[lang].alarms}</span><span class="of">${project}</span><span class="age">${before}${time(since, clock)}${after}</span></p><h2><a href="/issues/${key}">${title(called)}</a></h2><p class="says">${title(says)}</p>${
    waits
      ? html`<div class="acts">${go}${hushing(alarm, screen)}</div>`
      : step && html`<p class="rest">${title(t.nothing)}</p>${there && html`<div class="acts">${there}</div>`}`
  }</article>`;
}

/** What waits rings again until somebody comes. Whoever has heard it can have it silent for the rest of the day. */
function hushing({ key, heard, quiet_until }: AlarmRow, screen: Screen): Piece {
  if (!heard) return null;
  const t = ALARM_WORDS[screen.lang];
  if (quiet_until && Date.parse(quiet_until) > screen.clock.now)
    return html`<span class="hushed">${t.hushed(timeOfDay(quiet_until, screen.clock))}</span>`;
  if (screen.viewer.sessionKind !== "full") return null;
  return form(screen, `/alarms/${key}/hush`, {}, html`<button class="btn flat">${t.hush}</button>`);
}
