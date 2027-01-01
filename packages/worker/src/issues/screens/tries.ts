/**
 * All that is left to try in a project, as only a person can tell how it is (../tries.ts): one thing after the other, for
 * whoever has the phone in their hand. Once they have said how one was, the next one is open.
 */
import { Hono } from "hono";
import { signedIn } from "../../accounts/session.ts";
import type { AppEnv } from "../../core/app.ts";
import { all } from "../../core/sql.ts";
import { around } from "../../fronts/around.ts";
import { chip } from "../../fronts/blocks/pick.ts";
import { inside } from "../../fronts/inside.ts";
import { tryAddress } from "../../fronts/scene.ts";
import { onlyLooks } from "../../ui/comment.ts";
import { type Html, html, type Piece } from "../../ui/html.ts";
import { inLanguages } from "../../ui/lang.ts";
import { count, time, title } from "../../ui/parts.ts";
import { addressAfter, type Screen } from "../../ui/screen.ts";
import { type ToTry, toTryQuery } from "../tries.ts";
import { aboutTry, afterWrong, saysTried, TRY_WORDS, type Tried, tryActs, tryFacts } from "../try-part.ts";
import { ISSUE_SCRIPT } from "./writer.ts";

const WORDS = inLanguages({
  en: {
    nothing: "There is nothing for you to try.",
    devices: "On what",
    any: "On any device",
    of: (issue: string) => `For: ${issue}`,
  },
  ja: {
    nothing: "試すものは、いまはありません。",
    devices: "端末",
    any: "どの端末でも",
    of: (issue) => `課題：${issue}`,
  },
});

export const triesScreen = new Hono<AppEnv>();

triesScreen.get("/p/:project/try", signedIn, async (c) => {
  const { work } = c.var;
  const name = c.req.param("project");
  const [it, left] = await Promise.all([around(c, name), all(work.db, toTryQuery(work, name))]);
  if (it instanceof Response) return it;
  const { screen, project } = it;
  const draw = () => ({
    centre: html`<section class="block to-try-all" data-block="try">${list(left, screen, project.name, c.req.query("on"))}</section>`,
    toast: saysTried(screen),
  });
  return c.html(await inside(it, { at: "try", draw, scripts: [ISSUE_SCRIPT] }));
});

/** In the address: what can be tried on any device. */
const ANY = "*";
const nameOf = (device: string): string => device.toLowerCase() || ANY;

/** What is tried on the same device, as somebody has that one in their hand. */
interface OnDevice {
  device: string;
  those: ToTry[];
}

/**
 * By device, in an order that no answer changes: what is under the finger stays there. What can be tried on any comes last.
 * What one writes "iphone" and another "iPhone" is the same.
 */
function byDevice(left: readonly ToTry[]): OnDevice[] {
  const groups = new Map<string, OnDevice>();
  for (const one of left) {
    const device = one.device ?? "";
    const is = nameOf(device);
    const group = groups.get(is) ?? { device, those: [] };
    group.those.push(one);
    groups.set(is, group);
  }
  const last = ({ device }: OnDevice) => Number(nameOf(device) === ANY);
  return [...groups.values()].sort(
    (a, b) => last(a) - last(b) || nameOf(a.device).localeCompare(nameOf(b.device), "en"),
  );
}

function list(left: readonly ToTry[], screen: Screen, project: string, on?: string): Piece {
  const [t, words] = [WORDS[screen.lang], TRY_WORDS[screen.lang]];
  const groups = byDevice(left);
  const most = Math.max(...groups.map(({ those }) => those.length));
  const shown =
    groups.find(({ device }) => nameOf(device) === on?.toLowerCase()) ??
    groups.find(({ those }) => those.length === most);
  const head = html`<h2>${words.toTry}${count(left.length)}</h2>`;
  if (!shown) return html`${head}<p class="empty">${t.nothing}</p>`;
  const mayWrite = screen.viewer.sessionKind === "full";
  const chips =
    groups.length > 1 &&
    html`<div class="chips" role="group" aria-label="${t.devices}">${groups.map(({ device, those }) =>
      chip({
        href: tryAddress(project, device || ANY),
        name: device || t.any,
        count: those.length,
        current: device === shown.device,
      }),
    )}</div>`;
  return html`${head}<p class="soft">${title(words.stays)}</p>${!mayWrite && onlyLooks(screen)}${chips}<div class="asks">${shown.those.map(
    (one, i) =>
      html`<details class="q" data-key="try:${one.id}"${i ? null : html` open`}><summary class="q-top"><span class="dot"></span><span class="t">${title(one.title)}</span><a class="k" href="/issues/${one.key}">${one.key}</a></summary><div class="in">${opened(one, screen, { project, mayWrite, on: shown.device || ANY })}</div></details>`,
  )}</div>`;
}

interface Shown {
  project: string;
  mayWrite: boolean;
  /** The device that they have in their hand: they stay with it while there is something to try on it. */
  on: string;
}

function opened(one: ToTry, screen: Screen, { project, mayWrite, on }: Shown): Html {
  const t = WORDS[screen.lang];
  const back = (did: Tried) => addressAfter(screen, did, aboutTry(one.key, one.id), { on });
  const [, host] = tryFacts(one);
  return html`<p class="try-when">${title(one.expect)}</p><small class="try-of">${[title(t.of(one.of)), host, time(one.created_at, screen.clock)].map((fact) => fact && html`<span>${fact}</span>`)}</small>${
    mayWrite &&
    tryActs(screen, one, {
      key: one.key,
      project,
      back: { good: back("right"), bad: back(afterWrong(one)) },
      first: true,
    })
  }`;
}
