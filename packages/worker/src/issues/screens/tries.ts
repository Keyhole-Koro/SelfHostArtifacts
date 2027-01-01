/**
 * All that is left to try in a project, as only a person can tell how it is (../tries.ts): one thing after the other, for
 * whoever has the phone in their hand. Once they have said how one was, the next one is open.
 */
import { issueRef } from "@codesk/shared";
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
import { count, form, time, title, toast } from "../../ui/parts.ts";
import { addressAfter, justDone, type Screen } from "../../ui/screen.ts";
import { FRAME_WORDS } from "../../ui/words.ts";
import { isReceived, type ToTry, toTryQuery } from "../tries.ts";
import { TRY_WORDS, tryActs, tryFacts } from "../try-part.ts";
import { ISSUE_SCRIPT } from "./writer.ts";

const WORDS = inLanguages({
  en: {
    nothing: "There is nothing for you to try.",
    devices: "On what",
    any: "On any device",
    of: (issue: string) => `For: ${issue}`,
    good: "You said that it is right",
    bad: (key: string) => `What is not right stands in ${key} now`,
    returned: (key: string) => `${key} is given back`,
  },
  ja: {
    nothing: "試すものは、いまはありません。",
    devices: "端末",
    any: "どの端末でも",
    of: (issue) => `課題：${issue}`,
    good: "「よい」と答えました",
    bad: (key) => `${key}に書きました`,
    returned: (key) => `${key}を戻しました`,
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
    toast: done(screen),
  });
  return c.html(await inside(it, { at: "try", draw, scripts: [ISSUE_SCRIPT] }));
});

/** What is tried on the same device, as somebody has that one in their hand. */
interface OnDevice {
  device: string;
  those: ToTry[];
}

/** By device, that with the most first. What one writes "iphone" and another "iPhone" is the same. */
function byDevice(left: readonly ToTry[]): OnDevice[] {
  const groups = new Map<string, OnDevice>();
  for (const one of left) {
    const device = one.device ?? "";
    const is = device.toLowerCase();
    const group = groups.get(is) ?? { device, those: [] };
    group.those.push(one);
    groups.set(is, group);
  }
  return [...groups.values()].sort((a, b) => b.those.length - a.those.length);
}

function list(left: readonly ToTry[], screen: Screen, project: string, on?: string): Piece {
  const [t, words] = [WORDS[screen.lang], TRY_WORDS[screen.lang]];
  const groups = byDevice(left);
  const shown = groups.find(({ device }) => device.toLowerCase() === on?.toLowerCase()) ?? groups[0];
  const head = html`<h2>${words.toTry}${count(left.length)}</h2>`;
  if (!shown) return html`${head}<p class="empty">${t.nothing}</p>`;
  const mayWrite = screen.viewer.sessionKind === "full";
  const chips =
    groups.length > 1 &&
    html`<div class="chips" role="group" aria-label="${t.devices}">${groups.map(({ device, those }) =>
      chip({
        href: tryAddress(project, device),
        name: device || t.any,
        count: those.length,
        current: device === shown.device,
      }),
    )}</div>`;
  return html`${head}<p class="soft">${title(words.stays)}</p>${!mayWrite && onlyLooks(screen)}${chips}<div class="asks">${shown.those.map(
    (one, i) =>
      html`<details class="q" data-key="try:${one.id}"${i ? null : html` open`}><summary class="q-top"><span class="dot"></span><span class="t">${title(one.title)}</span><a class="k" href="/issues/${one.key}">${one.key}</a></summary><div class="in">${opened(one, screen, project, mayWrite)}</div></details>`,
  )}</div>`;
}

function opened(one: ToTry, screen: Screen, project: string, mayWrite: boolean): Html {
  const t = WORDS[screen.lang];
  const back = (what: string) => addressAfter(screen, what, `${one.key}.${one.id}`);
  const bad = isReceived(one) ? "returned" : "wrong"; // (tried() in ../tries.ts)
  const [, host] = tryFacts(one);
  return html`<p class="try-when">${title(one.expect)}</p><small class="try-of">${[title(t.of(one.of)), host, time(one.created_at, screen.clock)].map((fact) => fact && html`<span>${fact}</span>`)}</small>${
    mayWrite &&
    tryActs(screen, one, { key: one.key, project, back: { good: back("right"), bad: back(bad) }, first: true })
  }`;
}

/** The line that says what was just done, and can take it back: what it was about is not in the list any more. */
function done(screen: Screen): Piece {
  const { what, about = "" } = justDone(screen) ?? {};
  const [key = "", id = ""] = about.split(".");
  if (!issueRef(key) || !/^\w+$/.test(id)) return undefined;
  const t = WORDS[screen.lang];
  const says = what === "right" ? t.good : what === "wrong" ? t.bad(key) : what === "returned" && t.returned(key);
  if (!says) return undefined;
  const undo = form(
    screen,
    `/issues/${key}/tries/${id}`,
    { take_back: 1, back: addressAfter(screen, "undone") },
    html`<button>${FRAME_WORDS[screen.lang].undo}</button>`,
  );
  return toast(says, undo);
}
