import { Hono } from "hono";
import { signedIn } from "../../accounts/session.ts";
import type { AppEnv } from "../../core/app.ts";
import { hiddenProjects } from "../../projects/spaces.ts";
import { pictureResponse, projectsOfFile } from "../files.ts";

export const issueFiles = new Hono<AppEnv>();

issueFiles.get("/:name{[0-9a-f]{64}\\.[a-z]+}", signedIn, async (c) => {
  const name = c.req.param("name");
  const sha256 = name.slice(0, 64);
  const [projects, hidden] = await Promise.all([
    projectsOfFile(c.env.DB, sha256),
    hiddenProjects(c.env.DB, c.get("viewer")),
  ]);
  const object = projects.some((p) => !hidden.has(p)) ? await c.env.BLOBS.get(`blobs/${sha256}`) : null;
  return object ? pictureResponse(object, name) : c.notFound();
});
