import { Hono } from "hono";
import { PASSKEY_CLIENT_JS } from "./accounts/passkey-client.ts";
import { auth, invites } from "./accounts/sign-in.tsx";
import type { AppEnv } from "./core/app.ts";
import { type Env, loadConfig } from "./core/env.ts";
import { Refusal, refuse } from "./core/refusal.ts";
import { pageSecurity } from "./core/security.ts";
import { workOf } from "./core/work.ts";
import { cleanup } from "./cron.ts";
import { ISSUES_JS } from "./issues/client.ts";
import { issueFiles, issuePages } from "./issues/pages.tsx";
import { hooks } from "./issues/webhook.ts";
import { api } from "./pages/api.ts";
import { pages } from "./pages/pages.tsx";
import { projectPages } from "./projects/settings.tsx";
import { content } from "./render/serve.ts";
import { SECRET_CLIENT_JS } from "./secrets/client.ts";
import { secretPages } from "./secrets/page.tsx";
import { secretSettings } from "./secrets/settings.tsx";
import { PAPER_JS } from "./ui/paper-client.ts";
import { PAPER_PIP_JS } from "./ui/paper-pip.generated.ts";
import { UI_JS } from "./ui/ui-client.ts";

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
  console.error("unhandled", error);
  if (!c.req.path.startsWith("/api/")) return c.text("Something went wrong.", 500);
  const message = "The server failed. Try again; if it keeps failing, check the Worker logs.";
  return c.json({ error: { code: "internal", message } }, 500);
});

// What programs ask for, and what our pages load: each sets the headers that it needs.
app.get("/health", (c) => c.text("ok"));
app.route("/api/v1", api);
app.route("/c", content);
app.route("/hooks", hooks);
app.route("/issues/files", issueFiles);
const scripts = {
  "passkey.js": PASSKEY_CLIENT_JS,
  "secret.js": SECRET_CLIENT_JS,
  "ui.js": UI_JS,
  "issues.js": ISSUES_JS,
  "paper.js": PAPER_JS,
  // paper-in-paper's layout for the papers, loaded only by readers who pick it (ui/paper-client.ts).
  "paper-pip.js": PAPER_PIP_JS,
};
for (const [name, code] of Object.entries(scripts)) {
  const headers = { "content-type": "text/javascript; charset=utf-8", "cache-control": "public, max-age=300" };
  app.get(`/assets/${name}`, (c) => c.body(code, 200, headers));
}

// Our own pages.
app.use(pageSecurity);
app.route("/auth", auth);
app.route("/invite", invites);
app.route("/secret", secretPages);
app.route("/projects", projectPages);
app.route("/issues", issuePages);
app.route("/settings/secrets", secretSettings);
app.route("/", pages);

export default {
  fetch: app.fetch,
  async scheduled(_event, env, ctx) {
    ctx.waitUntil(cleanup(env, loadConfig(env)).then((report) => console.log("cleanup", JSON.stringify(report))));
  },
} satisfies ExportedHandler<Env>;
