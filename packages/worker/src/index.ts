import { Hono } from "hono";
import { pairingScreen } from "./accounts/screens/pairing.ts";
import { PASSKEY_SCRIPT } from "./accounts/screens/passkey-form.ts";
import { auth, invites } from "./accounts/screens/sign-in.ts";
import { signedIn } from "./accounts/session.ts";
import { ringAll } from "./alarms/ring.ts";
import { BELL_SCRIPT } from "./alarms/settings.ts";
import { api } from "./api.ts";
import type { AppEnv } from "./core/app.ts";
import { atOrigin, type Env, loadConfig } from "./core/env.ts";
import { Refusal } from "./core/refusal.ts";
import { pageSecurity } from "./core/security.ts";
import { workOf } from "./core/work.ts";
import { cleanup } from "./cron.ts";
import { frontForms } from "./fronts/forms.ts";
import { BOARD_SCRIPT } from "./fronts/lists/board.ts";
import { ARRANGE_SCRIPT } from "./fronts/screen.ts";
import { frontScreens } from "./fronts/screens.ts";
import { homeScreens } from "./home/screens.ts";
import { issueFiles } from "./issues/screens/files.ts";
import { issuePages } from "./issues/screens/index.ts";
import { receiveScreen } from "./issues/screens/receive.ts";
import { triesScreen } from "./issues/screens/tries.ts";
import { ISSUE_SCRIPT } from "./issues/screens/writer.ts";
import { hooks } from "./issues/webhook.ts";
import { commentAnswers } from "./pages/screens/comments.ts";
import { compareScreen } from "./pages/screens/compare.ts";
import { CODE_SCRIPT, EDIT_SCRIPT, editScreen } from "./pages/screens/edit.ts";
import { feedScreens } from "./pages/screens/feed.ts";
import { frameAnswers } from "./pages/screens/frame.ts";
import { manageAnswers } from "./pages/screens/manage.ts";
import { newPageScreens } from "./pages/screens/new.ts";
import { pageScreen } from "./pages/screens/page.ts";
import { PAGE_SCRIPT, PIP_SCRIPT, PUBLIC_SCRIPT } from "./pages/screens/page-scripts.ts";
import { publicScreens } from "./pages/screens/public.ts";
import { searchScreen } from "./pages/screens/search.ts";
import { INDEX_SCRIPT } from "./pages/screens/settings.ts";
import { projectPages } from "./projects/settings.ts";
import { content } from "./render/serve.ts";
import { SECRET_SCRIPT, secretScreen } from "./secrets/screen.ts";
import { settingsScreens } from "./settings/screens.ts";
import { homeScreenApp } from "./site/app.ts";
import { oldAddresses } from "./site/before.ts";
import { siteLists } from "./site/lists.ts";
import { moved, sayHosts } from "./site/moved.ts";
import { sprintScreens } from "./sprints/screens/index.ts";
import { assetResponse } from "./ui/assets.ts";
import { FRAME_SCRIPT, GOING_ON_SCRIPT, PHRASES_SCRIPT, SITE_STYLE } from "./ui/document.ts";
import { refuse } from "./ui/refused.ts";

export const app = new Hono<AppEnv>();

app.use(async (c, next) => {
  const site = loadConfig(c.env);
  const host = new URL(c.req.url).host.toLowerCase();
  const asked = site.origins.find((origin) => new URL(origin).host === host);
  const config = asked ? atOrigin(site, asked) : site;
  c.set("config", config);
  c.set("work", workOf(c, config));
  if (!asked) return c.text(`This deployment answers on ${config.host}.`, 421);
  await next();
});

// For every answer, also those of the API and errors.
app.use(async (c, next) => {
  await next();
  c.header("strict-transport-security", "max-age=31536000; includeSubDomains");
  c.header("x-content-type-options", "nosniff");
});

app.onError((error, c) => {
  if (error instanceof Refusal) return refuse(c, error);
  // A rule of a table was broken: what this request found has changed before it could write (as in ensureProject).
  if (String(error).includes("constraint failed")) {
    console.warn("overtaken", String(error)); // and not where: some addresses hold a key
    return refuse(c, new Refusal(409, "overtaken", "Something else was stored at the same moment. Try again."));
  }
  console.error("unhandled", error);
  const message = "The server failed. Try again; if it keeps failing, check the Worker logs.";
  return refuse(c, new Refusal(500, "internal", message));
});
app.notFound((c) =>
  refuse(c, new Refusal(404, "not_found", "There is nothing at this address, or it is not shared with you.")),
);

app.use("/api/v1/*", sayHosts);
app.use(moved);

// What programs ask for, and what our pages load: each sets the headers that it needs.
app.get("/health", (c) => c.text("ok"));
app.route("/api/v1", api);
app.route("/c", content);
app.route("/hooks", hooks);
app.route("/issues/files", issueFiles);
app.route("/", homeScreenApp);
const ASSETS = [
  SITE_STYLE,
  FRAME_SCRIPT,
  PHRASES_SCRIPT,
  GOING_ON_SCRIPT,
  ARRANGE_SCRIPT,
  BOARD_SCRIPT,
  ISSUE_SCRIPT,
  PASSKEY_SCRIPT,
  BELL_SCRIPT,
  INDEX_SCRIPT,
  PAGE_SCRIPT,
  PIP_SCRIPT,
  EDIT_SCRIPT,
  CODE_SCRIPT,
  PUBLIC_SCRIPT,
  SECRET_SCRIPT,
];
for (const file of ASSETS) app.get(`/assets/${file.name}`, (c) => assetResponse(file, new URL(c.req.url)));

// Our own pages.
app.use(pageSecurity);
app.route("/", frontScreens);
app.route("/", frontForms);
app.route("/", homeScreens);
app.route("/", siteLists);
app.route("/", oldAddresses);
app.route("/auth", auth);
app.route("/invite", invites);
app.route("/secret", secretScreen);
app.route("/projects", projectPages);
app.route("/", sprintScreens);
app.route("/issues", issuePages);
app.route("/", receiveScreen);
app.route("/", triesScreen);
for (const screens of [
  newPageScreens,
  pageScreen,
  frameAnswers,
  compareScreen,
  searchScreen,
  editScreen,
  commentAnswers,
  feedScreens,
  manageAnswers,
  publicScreens,
  pairingScreen,
  settingsScreens,
])
  app.route("/", screens);
app.all("*", signedIn, (c) => c.notFound());

/** When it looks whether an alarm is to ring; the other time in wrangler.toml is that of the daily cleanup. */
export const EVERY_FEW_MINUTES = "*/5 * * * *";

export default {
  fetch: app.fetch,
  async scheduled({ cron, scheduledTime }, env, ctx) {
    if (cron === EVERY_FEW_MINUTES) return ctx.waitUntil(ringAll(env, scheduledTime));
    ctx.waitUntil(cleanup(env, loadConfig(env)).then((report) => console.log("cleanup", JSON.stringify(report))));
  },
} satisfies ExportedHandler<Env>;
