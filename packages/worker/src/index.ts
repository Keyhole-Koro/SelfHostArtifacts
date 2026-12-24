import { Hono } from "hono";
import type { AppEnv } from "./app-env.ts";
import { cleanup } from "./cron.ts";
import { type Env, loadConfig } from "./env.ts";
import { api } from "./routes/api.ts";
import { auth, invites } from "./routes/auth.tsx";
import { content } from "./routes/content.ts";
import { hooks } from "./routes/hooks.ts";
import { issuePages } from "./routes/issues.tsx";
import { pages } from "./routes/pages.tsx";
import { projectPages } from "./routes/projects.tsx";
import { secretPages } from "./routes/secret.tsx";
import { ISSUES_JS } from "./ui/issues-client.ts";
import { PAPER_JS } from "./ui/paper-client.ts";
import { PAPER_PIP_JS } from "./ui/paper-pip.generated.ts";
import { PASSKEY_CLIENT_JS } from "./ui/passkey-client.ts";
import { SECRET_CLIENT_JS } from "./ui/secret-client.ts";
import { UI_JS } from "./ui/ui-client.ts";

export const app = new Hono<AppEnv>();

app.use(async (c, next) => {
  c.set("config", loadConfig(c.env));
  const host = new URL(c.req.url).host.toLowerCase();
  if (host !== c.get("config").host) return c.text(`This deployment answers on ${c.get("config").host}.`, 421);
  await next();
});

// Apply transport and MIME protections to every response, including API, content and errors.
app.use("*", async (c, next) => {
  await next();
  c.header("strict-transport-security", "max-age=31536000; includeSubDomains");
  c.header("x-content-type-options", "nosniff");
});

app.onError((err, c) => {
  console.error("unhandled", err);
  if (c.req.path.startsWith("/api/")) {
    return c.json(
      {
        error: {
          code: "internal",
          message: "The server failed. Try again; if it keeps failing, check the Worker logs.",
        },
      },
      500,
    );
  }
  return c.text("Something went wrong.", 500);
});

app.get("/health", (c) => c.text("ok"));
app.route("/api/v1", api);
app.route("/c", content);
app.route("/hooks", hooks);
app.get("/assets/passkey.js", (c) =>
  c.body(PASSKEY_CLIENT_JS, 200, {
    "content-type": "text/javascript; charset=utf-8",
    "cache-control": "public, max-age=300",
  }),
);
app.get("/assets/secret.js", (c) =>
  c.body(SECRET_CLIENT_JS, 200, {
    "content-type": "text/javascript; charset=utf-8",
    "cache-control": "public, max-age=300",
  }),
);
app.get("/assets/ui.js", (c) =>
  c.body(UI_JS, 200, { "content-type": "text/javascript; charset=utf-8", "cache-control": "public, max-age=300" }),
);
app.get("/assets/issues.js", (c) =>
  c.body(ISSUES_JS, 200, { "content-type": "text/javascript; charset=utf-8", "cache-control": "public, max-age=300" }),
);
app.get("/assets/paper.js", (c) =>
  c.body(PAPER_JS, 200, { "content-type": "text/javascript; charset=utf-8", "cache-control": "public, max-age=300" }),
);
// paper-in-paper's layout for the papers, loaded only by readers who pick it (ui/paper-client.ts).
app.get("/assets/paper-pip.js", (c) =>
  c.body(PAPER_PIP_JS, 200, {
    "content-type": "text/javascript; charset=utf-8",
    "cache-control": "public, max-age=300",
  }),
);
app.route("/auth", auth);
app.route("/invite", invites);
app.route("/secret", secretPages);
app.route("/projects", projectPages);
app.route("/issues", issuePages);
app.route("/", pages);

export default {
  fetch: app.fetch,
  async scheduled(_event, env, ctx) {
    ctx.waitUntil(cleanup(env, loadConfig(env)).then((report) => console.log("cleanup", JSON.stringify(report))));
  },
} satisfies ExportedHandler<Env>;
