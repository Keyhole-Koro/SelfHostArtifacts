import { Hono } from "hono";
import { accountsApi, pairingApi } from "./accounts/api.ts";
import { fromDevice } from "./accounts/device.ts";
import type { AppEnv } from "./core/app.ts";
import { Refusal } from "./core/refusal.ts";
import { frontsApi } from "./fronts/api.ts";
import { issuesApi } from "./issues/api.ts";
import { aroundApi } from "./pages/api/around.ts";
import { commentsApi } from "./pages/api/comments.ts";
import { filesApi } from "./pages/api/files.ts";
import { pagesApi } from "./pages/api/pages.ts";
import { setsApi } from "./pages/api/sets.ts";
import { secretsApi } from "./secrets/api.ts";
import { sprintsApi } from "./sprints/api.ts";
import { vault } from "./vault/api.ts";

/** What agents ask, at /api/v1. */
export const api = new Hono<AppEnv>();

// A computer that is not paired yet has no key to sign with.
api.route("/devices/pair", pairingApi);

const signed = new Hono<AppEnv>();
signed.use(fromDevice);
for (const part of [filesApi, pagesApi, setsApi, commentsApi, aroundApi, accountsApi]) signed.route("/", part);
signed.route("/secrets", secretsApi);
signed.route("/vault", vault);
signed.route("/issues", issuesApi);
signed.route("/sprints", sprintsApi);
signed.route("/fronts", frontsApi);
api.route("/", signed);

// A CLI newer than this deployment: say so, not just "404 Not Found".
api.all("*", () => {
  throw new Refusal(404, "not_found", "This site has no such address. It may be older than your CLI.");
});
