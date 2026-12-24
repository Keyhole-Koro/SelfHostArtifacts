import type { Context } from "hono";
import { canEditPage, canSeePage, instructsAgents } from "../../access/access.ts";
import type { AppEnv } from "../../core/app.ts";
import { type ArtifactRow, getArtifact } from "../store.ts";

// The owner, and the editors of the page's project, rearrange its pages.

export async function editable(c: Context<AppEnv>, id: string): Promise<ArtifactRow | Response> {
  const artifact = await getArtifact(c.env.DB, id);
  const viewer = c.get("viewer");
  if (!artifact || !(await canSeePage(c.env.DB, viewer, artifact))) return c.notFound();
  if (!(await canEditPage(c.env.DB, viewer, artifact))) {
    return c.text(
      (await instructsAgents(c.env.DB, id))
        ? "Agents follow this page, so only the owner can change it."
        : "Only the owner, this project's editors and the people this page lets edit it can change it.",
      403,
    );
  }
  return artifact;
}
