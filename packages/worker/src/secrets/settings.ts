import { Hono } from "hono";
import { fromForm, onlyOwner } from "../accounts/session.ts";
import type { AppEnv } from "../core/app.ts";
import { backTo, saysDone, settings } from "../settings/frame.ts";
import { item, items, sure } from "../ui/forms.ts";
import { type Html, html } from "../ui/html.ts";
import { icon } from "../ui/icons.ts";
import { time, withCommand } from "../ui/parts.ts";
import type { Screen } from "../ui/screen.ts";
import { deleteSecret, inLife, statusOf } from "./secrets.ts";
import { newestSecrets, type SecretRow } from "./store.ts";
import { SECRET_SETTINGS_WORDS } from "./words.ts";

/** The part of the owner's settings about links that hand over a secret, at /settings/secrets. */
export const secretSettings = new Hono<AppEnv>();

secretSettings.get("/", onlyOwner, (c) =>
  settings(c, "secrets", async (screen) => {
    const t = SECRET_SETTINGS_WORDS[screen.lang];
    const secrets = await newestSecrets(c.env.DB, 50);
    return {
      lead: withCommand("artifact secret", t.about),
      body: html`<section>${items(
        secrets.map((secret) => link(screen, secret)),
        t.none,
      )}</section>`,
      toast: saysDone(screen, t.did),
    };
  }),
);

function link(screen: Screen, secret: SecretRow): Html {
  const { lang, clock } = screen;
  const t = SECRET_SETTINGS_WORDS[lang];
  const { id, label, mode, created_at, claimed_at, claim_ip, expires_at } = secret;
  const status = statusOf(secret);
  return item({
    sign: icon("key", 18),
    title: label,
    under: [
      // What is shared has been encrypted for a browser as soon as one opens the link.
      t.status[mode === "share" && status === "sealed" ? "claimed" : status],
      html`${t.made} ${time(created_at, clock)}`,
      claimed_at && html`${t.opened} ${time(claimed_at, clock)}${claim_ip && html` (${claim_ip})`}`,
      inLife(secret) && html`${t.until} ${time(expires_at, clock)}`,
    ],
    acts:
      inLife(secret) &&
      sure(screen, { does: t.delete, to: label, says: t.deletes, action: `/settings/secrets/${id}/delete` }),
  });
}

secretSettings.post("/:id/delete", onlyOwner, fromForm, async (c) => {
  await deleteSecret(c.var.work, c.req.param("id"), "owner");
  return backTo(c, "/settings/secrets", "deleted");
});
