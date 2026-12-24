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
import { apiError } from "../../core/api-error.ts";
import type { AppEnv } from "../../core/app.ts";
import { attempt } from "../../core/attempt.ts";
import { audit } from "../../core/audit.ts";
import { randomId } from "../../core/encoding.ts";
import { semanticEnv } from "../../core/env.ts";
import { readJson } from "../../core/read-json.ts";
import { projectNamed, spellingStays } from "../../projects/spaces.ts";
import { record } from "../activity.ts";
import { blobKey } from "../blobs.ts";
import { changeLabels, labelsOf } from "../labels.ts";
import { artifactUrl } from "../links.ts";
import { conflict, parentProblem, resolveFiles } from "../publish.ts";
import { indexStatements, linkedFrom, linkStatements, linksTo } from "../search.ts";
import { indexLater } from "../semantic.ts";
import {
  type ArtifactRow,
  addVersion,
  createArtifact,
  getArtifact,
  getVersion,
  homeOf,
  listArtifacts,
  listProjectPages,
  listVersions,
  placeAmongSiblings,
  setParent,
  setProject,
  trashArtifact,
} from "../store.ts";

export const pagesApi = new Hono<AppEnv>();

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

pagesApi.post("/artifacts", async (c) => {
  const parsed = await readJson(c, manifestSchema);
  if (!parsed.ok) return parsed.res;
  const manifest = parsed.value;
  let project = await projectNamed(c.env.DB, manifest.project);
  if (manifest.parent) {
    // The parent's project is the page's; a different project named with it is a mistake.
    const parent = await getArtifact(c.env.DB, manifest.parent);
    project = project ?? parent?.project ?? undefined;
    const problem = await parentProblem(c, manifest.parent, project ?? null);
    if (problem) return problem;
  }
  const resolved = await resolveFiles(c, manifest);
  if (!resolved.ok) return resolved.res;
  const id = randomId();
  // Without a parent, a page goes under its project's front page (the page labeled home).
  const parent = manifest.parent ?? (await homeOf(c.env.DB, project))?.id;
  await createArtifact(c.env.DB, id, {
    title: manifest.title,
    description: manifest.description,
    project,
    parent,
    text: manifest.text,
    links: manifest.links,
    labels: manifest.labels,
    entry: manifest.entry,
    files: resolved.files,
    allowConnect: manifest.allow_connect ?? [],
    deviceId: c.get("device").id,
  });
  const device = c.get("device");
  await audit(
    c.var.work,
    "artifact.create",
    { type: "artifact", id },
    { metadata: { version: 1, externalHosts: manifest.allow_connect?.length ?? 0 } },
  );
  indexLater(semanticEnv(c.env), c.executionCtx, id);
  await attempt("activity", () =>
    record(c.env.DB, {
      artifactId: id,
      project: project ?? null,
      kind: "created",
      actor: { deviceId: device.id, name: device.name },
      version: 1,
    }),
  );
  return c.json<PublishResponse>({ id, url: artifactUrl(c, id), version: 1, project: project ?? null }, 201);
});

