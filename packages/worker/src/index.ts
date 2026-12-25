import { Hono } from "hono";
import { pairingScreen } from "./accounts/screens/pairing.ts";
import { PASSKEY_SCRIPT } from "./accounts/screens/passkey-form.ts";
import { auth, invites } from "./accounts/screens/sign-in.ts";
import { signedIn } from "./accounts/session.ts";
import { api } from "./api.ts";
import type { AppEnv } from "./core/app.ts";
import { type Env, loadConfig } from "./core/env.ts";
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
import { ISSUE_SCRIPT } from "./issues/screens/writer.ts";
import { hooks } from "./issues/webhook.ts";
import { commentAnswers } from "./pages/screens/comments.tsx";
import { diffScreen } from "./pages/screens/diff.tsx";
import { editScreen } from "./pages/screens/edit.tsx";
import { feedScreens } from "./pages/screens/feed.ts";
import { frameAnswers } from "./pages/screens/frame.ts";
import { manageAnswers } from "./pages/screens/manage.ts";
import { newPageScreens } from "./pages/screens/new.ts";
import { publicScreens } from "./pages/screens/public.tsx";
import { searchScreen } from "./pages/screens/search.ts";
import { INDEX_SCRIPT } from "./pages/screens/settings.ts";
import { viewerScreen } from "./pages/screens/viewer.tsx";
import { projectPages } from "./projects/settings.ts";
import { content } from "./render/serve.ts";
import { secretPages } from "./secrets/page.tsx";
import secret from "./secrets/secret.browser.ts?script";
import { settingsScreens } from "./settings/screens.ts";
import { oldAddresses } from "./site/before.ts";
import { siteLists } from "./site/lists.ts";
import { assetResponse } from "./ui/assets.ts";
import { FRAME_SCRIPT, PHRASES_SCRIPT, SITE_STYLE } from "./ui/document.ts";
import paperInPaper from "./ui/papers/paper-in-paper.browser.ts?script";
import papers from "./ui/papers/papers.browser.ts?script";
import { refuse } from "./ui/refused.ts";
import ui from "./ui/ui.browser.ts?script";

export const app = new Hono<AppEnv>();

app.use(async (c, next) => {
  const config = loadConfig(c.env);
  c.set("config", config);
  c.set("work", workOf(c, config));
  const host = new URL(c.req.url).host.toLowerCase();
  if (host !== config.host) return c.text(`This deployment answers on ${config.host}.`, 421);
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

// What programs ask for, and what our pages load: each sets the headers that it needs.
app.get("/health", (c) => c.text("ok"));
app.route("/api/v1", api);
app.route("/c", content);
app.route("/hooks", hooks);
app.route("/issues/files", issueFiles);
const scripts = {
  "secret.js": secret,
  "ui.js": ui,
  "paper.js": papers,
  // paper-in-paper's layout for the papers, loaded only by readers who pick it (ui/papers/choice.browser.ts).
  "paper-pip.js": paperInPaper,
};
for (const [name, code] of Object.entries(scripts)) {
  const headers = { "content-type": "text/javascript; charset=utf-8", "cache-control": "public, max-age=300" };
  app.get(`/assets/${name}`, (c) => c.body(code, 200, headers));
}
const ASSETS = [
  SITE_STYLE,
  FRAME_SCRIPT,
  PHRASES_SCRIPT,
  ARRANGE_SCRIPT,
  BOARD_SCRIPT,
  ISSUE_SCRIPT,
  PASSKEY_SCRIPT,
  INDEX_SCRIPT,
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
app.route("/secret", secretPages);
app.route("/projects", projectPages);
app.route("/issues", issuePages);
for (const screens of [
  newPageScreens,
  viewerScreen,
  frameAnswers,
  diffScreen,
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

export default {
  fetch: app.fetch,
  async scheduled(_event, env, ctx) {
    ctx.waitUntil(cleanup(env, loadConfig(env)).then((report) => console.log("cleanup", JSON.stringify(report))));
  },
} satisfies ExportedHandler<Env>;
