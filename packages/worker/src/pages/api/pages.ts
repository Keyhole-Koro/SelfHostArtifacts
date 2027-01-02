import {
  type LabelResponse,
  type ListResponse,
  labelSchema,
  labelsSchema,
  MAX_TEXT_CHARS,
  type MoveResponse,
  manifestSchema,
  type PageDetail,
  type PageSummary,
  type PublishResponse,
  pageIdSchema,
  projectSchema,
} from "@codesk/shared";
import { type Context, Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../../core/app.ts";
import { Refusal } from "../../core/refusal.ts";
import { jsonBody, limitOf } from "../../core/request.ts";
import { noteOn } from "../../fronts/note.ts";
import { projectNamed } from "../../projects/projects.ts";
import { blobKey } from "../blobs.ts";
import { movePage, recordText, relabel, trashPage } from "../changes.ts";
import { labelsOf } from "../labels.ts";
import { pageUrl } from "../links.ts";
import { listPages } from "../lists.ts";
import { pageNamed } from "../pages.ts";
import { type Made, publishPage, publishVersion } from "../publish.ts";
import { type LinkedPage, linkedFrom, linksTo } from "../search.ts";
import { getVersion, listVersions, madeByRun, type PageRecord } from "../store.ts";

export const pagesApi = new Hono<AppEnv>();

function summary(c: Context<AppEnv>, page: PageRecord, allowConnect: string[], labels: string[]): PageSummary {
  return {
    id: page.id,
    url: pageUrl(c, page.id),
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

const published = async (c: Context<AppEnv>, { id, version, project }: Made): Promise<PublishResponse> => ({
  id,
  url: pageUrl(c, id),
  version,
  project,
  ...(await noteOn(c.var.work, project, "change")),
});

pagesApi.post("/artifacts", async (c) => {
  const made = await publishPage(c.var.work, await jsonBody(c, manifestSchema));
  return c.json(await published(c, made), 201);
});

/**
 * A new page that only the owner sees from its first moment on. It has an address of its own, as a site from before it
 * would pass over a word in the manifest that it does not know, and show the page to everybody.
 */
pagesApi.post("/artifacts/closed", async (c) => {
  const made = await publishPage(c.var.work, await jsonBody(c, manifestSchema), { closed: true });
  return c.json(await published(c, made), 201);
});

pagesApi.put("/artifacts/:id", async (c) => {
  const page = await pageNamed(c.var.work, c.req.param("id"));
  const made = await publishVersion(c.var.work, page, await jsonBody(c, manifestSchema));
  return c.json(await published(c, made));
});

/** `?project=<name>` lists one project; `?project=` (empty) lists pages without a project; `?label=` those with a label. */
pagesApi.get("/artifacts", async (c) => {
  const named = c.req.query("project")?.trim();
  const project = named === undefined ? undefined : (await projectNamed(c.env.DB, named)) || null;
  const asked = c.req.query("label");
  const label = asked ? labelSchema.safeParse(asked) : undefined;
  // What cannot be a label, no page has; without this, the list would be of all pages.
  if (label && !label.success) return c.json<ListResponse>({ artifacts: [] });
  const pages = await listPages(c.var.work, { project, label: label?.data, limit: limitOf(c, 25, 200) });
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
  links: z.array(pageIdSchema).max(1000),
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
    parent: pageIdSchema.nullable().optional(),
    position: z.number().int().positive().optional(),
  })
  .refine(
    (m) => m.project !== undefined || m.parent !== undefined || m.position !== undefined,
    "send project, parent or position",
  );

/** To another project with the pages under it (null: to none), under another page (null: to the top), or among its siblings. */
pagesApi.patch("/artifacts/:id", async (c) => {
  const page = await pageNamed(c.var.work, c.req.param("id"));
  const moved = await movePage(c.var.work, page, await jsonBody(c, moveSchema));
  const { id, project, parent, position, restriction } = moved;
  return c.json<MoveResponse>({ id, project, parent, position, restriction });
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
  const link = ({ id, title }: LinkedPage) => ({ id, url: pageUrl(c, id), title });
  return c.json<PageDetail>({
    ...summary(c, page, current?.allow_connect ?? [], labels.get(page.id) ?? []),
    in_set: page.set_id !== null,
    linked_from: from.map(link),
    links_to: to.map(link),
    versions: versions.map(({ version, entry, files, created_by, created_at, source }) => ({
      version,
      entry,
      files,
      created_by,
      created_at,
      source,
      ...(madeByRun({ created_by }) && { by_run: true }),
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
  return c.json({ trashed: true, restore: `${c.var.config.origin}/settings/trash` });
});
