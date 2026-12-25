import { Hono } from "hono";
import type { AppEnv } from "../../core/app.ts";
import { listHooks } from "../../issues/hooks.ts";
import { backTo, settings } from "../../settings/frame.ts";
import { copyLine, item, items, sure } from "../../ui/forms.ts";
import { type Html, html } from "../../ui/html.ts";
import { icon } from "../../ui/icons.ts";
import { form, saysDone, time, title, withCommand } from "../../ui/parts.ts";
import type { Screen } from "../../ui/screen.ts";
import { FRAME_WORDS } from "../../ui/words.ts";
import { cancelInvites, inviteViewer } from "../invites.ts";
import { revoke } from "../pairing.ts";
import { fromForm, onlyOwner } from "../session.ts";
import { countWorkingInvites, type DeviceRow, listDevices, listUsers, type UserWithPasskeys } from "../store.ts";
import { removeUser } from "../users.ts";
import { COMPUTER_WORDS, PEOPLE_WORDS } from "../words.ts";

/** The people of the site and the computers of its agents: two parts of the owner's settings, at /settings. */
export const accountSettings = new Hono<AppEnv>();

// --- People ---

accountSettings.get("/people", onlyOwner, (c) =>
  settings(c, "people", async (screen) => {
    const { DB: db } = c.env;
    const t = PEOPLE_WORDS[screen.lang];
    const [users, invites] = await Promise.all([listUsers(db), countWorkingInvites(db, new Date().toISOString())]);
    const lines = users.map((user) => person(screen, user));
    if (invites > 0) {
      const cancel = sure(screen, { does: t.cancel, says: t.cancels, action: "/settings/invites/revoke" });
      lines.push(item({ sign: icon("share", 18), title: t.open(invites), under: [t.openAre], acts: cancel }));
    }
    const invite = html`<button class="btn">${icon("plus", 18)}${t.invite}</button>`;
    return {
      lead: title(t.see),
      body: html`<section>${items(lines)}${form(screen, "/settings/invites", {}, invite, { loads: true })}</section>`,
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

accountSettings.post("/invites", onlyOwner, fromForm, async (c) => {
  const url = await inviteViewer(c.var.work, c.var.viewer.userId);
  return settings(c, "people", ({ lang }) => {
    const t = PEOPLE_WORDS[lang];
    return {
      title: t.invited,
      lead: title(t.sendIt),
      body: html`<section>${copyLine(url, FRAME_WORDS[lang])}<p class="ways"><a class="more" href="/settings/people">${icon("back", 16)}${t.back}</a></p></section>`,
    };
  });
});

accountSettings.post("/invites/revoke", onlyOwner, fromForm, async (c) => {
  await cancelInvites(c.var.work);
  return backTo(c, "/settings/people", "cancelled");
});

accountSettings.post("/users/:id/remove", onlyOwner, fromForm, async (c) => {
  const name = await removeUser(c.var.work, c.req.param("id"), c.var.viewer.userId);
  return backTo(c, "/settings/people", "removed", name);
});

// --- Computers ---

const LOGIN = "artifact login";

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

function computer(screen: Screen, { id, name, created_at, last_used_at }: DeviceRow, hooks: readonly string[]): Html {
  const { lang, clock } = screen;
  const t = COMPUTER_WORDS[lang];
  return item({
    sign: icon("computer", 18),
    title: name,
    under: [
      html`${t.connected} ${time(created_at, clock)}`,
      last_used_at ? html`${t.lastUsed} ${time(last_used_at, clock)}` : t.notUsed,
    ],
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
