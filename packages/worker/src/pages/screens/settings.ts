import { Hono } from "hono";
import { fromForm, fromScript, onlyOwner } from "../../accounts/session.ts";
import type { AppEnv } from "../../core/app.ts";
import { audit } from "../../core/audit.ts";
import type { Env } from "../../core/env.ts";
import { Refusal } from "../../core/refusal.ts";
import { backTo, settings } from "../../settings/frame.ts";
import { asset } from "../../ui/assets.ts";
import { item, items, sure } from "../../ui/forms.ts";
import { type Html, html } from "../../ui/html.ts";
import { icon } from "../../ui/icons.ts";
import { bar, saysDone, title } from "../../ui/parts.ts";
import { inTheirWords } from "../../ui/refused.ts";
import type { Screen } from "../../ui/screen.ts";
import { designPages } from "../design.ts";
import { kindsPages } from "../diagram-kinds.ts";
import script from "../index-pages.browser.ts?script";
import { listPages, listProjects } from "../lists.ts";
import { indexPending, pendingPages, semanticOn } from "../semantic.ts";
import { PAGE_SETTINGS_REFUSED, PAGE_SETTINGS_WORDS } from "../settings-words.ts";
import { revokeConnect } from "../store.ts";
import { designPagesOf, kindsOf, writeDesign } from "./design.ts";

/** The parts of the owner's settings that are about pages, at /settings. */
export const pageSettings = new Hono<AppEnv>();
pageSettings.onError(inTheirWords(PAGE_SETTINGS_REFUSED));

// --- How pages are to look and read ---

pageSettings.get("/design", onlyOwner, (c) =>
  settings(c, "design", async (screen) => {
    const { DB } = c.env;
    const [pages, projects, kinds] = await Promise.all([designPages(DB), listProjects(c.var.work), kindsPages(DB)]);
    const names = projects.flatMap(({ project }) => project ?? []).sort((a, b) => a.localeCompare(b));
    const without = [null, ...names].filter((name) => !pages.some(({ project }) => project === name));
    return {
      lead: title(PAGE_SETTINGS_WORDS[screen.lang].design.about),
      body: html`<section>${designPagesOf(screen, pages)}${writeDesign(screen, without)}</section>${kindsOf(screen, kinds)}`,
    };
  }),
);

// --- Pages that ask other sites ---

pageSettings.get("/external", onlyOwner, (c) =>
  settings(c, "external", async (screen) => {
    const t = PAGE_SETTINGS_WORDS[screen.lang].external;
    const pages = await listPages(c.var.work, { connecting: true, limit: 1000 });
    const lines = pages.map(({ id, title: called, allow_connect }) =>
      item({
        sign: icon("page", 18),
        title: html`<a href="/a/${id}">${title(called)}</a>`,
        under: allow_connect,
        acts: sure(screen, { does: t.stop, to: called, says: t.stops, action: `/settings/connect/${id}/revoke` }),
      }),
    );
    return {
      lead: title(t.about),
      body: html`<section>${items(lines, t.none)}</section>`,
      toast: saysDone(screen, t.did),
    };
  }),
);

pageSettings.post("/connect/:id/revoke", onlyOwner, fromForm, async (c) => {
  const id = c.req.param("id");
  await revokeConnect(c.env.DB, id);
  await audit(c.var.work, "artifact.external_access_revoke", { type: "artifact", id });
  return backTo(c, "/settings/external", "stopped");
});

// --- Search by meaning ---

export const INDEX_SCRIPT = asset("index-pages.js", script);

pageSettings.get("/search", onlyOwner, (c) =>
  settings(c, "search", async (screen) => {
    const t = PAGE_SETTINGS_WORDS[screen.lang].search;
    const index = await indexState(c.env);
    if (!index) return { lead: title(t.off), body: null };
    return {
      lead: title(t.on),
      body: html`<section>${howFar(screen, index)}</section>`,
      scripts: index.left > 0 ? [INDEX_SCRIPT] : [],
    };
  }),
);

function howFar({ lang }: Screen, { left, total }: { left: number; total: number }): Html {
  const t = PAGE_SETTINGS_WORDS[lang].search;
  if (!left) return html`<p>${title(t.all(total))}</p>`;
  const done = total - left;
  const words = JSON.stringify({ adding: t.adding, some: t.some("{done}", "{total}"), failed: t.failed });
  return html`<div data-index="${words}"><p aria-live="polite">${t.some(done, total)}</p>${bar(done, total)}<button type="button" class="btn">${t.add(left)}</button></div>`;
}

/** How far the pages can be found by their meaning; undefined where that is off. */
const indexState = async (env: Env) => (semanticOn(env) ? pendingPages(env.DB, 0) : undefined);

/** Adds the next few pages. The script asks again until none is left. */
pageSettings.post("/search/index", onlyOwner, fromScript, async (c) => {
  const { env } = c;
  if (!semanticOn(env)) throw new Refusal(400, "off", "Search by meaning is off.");
  try {
    return c.json(await indexPending(env));
  } catch (error) {
    throw new Refusal(
      503,
      "refused",
      `Workers AI or Vectorize refused: ${String(error).slice(0, 200)}. On the free plan the daily allowance may be used up; try tomorrow.`,
    );
  }
});
