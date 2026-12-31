import { Hono } from "hono";
import { fromForm, fromScript, onlyOwner } from "../accounts/session.ts";
import type { AppEnv } from "../core/app.ts";
import { sha256Hex } from "../core/encoding.ts";
import { Refusal } from "../core/refusal.ts";
import { jsonBody } from "../core/request.ts";
import { run } from "../core/sql.ts";
import { needIssue } from "../issues/issues.ts";
import { addressIn, backTo } from "../settings/frame.ts";
import { asset } from "../ui/assets.ts";
import { item, items, sure } from "../ui/forms.ts";
import { type Html, html } from "../ui/html.ts";
import { icon } from "../ui/icons.ts";
import { form, time, title } from "../ui/parts.ts";
import { type Screen, visitOf } from "../ui/screen.ts";
import { nextHour } from "../ui/when.ts";
import script from "./bell.browser.ts?script";
import { addBell, type BellRow, removeBell, siteKey, subscriptionSchema, tryBells } from "./bells.ts";
import { MORNING } from "./ring.ts";
import { alarmOf, hush } from "./store.ts";
import { ALARM_WORDS } from "./words.ts";

/** The part of an owner's account that says which of their browsers ring, and what is sent from there and from an alarm. */
export const alarmForms = new Hono<AppEnv>();

export const BELL_SCRIPT = asset("bell.js", script);
const ACCOUNT = "/account";

/** Of a browser the list says by which name our script finds itself in it: its address is nothing to show. */
export async function bellSection(screen: Screen, bells: readonly BellRow[]): Promise<Html> {
  const t = ALARM_WORDS[screen.lang];
  const lines = await Promise.all(
    bells.map(async ({ id, label, created_at, endpoint }) =>
      item({
        sign: icon("bell", 18),
        title: html`${label} <span class="tag" data-bell="${await sha256Hex(endpoint)}" hidden></span>`,
        under: [html`${t.added} ${time(created_at, screen.clock)}`],
        acts: sure(screen, {
          does: t.remove,
          to: label,
          says: t.removes(label),
          action: `${ACCOUNT}/bells/${id}/remove`,
        }),
      }),
    ),
  );
  const tries = form(screen, `${ACCOUNT}/bells/try`, {}, html`<button class="btn flat">${t.try}</button>`);
  return html`<section id="bells"><h3>${t.bells}</h3><p>${title(t.bellsAre)}</p>${items(lines, t.noBells)}<div class="inline"><button class="btn" type="button" data-ring-here>${icon("bell", 18)}${t.ringHere}</button>${bells.length > 0 && tries}</div><p class="trouble w" role="alert" data-ring-trouble></p></section>`;
}

alarmForms.post("/account/bells/key", onlyOwner, fromScript, async (c) =>
  c.json({ key: (await siteKey(c.env.DB, c.env)).publicKey }),
);

alarmForms.post("/account/bells", onlyOwner, fromScript, async (c) => {
  await addBell(c.var.work, c.var.viewer, await jsonBody(c, subscriptionSchema), visitOf(c).clock);
  return c.json({ next: addressIn(c, ACCOUNT, "rings") });
});

alarmForms.post("/account/bells/try", onlyOwner, fromForm, async (c) => {
  const { rang } = await tryBells(c.var.work, c.var.viewer);
  return backTo(c, ACCOUNT, ...((rang ? ["tried", String(rang)] : ["untried"]) as [string, string?]));
});

alarmForms.post("/account/bells/:id/remove", onlyOwner, fromForm, async (c) => {
  await removeBell(c.var.work, c.var.viewer, c.req.param("id"));
  return backTo(c, ACCOUNT, "silent");
});

/** The owner has heard it, and wants to hear no more of it today. It stays where it stands. */
alarmForms.post("/alarms/:key/hush", onlyOwner, fromForm, async (c) => {
  const { db } = c.var.work;
  const issue = await needIssue(c.var.work, c.req.param("key"));
  if (!(await alarmOf(db, issue.id))) throw new Refusal(404, "not_found", "That is no alarm any more.");
  await run(db, hush(issue.id, new Date(nextHour(MORNING, visitOf(c).clock)).toISOString()));
  return c.redirect("/", 303);
});
