import { Hono } from "hono";
import type { AppEnv } from "../../core/app.ts";
import { listHooks } from "../../issues/hooks.ts";
import { backTo, settings } from "../../settings/frame.ts";
import { copyLine, item, items, sure } from "../../ui/forms.ts";
import { type Html, html } from "../../ui/html.ts";
import { icon } from "../../ui/icons.ts";
import { dayAndHour, form, saysDone, time, title, withCommand } from "../../ui/parts.ts";
import { inTheirWords } from "../../ui/refused.ts";
import type { Screen } from "../../ui/screen.ts";
import { FRAME_WORDS } from "../../ui/words.ts";
import { cancelInvite, inviteBehind, inviteLink, inviteViewer } from "../invites.ts";
import { forgetDeck, revoke } from "../pairing.ts";
import { fromForm, onlyOwner } from "../session.ts";
import { sealedFor, tokenIn } from "../shown.ts";
import {
  type DeviceRow,
  type InviteRow,
  listDevices,
  listUsers,
  listWorkingInvites,
  type UserWithPasskeys,
} from "../store.ts";
import { removeUser } from "../users.ts";
import { ACCOUNT_REFUSED, COMPUTER_WORDS, PEOPLE_WORDS } from "../words.ts";

/** The people of the site and the computers of its agents: two parts of the owner's settings, at /settings. */
export const accountSettings = new Hono<AppEnv>();
accountSettings.onError(inTheirWords(ACCOUNT_REFUSED));

// --- People ---

accountSettings.get("/people", onlyOwner, (c) =>
  settings(c, "people", async (screen) => {
    const { DB: db } = c.env;
    const t = PEOPLE_WORDS[screen.lang];
    const [users, invites] = await Promise.all([listUsers(db), listWorkingInvites(db, new Date().toISOString())]);
    const lines = [...users.map((user) => person(screen, user)), ...invites.map((one) => invite(screen, one))];
    return {
      lead: title(t.see),
      body: html`<section>${items(lines)}${inviteForm(screen)}</section>`,
      toast: saysDone(screen, t.did),
    };
  }),
);

function person(screen: Screen, { id, name, role, passkeys, created_at }: UserWithPasskeys): Html {
  const t = PEOPLE_WORDS[screen.lang];
  const itsMe = id === screen.viewer.userId;
  return item({
    sign: icon("person", 18),
    title: html`${title(name)}${itsMe && html` <span class="tag">${t.you}</span>`}`,
    under: [t[role], t.passkeys(passkeys), html`${t.joined} ${time(created_at, screen.clock)}`],
    acts:
      !itsMe &&
      sure(screen, { does: t.remove, to: name, says: t.removes(name), action: `/settings/users/${id}/remove` }),
  });
}

/**
 * An invite that nobody has used yet. Its link is shown only where it was made (below): here it is known by the time
 * until which it works, and each one is cancelled alone.
 */
function invite(screen: Screen, { token_hash, expires_at }: InviteRow): Html {
  const t = PEOPLE_WORDS[screen.lang];
  return item({
    sign: icon("share", 18),
    title: t.invited,
    under: [t.openAre, html`${t.until} ${dayAndHour(expires_at, screen.clock)}`],
    acts: sure(screen, { does: t.cancel, says: t.cancels, action: `/settings/invites/${token_hash}/revoke` }),
  });
}

const inviteForm = (screen: Screen): Html =>
  form(
    screen,
    "/settings/invites",
    {},
    html`<button class="btn">${icon("plus", 18)}${PEOPLE_WORDS[screen.lang].invite}</button>`,
    { loads: true },
  );

accountSettings.post("/invites", onlyOwner, fromForm, async (c) => {
  const { work, viewer } = c.var;
  const token = await inviteViewer(work, viewer.userId);
  return c.redirect(`/settings/invites/${await sealedFor(work, viewer, "invite", token)}`, 303);
});

