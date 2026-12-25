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
import { Refusal } from "../../core/refusal.ts";
import { jsonBody, limitOf } from "../../core/request.ts";
import type { Reader } from "../../core/work.ts";
import { projectNamed } from "../../projects/spaces.ts";
import { blobKey } from "../blobs.ts";
import { movePage, recordText, relabel, trashPage } from "../changes.ts";
import { labelsOf } from "../labels.ts";
import { artifactUrl } from "../links.ts";
import { listArtifacts } from "../lists.ts";
import { type Made, publishPage, publishVersion } from "../publish.ts";
import { type LinkedPage, linkedFrom, linksTo } from "../search.ts";
import { type ArtifactRow, getArtifact, getVersion, listVersions } from "../store.ts";

export const pagesApi = new Hono<AppEnv>();

/** The page that an agent names. It sees all of them. */
async function pageNamed({ db }: Reader, id: string): Promise<ArtifactRow> {
  const page = await getArtifact(db, id);
  if (page) return page;
  throw new Refusal(404, "not_found", "No artifact has this id (or it is in the trash).");
}

function summary(c: Context<AppEnv>, page: ArtifactRow, allowConnect: string[], labels: string[]): ArtifactSummary {
  return {
    id: page.id,
    url: artifactUrl(c, page.id),
    title: page.title,
    description: page.description,
    project: page.project,
    parent: page.parent,
    position: page.position,
    labels,
    restriction: page.restriction,
    version: page.current_version,
    updated_at: page.updated_at,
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
  const named = c.req.query("project")?.trim();
  const project = named === undefined ? undefined : (await projectNamed(c.env.DB, named)) || null;
  const asked = c.req.query("label");
  const label = asked ? labelSchema.safeParse(asked) : undefined;
  // What cannot be a label, no page has; without this, the list would be of all pages.
  if (label && !label.success) return c.json<ListResponse>({ artifacts: [] });
  const pages = await listArtifacts(c.var.work, { project, label: label?.data, limit: limitOf(c, 25, 200) });
  const labels = await labelsOf(
    c.env.DB,
    pages.map(({ id }) => id),
  );
  const artifacts = pages.map((page) => summary(c, page, page.allow_connect, labels.get(page.id) ?? []));
  return c.json<ListResponse>({ artifacts });
});

const textSchema = z.object({
  version: z.number().int().positive(),
  text: z.string().max(MAX_TEXT_CHARS),
  links: z.array(artifactIdSchema).max(1000),
});

pagesApi.put("/artifacts/:id/text", async (c) => {
  const page = await pageNamed(c.var.work, c.req.param("id"));
  const asked = await jsonBody(c, textSchema);
  await recordText(c.var.work, page, asked);
  return c.json({ id: page.id, version: asked.version, chars: asked.text.length, links: asked.links.length });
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

/** To another project with the pages under it (null: to none), under another page (null: to the top), or among its siblings. */
pagesApi.patch("/artifacts/:id", async (c) => {
  const page = await pageNamed(c.var.work, c.req.param("id"));
  const { id, project, parent, position } = await movePage(c.var.work, page, await jsonBody(c, moveSchema));
  return c.json<MoveResponse>({ id, project, parent, position });
});

const labelChangeSchema = z
  .object({
    set: labelsSchema.optional(),
    add: labelsSchema.optional(),
    remove: z.array(labelSchema).max(100).optional(),
  })
  .refine((r) => r.set || r.add || r.remove, "Give set, add or remove.");

pagesApi.post("/artifacts/:id/labels", async (c) => {
  const page = await pageNamed(c.var.work, c.req.param("id"));
  const labels = await relabel(c.var.work, page, await jsonBody(c, labelChangeSchema));
  return c.json<LabelResponse>({ id: page.id, labels });
});

pagesApi.get("/artifacts/:id", async (c) => {
  const page = await pageNamed(c.var.work, c.req.param("id"));
  const [versions, from, to, labels] = await Promise.all([
    listVersions(c.env.DB, page.id),
    linkedFrom(c.var.work, page.id),
    linksTo(c.var.work, page.id),
    labelsOf(c.env.DB, [page.id]),
  ]);
  const current = versions.find(({ version }) => version === page.current_version);
  const link = ({ id, title }: LinkedPage) => ({ id, url: artifactUrl(c, id), title });
  return c.json<ArtifactDetail>({
    ...summary(c, page, current?.allow_connect ?? [], labels.get(page.id) ?? []),
    linked_from: from.map(link),
    links_to: to.map(link),
    versions: versions.map(({ version, entry, files, created_by, created_at, source }) => ({
      version,
      entry,
      files,
      created_by,
      created_at,
      source,
    })),
  });
});

pagesApi.get("/artifacts/:id/files/*", async (c) => {
  const page = await pageNamed(c.var.work, c.req.param("id"));
  const asked = Number(c.req.query("version") ?? page.current_version);
  const version = await getVersion(c.env.DB, page.id, asked);
  if (!version) throw new Refusal(404, "not_found", `Version ${asked} does not exist.`);
  let path: string;
  try {
    path = decodeURIComponent(c.req.path.slice(`/api/v1/artifacts/${page.id}/files/`.length)) || version.entry;
  } catch {
    throw new Refusal(400, "bad_path", "The file's name in the address is not percent-encoded UTF-8.");
  }
  const file = Object.hasOwn(version.files, path) ? version.files[path] : undefined; // not "constructor"
  if (!file) throw new Refusal(404, "not_found", `Version ${asked} has no file ${path}.`);
  const object = await c.env.BLOBS.get(blobKey(file.sha256));
  if (!object) throw new Refusal(500, "blob_missing", `The stored bytes of ${path} are missing.`);
  return new Response(object.body, { headers: { "content-type": file.type, "x-artifact-version": String(asked) } });
});

pagesApi.delete("/artifacts/:id", async (c) => {
  await trashPage(c.var.work, c.req.param("id"));
  return c.json({ trashed: true, restore: `${c.var.config.origin}/settings#trash` });
});
