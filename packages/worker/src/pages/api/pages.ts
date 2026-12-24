import {
  type ArtifactDetail,
  type ArtifactSummary,
  artifactIdSchema,
  type LabelResponse,
  type ListResponse,
  labelSchema,
  labelsSchema,
  MAX_TEXT_CHARS,
  type MoveResponse,
  manifestSchema,
  type PublishResponse,
  projectSchema,
} from "@artifact/shared";
import { type Context, Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../../core/app.ts";
import { audit } from "../../core/audit.ts";
import { Refusal } from "../../core/refusal.ts";
import { jsonBody } from "../../core/request.ts";
import type { Reader } from "../../core/work.ts";
import { projectNamed, spellingStays } from "../../projects/spaces.ts";
import { blobKey } from "../blobs.ts";
import { changeLabels, labelsOf } from "../labels.ts";
import { artifactUrl } from "../links.ts";
import { listArtifacts } from "../lists.ts";
import { checkParent, conflict, indexSoon, type Made, publishPage, publishVersion } from "../publish.ts";
import { linkedFrom, linksTo } from "../search.ts";
import { type ArtifactRow, getArtifact, getVersion, listVersions, replaceText, trashArtifact } from "../store.ts";
import { placeAmongSiblings, setParent, setProject, wholeTree } from "../tree.ts";

export const pagesApi = new Hono<AppEnv>();

/** The page that an agent names. It sees all of them. */
async function pageNamed({ db }: Reader, id: string): Promise<ArtifactRow> {
  const page = await getArtifact(db, id);
  if (page) return page;
  throw new Refusal(404, "not_found", "No artifact has this id (or it is in the trash).");
}

function summary(c: Context<AppEnv>, a: ArtifactRow, allowConnect: string[], labels: string[]): ArtifactSummary {
  return {
    id: a.id,
    url: artifactUrl(c, a.id),
    title: a.title,
    description: a.description,
    project: a.project,
    parent: a.parent,
    position: a.position,
    labels,
    restriction: a.restriction ?? null,
    version: a.current_version,
    updated_at: a.updated_at,
    allow_connect: allowConnect,
  };
}

const published = (c: Context<AppEnv>, { id, version, project }: Made): PublishResponse => ({
  id,
  url: artifactUrl(c, id),
  version,
  project,
});

pagesApi.post("/artifacts", async (c) =>
  c.json(published(c, await publishPage(c.var.work, await jsonBody(c, manifestSchema))), 201),
);

pagesApi.put("/artifacts/:id", async (c) => {
  const page = await pageNamed(c.var.work, c.req.param("id"));
  return c.json(published(c, await publishVersion(c.var.work, page, await jsonBody(c, manifestSchema))));
});

/** `?project=<name>` lists one project; `?project=` (empty) lists pages without a project; `?label=` those with a label. */
pagesApi.get("/artifacts", async (c) => {
  const limit = Math.min(Math.max(Number(c.req.query("limit") ?? 25) || 25, 1), 200);
  const named = c.req.query("project")?.trim();
  const project = named === undefined ? undefined : (await projectNamed(c.env.DB, named)) || null;
  const asked = c.req.query("label");
  const label = asked ? labelSchema.safeParse(asked) : undefined;
  // What cannot be a label, no page has; without this, the list would be of all pages.
  if (label && !label.success) return c.json<ListResponse>({ artifacts: [] });
  const rows = await listArtifacts(c.var.work, { project, label: label?.data, limit });
  const labels = await labelsOf(
    c.env.DB,
    rows.map((a) => a.id),
  );
  return c.json<ListResponse>({ artifacts: rows.map((a) => summary(c, a, a.allow_connect, labels.get(a.id) ?? [])) });
});

const textSchema = z.object({
  version: z.number().int().positive(),
  text: z.string().max(MAX_TEXT_CHARS),
  links: z.array(artifactIdSchema).max(1000),
});

/**
 * Sets the text and links of a page's current version, as the CLI read them from its files,
 * without a new version: for pages published before versions kept their text (artifact reindex).
 */
pagesApi.put("/artifacts/:id/text", async (c) => {
  const artifact = await pageNamed(c.var.work, c.req.param("id"));
  const { version, text, links } = await jsonBody(c, textSchema);
  if (version !== artifact.current_version) throw conflict(c.var.work, artifact.current_version);
  await replaceText(c.env.DB, artifact, { text, links });
  indexSoon(c.var.work, artifact.id);
  return c.json({ id: artifact.id, version, chars: text.length, links: links.length });
});

const moveSchema = z
  .object({
    project: projectSchema.nullable().optional(),
    parent: artifactIdSchema.nullable().optional(),
    position: z.number().int().positive().optional(),
  })
  .refine(
    (m) => m.project !== undefined || m.parent !== undefined || m.position !== undefined,
    "send project, parent or position",
  );

/**
 * Moves a page without a new version: to another project (with the pages under it, to its top;
 * null leaves it without one), under another page (null: the top), or to a place among its siblings.
 */
pagesApi.patch("/artifacts/:id", async (c) => {
  const artifact = await pageNamed(c.var.work, c.req.param("id"));
  const move = await jsonBody(c, moveSchema);
  const project = move.project === undefined ? artifact.project : await projectNamed(c.env.DB, move.project);
  if (
    move.project &&
    move.project !== project &&
    project === artifact.project &&
    move.parent === undefined &&
    move.position === undefined
  ) {
    throw new Refusal(409, "same_project", spellingStays(project!));
  }
  if (move.parent) {
    await checkParent(c.var.work, move.parent, project, artifact);
  }
  // Into another project: under its front page, unless the move names the parent (or the top).
  if (project !== artifact.project)
    await setProject(c.env.DB, artifact.id, project, { top: move.parent !== undefined });
  if (move.parent !== undefined && move.parent !== (project !== artifact.project ? null : artifact.parent)) {
    await setParent(c.env.DB, artifact.id, move.parent);
  }
  if (move.position !== undefined)
    await placeAmongSiblings(c.env.DB, await wholeTree(c.env.DB, project), artifact.id, move.position);
  const moved = (await getArtifact(c.env.DB, artifact.id))!;
  await audit(
    c.var.work,
    "artifact.move",
    { type: "artifact", id: artifact.id },
    { metadata: { project: moved.project, parent: moved.parent, position: moved.position } },
  );
  return c.json<MoveResponse>({ id: moved.id, project: moved.project, parent: moved.parent, position: moved.position });
});

const labelChangeSchema = z
  .object({
    set: labelsSchema.optional(),
    add: labelsSchema.optional(),
    remove: z.array(labelSchema).max(100).optional(),
  })
  .refine((r) => r.set || r.add || r.remove, "Give set, add or remove.");

/** Changes a page's labels, without a new version. */
pagesApi.post("/artifacts/:id/labels", async (c) => {
  const artifact = await pageNamed(c.var.work, c.req.param("id"));
  const asked = await jsonBody(c, labelChangeSchema);
  const labels = await changeLabels(c.env.DB, artifact.id, asked);
  await audit(
    c.var.work,
    "artifact.labels",
    { type: "artifact", id: artifact.id },
    { metadata: { labels: labels.length } },
  );
  return c.json<LabelResponse>({ id: artifact.id, labels });
});

pagesApi.get("/artifacts/:id", async (c) => {
  const artifact = await pageNamed(c.var.work, c.req.param("id"));
  const [versions, from, to, labels] = await Promise.all([
    listVersions(c.env.DB, artifact.id),
    linkedFrom(c.var.work, artifact.id),
    linksTo(c.var.work, artifact.id),
    labelsOf(c.env.DB, [artifact.id]),
  ]);
  const current = versions.find((v) => v.version === artifact.current_version);
  const link = (p: { id: string; title: string }) => ({ id: p.id, url: artifactUrl(c, p.id), title: p.title });
  return c.json<ArtifactDetail>({
    ...summary(c, artifact, current?.allow_connect ?? [], labels.get(artifact.id) ?? []),
    linked_from: from.map(link),
    links_to: to.map(link),
    versions: versions.map((v) => ({
      version: v.version,
      entry: v.entry,
      files: v.files,
      created_by: v.created_by,
      created_at: v.created_at,
      source: v.source,
    })),
  });
});

pagesApi.get("/artifacts/:id/files/*", async (c) => {
  const artifact = await pageNamed(c.var.work, c.req.param("id"));
  const requested = Number(c.req.query("version") ?? artifact.current_version);
  const version = await getVersion(c.env.DB, artifact.id, requested);
  if (!version) throw new Refusal(404, "not_found", `Version ${requested} does not exist.`);
  const prefix = `/api/v1/artifacts/${artifact.id}/files/`;
  let path: string;
  try {
    path = decodeURIComponent(c.req.path.slice(prefix.length)) || version.entry;
  } catch {
    throw new Refusal(400, "bad_path", "The file's name in the address is not percent-encoded UTF-8.");
  }
  const file = Object.hasOwn(version.files, path) ? version.files[path] : undefined; // not "constructor"
  if (!file) throw new Refusal(404, "not_found", `Version ${requested} has no file ${path}.`);
  const object = await c.env.BLOBS.get(blobKey(file.sha256));
  if (!object) throw new Refusal(500, "blob_missing", `The stored bytes of ${path} are missing.`);
  return new Response(object.body, {
    headers: { "content-type": file.type, "x-artifact-version": String(version.version) },
  });
});

pagesApi.delete("/artifacts/:id", async (c) => {
  const id = c.req.param("id");
  // The pages under it move up, with its restriction.
  const trashed = await trashArtifact(c.env.DB, id);
  if (!trashed) throw new Refusal(404, "not_found", "No artifact has this id (or it is already in the trash).");
  await audit(c.var.work, "artifact.trash", { type: "artifact", id });
  return c.json({ trashed: true, restore: `${c.get("config").origin}/settings#trash` });
});