/**
 * The screen of an invite that was just made, with its link: at an address of its own (shown.ts), where the browser that
 * made it finds the link again until somebody has used it. Any other address here, and that one when the link is of no
 * use any more, says that there is nothing to show, and makes a new one.
 */
for (const at of ["/invites", "/invites/:sealed"])
  accountSettings.get(at, onlyOwner, async (c) => {
    const { work, viewer } = c.var;
    const token = await tokenIn(work, viewer, "invite", c.req.param("sealed") ?? "");
    const waits = !!token && !!(await inviteBehind(work, token));
    return settings(c, "people", (screen) => {
      const t = PEOPLE_WORDS[screen.lang];
      const back = html`<p class="ways"><a class="more" href="/settings/people">${icon("back", 16)}${t.back}</a></p>`;
      return {
        title: t.invited,
        lead: title(waits ? t.sendIt : t.notShown),
        body: html`<section>${waits ? copyLine(inviteLink(work, token), FRAME_WORDS[screen.lang], undefined, true) : inviteForm(screen)}${back}</section>`,
      };
    });
  });

accountSettings.post("/invites/:id/revoke", onlyOwner, fromForm, async (c) => {
  await cancelInvite(c.var.work, c.req.param("id"));
  return backTo(c, "/settings/people", "cancelled");
});

accountSettings.post("/users/:id/remove", onlyOwner, fromForm, async (c) => {
  const name = await removeUser(c.var.work, c.req.param("id"), c.var.viewer.userId);
  return backTo(c, "/settings/people", "removed", name);
});

// --- Computers ---

const LOGIN = "codesk login";

accountSettings.get("/devices", onlyOwner, (c) =>
  settings(c, "devices", async (screen) => {
    const t = COMPUTER_WORDS[screen.lang];
    const [devices, hooks] = await Promise.all([listDevices(c.env.DB), listHooks(c.env.DB)]);
    const knownTo = (id: string) =>
      hooks.filter((hook) => hook.device_id === id && hook.approved_at).map(({ source }) => source);
    return {
      lead: withCommand(LOGIN, t.may),
      body: html`<section>${items(
        devices.map((device) => computer(screen, device, knownTo(device.id))),
        t.none,
      )}</section>`,
      toast: saysDone(screen, t.did),
    };
  }),
);

function computer(
  screen: Screen,
  { id, name, created_at, last_used_at, deck, takes }: DeviceRow,
  hooks: readonly string[],
): Html {
  const { lang, clock } = screen;
  const t = COMPUTER_WORDS[lang];
  // Where the owner begins a conversation on an issue (issues/work-marks.ts). Only the Deck says it, so it is only taken off here.
  const itsDeck =
    deck &&
    html`<div class="deck-of"><span>${t.deck}</span><span class="its"><code>${deck}</code>${sure(screen, {
      does: t.takeOff,
      to: t.theDeckOf(name),
      says: t.takesOff(name),
      action: `/settings/devices/${id}/deck/remove`,
    })}</span></div>`;
  return item({
    sign: icon("computer", 18),
    title: name,
    under: [
      html`${t.connected} ${time(created_at, clock)}`,
      last_used_at ? html`${t.lastUsed} ${time(last_used_at, clock)}` : t.notUsed,
      takes && t.takes(JSON.parse(takes) as string[]),
    ],
    more: itsDeck,
    acts: sure(screen, {
      does: t.remove,
      to: name,
      says: html`${withCommand(LOGIN, t.removes(name))}${hooks.length ? html` ${title(t.knows(hooks.join(", ")))}` : null}`,
      action: `/settings/devices/${id}/revoke`,
    }),
  });
}

accountSettings.post("/devices/:id/revoke", onlyOwner, fromForm, async (c) => {
  const name = await revoke(c.var.work, c.req.param("id"));
  return backTo(c, "/settings/devices", "removed", name);
});

accountSettings.post("/devices/:id/deck/remove", onlyOwner, fromForm, async (c) => {
  const name = await forgetDeck(c.var.work, c.req.param("id"));
  return backTo(c, "/settings/devices", "undecked", name);
});