pagesApi.put("/artifacts/:id", async (c) => {
  const artifact = await getArtifact(c.env.DB, c.req.param("id"));
  if (!artifact) return apiError(c, 404, "not_found", "No artifact has this id (or it is in the trash).");
  const parsed = await readJson(c, manifestSchema);
  if (!parsed.ok) return parsed.res;
  const manifest = parsed.value;
  const base = manifest.base_version ?? artifact.current_version;
  if (base !== artifact.current_version) return conflict(c, artifact.current_version);
  const project = (await projectNamed(c.env.DB, manifest.project)) ?? artifact.project;
  if (manifest.parent) {
    const problem = await parentProblem(c, manifest.parent, project, artifact);
    if (problem) return problem;
  }
  const resolved = await resolveFiles(c, manifest);
  if (!resolved.ok) return resolved.res;
  const added = await addVersion(c.env.DB, artifact.id, base, {
    title: manifest.title,
    description: manifest.description,
    text: manifest.text,
    links: manifest.links,
    labels: manifest.labels,
    entry: manifest.entry,
    files: resolved.files,
    allowConnect: manifest.allow_connect ?? [],
    deviceId: c.get("device").id,
  });
  if (!added) {
    const latest = await getArtifact(c.env.DB, artifact.id);
    return conflict(c, latest?.current_version ?? base + 1);
  }
  if (project !== artifact.project) await setProject(c.env.DB, artifact.id, project);
  if (manifest.parent && manifest.parent !== artifact.parent) await setParent(c.env.DB, artifact.id, manifest.parent);
  const device = c.get("device");
  await audit(
    c.var.work,
    "artifact.update",
    { type: "artifact", id: artifact.id },
    { metadata: { version: base + 1, externalHosts: manifest.allow_connect?.length ?? 0 } },
  );
  indexLater(semanticEnv(c.env), c.executionCtx, artifact.id);
  await attempt("activity", () =>
    record(c.env.DB, {
      artifactId: artifact.id,
      project,
      kind: "updated",
      actor: { deviceId: device.id, name: device.name },
      version: base + 1,
    }),
  );
  return c.json<PublishResponse>({ id: artifact.id, url: artifactUrl(c, artifact.id), version: base + 1, project });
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
  const rows = await listArtifacts(c.env.DB, limit, project, label?.data);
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
  const artifact = await getArtifact(c.env.DB, c.req.param("id"));
  if (!artifact) return apiError(c, 404, "not_found", "No artifact has this id (or it is in the trash).");
  const parsed = await readJson(c, textSchema);
  if (!parsed.ok) return parsed.res;
  const { version, text, links } = parsed.value;
  if (version !== artifact.current_version) return conflict(c, artifact.current_version);
  await c.env.DB.batch([
    c.env.DB.prepare("update versions set text = ? where artifact_id = ? and version = ?").bind(
      text,
      artifact.id,
      version,
    ),
    ...indexStatements(c.env.DB, artifact.id, { title: artifact.title, description: artifact.description, text }),
    ...linkStatements(c.env.DB, artifact.id, links),
  ]);
  // The vectors follow the version, so a page whose text arrives late is embedded again.
  await c.env.DB.prepare("delete from page_vectors where artifact_id = ?").bind(artifact.id).run();
  indexLater(semanticEnv(c.env), c.executionCtx, artifact.id);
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
  const artifact = await getArtifact(c.env.DB, c.req.param("id"));
  if (!artifact) return apiError(c, 404, "not_found", "No artifact has this id (or it is in the trash).");
  const parsed = await readJson(c, moveSchema);
  if (!parsed.ok) return parsed.res;
  const move = parsed.value;
  const project = move.project === undefined ? artifact.project : await projectNamed(c.env.DB, move.project);
  if (
    move.project &&
    move.project !== project &&
    project === artifact.project &&
    move.parent === undefined &&
    move.position === undefined
  ) {
    return apiError(c, 409, "same_project", spellingStays(project!));
  }
  if (move.parent) {
    const problem = await parentProblem(c, move.parent, project, artifact);
    if (problem) return problem;
  }
  // Into another project: under its front page, unless the move names the parent (or the top).
  if (project !== artifact.project)
    await setProject(c.env.DB, artifact.id, project, { top: move.parent !== undefined });
  if (move.parent !== undefined && move.parent !== (project !== artifact.project ? null : artifact.parent)) {
    await setParent(c.env.DB, artifact.id, move.parent);
  }
  if (move.position !== undefined)
    await placeAmongSiblings(c.env.DB, await listProjectPages(c.env.DB, project), artifact.id, move.position);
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
  const artifact = await getArtifact(c.env.DB, c.req.param("id"));
  if (!artifact) return apiError(c, 404, "not_found", "No artifact has this id (or it is in the trash).");
  const parsed = await readJson(c, labelChangeSchema);
  if (!parsed.ok) return parsed.res;
  const labels = await changeLabels(c.env.DB, artifact.id, parsed.value);
  await audit(
    c.var.work,
    "artifact.labels",
    { type: "artifact", id: artifact.id },
    { metadata: { labels: labels.length } },
  );
  return c.json<LabelResponse>({ id: artifact.id, labels });
});

pagesApi.get("/artifacts/:id", async (c) => {
  const artifact = await getArtifact(c.env.DB, c.req.param("id"));
  if (!artifact) return apiError(c, 404, "not_found", "No artifact has this id (or it is in the trash).");
  const [versions, from, to, labels] = await Promise.all([
    listVersions(c.env.DB, artifact.id),
    linkedFrom(c.env.DB, artifact.id),
    linksTo(c.env.DB, artifact.id),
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
  const artifact = await getArtifact(c.env.DB, c.req.param("id"));
  if (!artifact) return apiError(c, 404, "not_found", "No artifact has this id (or it is in the trash).");
  const requested = Number(c.req.query("version") ?? artifact.current_version);
  const version = await getVersion(c.env.DB, artifact.id, requested);
  if (!version) return apiError(c, 404, "not_found", `Version ${requested} does not exist.`);
  const prefix = `/api/v1/artifacts/${artifact.id}/files/`;
  let path: string;
  try {
    path = decodeURIComponent(c.req.path.slice(prefix.length)) || version.entry;
  } catch {
    return apiError(c, 400, "bad_path", "The file's name in the address is not percent-encoded UTF-8.");
  }
  const file = Object.hasOwn(version.files, path) ? version.files[path] : undefined; // not "constructor"
  if (!file) return apiError(c, 404, "not_found", `Version ${requested} has no file ${path}.`);
  const object = await c.env.BLOBS.get(blobKey(file.sha256));
  if (!object) return apiError(c, 500, "blob_missing", `The stored bytes of ${path} are missing.`);
  return new Response(object.body, {
    headers: { "content-type": file.type, "x-artifact-version": String(version.version) },
  });
});

pagesApi.delete("/artifacts/:id", async (c) => {
  const id = c.req.param("id");
  // The pages under it move up, with its restriction.
  const trashed = await trashArtifact(c.env.DB, id);
  if (!trashed) return apiError(c, 404, "not_found", "No artifact has this id (or it is already in the trash).");
  await audit(c.var.work, "artifact.trash", { type: "artifact", id });
  return c.json({ trashed: true, restore: `${c.get("config").origin}/settings#trash` });
});
