import { expect, it } from "@codesk/testing";
import { run, sql } from "../src/core/sql.ts";
import { app } from "../src/index.ts";
import { createDevice, ORIGIN, publish, sessionCookie } from "./support/helpers.ts";
import { env, SELF } from "./support/runtime.ts";

/**
 * What each form answers, in this order: without a session, with one that only looks, to a viewer, to the owner from
 * another site, and to the owner without the form's token. A new form is written down here beside the others that ask for
 * the same. What is signed (/api, /hooks) and what is only for one page's public link (/s) is not among them.
 */
const FORMS: Record<string, string[]> = {
  // Only the owner, or whoever may change the page.
  "login login 403 403 403": [
    "POST /a/:id/access",
    "POST /a/:id/access/people",
    "POST /a/:id/access/remove",
    "POST /a/:id/edit",
    "POST /a/:id/files",
    "POST /a/:id/labels",
    "POST /a/:id/order",
    "POST /a/:id/parent",
    "POST /a/:id/presence",
    "POST /a/:id/project",
    "POST /a/:id/share",
    "POST /a/:id/share/off",
    "POST /a/:id/share/reset",
    "POST /a/:id/trash",
    "POST /a/:id/versions",
    "POST /account/bells",
    "POST /account/bells/:id/remove",
    "POST /account/bells/key",
    "POST /account/bells/try",
    "POST /alarms/:key/hush",
    "POST /issues/:key/delete",
    "POST /issues/:key/doer",
    "POST /issues/:key/receiver",
    "POST /issues/:key/reviewed",
    "POST /issues/:key/sprint",
    "POST /issues/new",
    "POST /p/:project/front/arrange",
    "POST /p/:project/front/changes/:n/:deed",
    "POST /p/:project/front/standard",
    "POST /p/:project/front/wishes",
    "POST /p/:project/front/wishes/:id/delete",
    "POST /p/:project/plan/goal",
    "POST /p/:project/plan/start",
    "POST /pair/:code",
    "POST /projects/:name",
    "POST /projects/:name/hooks",
    "POST /projects/:name/hooks/approve",
    "POST /projects/:name/hooks/end",
    "POST /projects/:name/hooks/refuse",
    "POST /projects/:name/issues",
    "POST /projects/:name/members",
    "POST /projects/:name/members/remove",
    "POST /projects/:name/milestones",
    "POST /projects/:name/milestones/delete",
    "POST /projects/:name/runs/approve",
    "POST /projects/:name/runs/end",
    "POST /projects/:name/runs/refuse",
    "POST /settings/connect/:id/revoke",
    "POST /settings/devices/:id/deck/remove",
    "POST /settings/devices/:id/revoke",
    "POST /settings/invites",
    "POST /settings/invites/:id/revoke",
    "POST /settings/search/index",
    "POST /settings/secrets/:id/delete",
    "POST /settings/trash/issues/:id/restore",
    "POST /settings/trash/pages/:id/restore",
    "POST /settings/users/:id/remove",
  ],
  // Everybody who may see the thing; there is none here.
  "login login 404 403 403": [
    "POST /a/:id/comments/:cid/delete",
    "POST /a/:id/comments/:cid/resolve",
    "POST /issues/:key",
    "POST /issues/:key/accept",
    "POST /issues/:key/box",
    "POST /issues/:key/comments",
    "POST /issues/:key/comments/:id",
    "POST /issues/:key/comments/:id/delete",
    "POST /issues/:key/comments/:id/leave",
    "POST /issues/:key/return",
    "POST /issues/:key/tries/:id",
    "POST /watch",
  ],
  // Everybody who is signed in; the form says too little here.
  "login login 400 403 403": [
    "POST /a/:id/comments",
    "POST /account/name",
    "POST /account/passkeys/:id/remove",
    "POST /account/passkeys/verify",
    "POST /issues/files",
    "POST /issues/preview",
    "POST /new",
  ],
  "login login 200 403 403": ["DELETE /a/:id/presence", "POST /account/passkeys/options"],
  "login login 303 403 403": [
    "POST /account/phone-link",
    "POST /account/sessions/revoke-others",
    "POST /notifications/read",
    "POST /notifications/unread",
  ],
  // A session that only looks may do this too.
  "login 400 400 403 403": ["POST /a/:id/lease"],
  // Whoever comes to sign in, with an invite or for a secret.
  "200 200 200 403 200": ["POST /auth/passkey/login/options"],
  "400 400 400 403 400": ["POST /auth/passkey/login/verify"],
  // The link does not work; for one that does, coming-in.test.ts shows whom the site asks.
  "403 403 403 403 403": ["POST /auth/link/:token"],
  "404 404 404 403 404": [
    "POST /invite/:token/options",
    "POST /invite/:token/verify",
    "POST /secret/:token/claim",
    "POST /secret/:token/received",
  ],
};

const EXAMPLES: Record<string, string> = { project: "Harbor", name: "Harbor", key: "HAR-1", deed: "accept" };

const signed = /^\/(api|hooks|s)\//;

it("each form asks for the session, the right and the origin that it needs", async () => {
  const page = await publish(await createDevice(), { "index.html": "<p>plan</p>" }, { project: "Harbor" });
  const [owner, viewer] = [await sessionCookie("root"), await sessionCookie("viewer")];
  await run(
    env.DB,
    sql`insert into sessions (id, user_id, csrf, expires_at, session_kind)
      values ('looks', ${owner.userId}, 'c', '2999-01-01', 'device')`,
  );
  const asked = [
    { cookie: "", csrf: "", origin: ORIGIN },
    { cookie: "__Host-artifact_session=looks", csrf: "c", origin: ORIGIN },
    { cookie: viewer.cookie, csrf: viewer.csrf, origin: ORIGIN },
    { cookie: owner.cookie, csrf: owner.csrf, origin: "https://example.com" },
    { cookie: owner.cookie, csrf: "wrong", origin: ORIGIN },
  ];
  const found: Record<string, Set<string>> = {};
  for (const { method, path } of app.routes) {
    if (!["POST", "PUT", "PATCH", "DELETE"].includes(method) || signed.test(path) || path === "/auth/logout") continue;
    const form = path.replace(/\{.*?\}+(?=\/|$)/g, "");
    const at = form
      .replace("/a/:id", `/a/${page.body.id}`)
      .replace(/:(\w+)/g, (_, name: string) => EXAMPLES[name] ?? "1");
    const answers: string[] = [];
    for (const { cookie, csrf, origin } of asked) {
      const headers = { "content-type": "application/x-www-form-urlencoded", "x-csrf": csrf, cookie, origin };
      const res = await SELF.fetch(ORIGIN + at, { method, headers, body: `csrf=${csrf}`, redirect: "manual" });
      answers.push(res.headers.get("location")?.startsWith("/auth/login") ? "login" : `${res.status}`);
    }
    const all = answers.join(" ");
    found[all] ??= new Set();
    found[all].add(`${method} ${form}`);
  }
  expect(Object.fromEntries(Object.entries(found).map(([answers, forms]) => [answers, [...forms].sort()]))).toEqual(
    FORMS,
  );
});
