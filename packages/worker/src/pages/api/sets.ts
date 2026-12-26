import { type SetPublishResponse, setRequestSchema } from "@artifact/shared";
import { Hono } from "hono";
import type { AppEnv } from "../../core/app.ts";
import { jsonBody } from "../../core/request.ts";
import { noteOn } from "../../fronts/note.ts";
import { artifactUrl } from "../links.ts";
import { publishSet } from "../publish-set.ts";

export const setsApi = new Hono<AppEnv>();

setsApi.post("/sets", async (c) => {
  const asked = await jsonBody(c, setRequestSchema);
  const { project, pages, left } = await publishSet(c.var.work, asked);
  return c.json<SetPublishResponse>({
    set: asked.key,
    project,
    pages: pages.map(({ key, id, ...page }) => ({ key, id, url: artifactUrl(c, id), ...page })),
    left: left.map(({ key, id }) => ({ key, id, url: artifactUrl(c, id) })),
    ...(await noteOn(c.var.work, project, "change")),
  });
});
