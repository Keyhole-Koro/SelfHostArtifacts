import { Hono } from "hono";
import { requireSameOriginForm, requireViewer } from "../accounts/session.ts";
import type { AppEnv } from "../core/app.ts";
import { CsrfField, formatTime, Time } from "../ui/layout.tsx";
import { deleteSecret, inLife, statusOf } from "./secrets.ts";
import type { SecretRow } from "./store.ts";

/** The button that the owner has for each link. At /settings/secrets. */
export const secretSettings = new Hono<AppEnv>();

secretSettings.post("/:id/delete", requireViewer("root", true), requireSameOriginForm(), async (c) => {
  await deleteSecret(c.var.work, c.req.param("id"), "owner");
  return c.redirect("/settings#secrets", 303);
});

const LABEL = {
  waiting: "Not opened",
  claimed: "Opened",
  sealed: "Sent",
  received: "Received",
  deleted: "Deleted",
  expired: "Expired",
} as const;

/** The part about handed-over secrets on the owner's settings page. */
export function SecretsSection({ secrets, csrf }: { secrets: SecretRow[]; csrf: string }) {
  return (
    <section class="section" id="secrets">
      <div class="section-head">
        <div>
          <h2>Secrets</h2>
          <p>
            Links made with <code>artifact secret request</code> or <code>artifact secret share</code>. Only the
            recipient's browser can decrypt; this list shows who opened each link. Ended ones are kept here for 30 days
            without their contents.
          </p>
        </div>
      </div>
      <ul class="rows">
        {secrets.length === 0 && <li class="empty">No secret requests yet.</li>}
        {secrets.map((secret) => (
          <Secret secret={secret} csrf={csrf} />
        ))}
      </ul>
    </section>
  );
}

function Secret({ secret, csrf }: { secret: SecretRow; csrf: string }) {
  const status = statusOf(secret);
  const shared = secret.mode === "share";
  return (
    <li>
      <div class="main">
        <div class="title">
          {secret.label}{" "}
          <span class={`badge ${status === "sealed" || status === "claimed" ? "accent" : ""}`}>
            {/* A share link has been encrypted for a browser as soon as one opens it. */}
            {shared && status === "sealed" ? "Opened" : LABEL[status]}
          </span>
          {shared && <span class="badge">Share link</span>}
        </div>
        <div class="desc">
          Created <Time iso={secret.created_at} />
          {secret.claimed_at && (
            <>
              {" · opened "}
              <Time iso={secret.claimed_at} />
              {secret.claim_ip ? ` from ${secret.claim_ip}` : ""}
            </>
          )}
          {inLife(secret) ? ` · expires ${formatTime(secret.expires_at)}` : ""}
        </div>
      </div>
      <div class="side">
        {inLife(secret) && (
          <form class="inline" method="post" action={`/settings/secrets/${secret.id}/delete`}>
            <CsrfField token={csrf} />
            <button class="danger" type="submit">
              Delete
            </button>
          </form>
        )}
      </div>
    </li>
  );
}
