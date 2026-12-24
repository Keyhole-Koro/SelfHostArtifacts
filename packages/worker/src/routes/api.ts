import {
  type ActivityResponse,
  type ArtifactDetail,
  type ArtifactSummary,
  artifactIdSchema,
  type BlobCheckResponse,
  type CommentListResponse,
  contentTypeFor,
  type DesignResponse,
  hashOf,
  type LabelResponse,
  type ListResponse,
  labelSchema,
  labelsSchema,
  MAX_FILE_BYTES,
  MAX_FILES_PER_VERSION,
  MAX_TEXT_CHARS,
  MAX_VERSION_BYTES,
  type Manifest,
  type MoveResponse,
  manifestSchema,
  type PairPollResponse,
  type PairStartResponse,
  type ProjectListResponse,
  type PublishResponse,
  projectSchema,
  SECRET_DEFAULT_HOURS,
  type SearchResponse,
  type SecretCreateResponse,
  type SecretListResponse,
  type SecretSummary,
  type SetPageResult,
  type SetPublishResponse,
  type SetRequest,
  SHA256_HEX,
  secretCreateSchema,
  secretSealSchema,
  setRequestSchema,
  type VersionFile,
} from "@artifact/shared";
import { type Context, Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../app-env.ts";
import { requireDevice } from "../auth/device.ts";
import { listActivity, record } from "../db/activity.ts";
import {
  type ArtifactRow,
  addVersion,
  createArtifact,
  getArtifact,
  getVersion,
  homeOf,
  listArtifacts,
  listProjectPages,
  listProjects,
  listVersions,
  type NewVersion,
  placeAmongSiblings,
  restoreArtifact,
  setParent,
  setProject,
  setVersionSource,
  subtreeOf,
  trashArtifact,
  versionText,
} from "../db/artifacts.ts";
import { recordAuditEvent } from "../db/audit.ts";
import {
  addComment,
  getComment,
  listComments,
  MAX_COMMENT_CHARS,
  MAX_QUOTE_CHARS,
  setResolved,
  threadPeople,
} from "../db/comments.ts";
import { changeLabels, labeledSearch, labelsOf } from "../db/labels.ts";
import { indexStatements, linkedFrom, linkStatements, linksTo, MARK_END, MARK_START } from "../db/search.ts";
import {
  createSecret,
  finishSecret,
  getSecret,
  listSecrets,
  sealSecret,
  secretStatus,
  secretSummary,
} from "../db/secrets.ts";
import { indexLater } from "../db/semantic.ts";
import {
  createSet,
  findSet,
  joinSet,
  leaveSet,
  setPageSources,
  setPages,
  touchSet,
  trashedSetPage,
} from "../db/sets.ts";
import { projectNamed, spellingStays } from "../db/spaces.ts";
import { createLoginLink, createUser, firstRoot, getUser, LOGIN_LINK_SECONDS } from "../db/users.ts";
import { designPages, MAX_DESIGN_CHARS } from "../design.ts";
import { semanticEnv } from "../env.ts";
import { apiError } from "../lib/api-error.ts";
import { attempt } from "../lib/attempt.ts";
import { pairingCode, randomId, randomToken, sha256Hex } from "../lib/encoding.ts";
import { safeNext } from "../lib/internal-path.ts";
import { issuesApi } from "./issues-api.ts";
import { vault } from "./vault.ts";

export const blobKey = (sha256: string) => `blobs/${sha256}`;

const PAIRING_MINUTES = 10;
const MAX_PENDING_PAIRINGS_PER_IP = 3;

export const api = new Hono<AppEnv>();

function artifactUrl(c: Context<AppEnv>, id: string): string {
  return `${c.get("config").origin}/a/${id}`;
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

async function readJson<T>(
  c: Context<AppEnv>,
  schema: z.ZodType<T>,
): Promise<{ ok: true; value: T } | { ok: false; res: Response }> {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return { ok: false, res: apiError(c, 400, "bad_request", "The body must be JSON.") };
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    const message = parsed.error.issues.map((i) => i.message).join("; ");
    return { ok: false, res: apiError(c, 400, "invalid_manifest", message) };
  }
  return { ok: true, value: parsed.data };
}

/** Looks up every file of the manifest in R2 and returns the version's file table. */
async function resolveFiles(
  c: Context<AppEnv>,
  manifest: Pick<Manifest, "files">,
): Promise<{ ok: true; files: Record<string, VersionFile> } | { ok: false; res: Response }> {
  const files: Record<string, VersionFile> = {};
  let total = 0;
  const missing: string[] = [];
  await Promise.all(
    Object.entries(manifest.files).map(async ([path, ref]) => {
      const sha256 = hashOf(ref);
      const head = await c.env.BLOBS.head(blobKey(sha256));
      if (!head) {
        missing.push(path);
        return;
      }
      total += head.size;
      files[path] = { sha256, size: head.size, type: contentTypeFor(path)! };
    }),
  );
  if (missing.length) {
    return {
      ok: false,
      res: apiError(c, 400, "missing_blobs", `These files were not uploaded: ${missing.sort().join(", ")}`, {
        missing,
      }),
    };
  }
  if (total > MAX_VERSION_BYTES) {
    return {
      ok: false,
      res: apiError(
        c,
        413,
        "too_large",
        `A version may hold at most 100MB; this one is ${Math.ceil(total / 1048576)}MB.`,
      ),
    };
  }
  return { ok: true, files };
}

// --- Pairing (unsigned: this is how a device gets its key registered) ---

const pairStartSchema = z.object({
  name: z.string().trim().min(1).max(64),
  public_key: z.string().regex(/^[A-Za-z0-9_-]{43}$/, "public_key must be a raw Ed25519 key in base64url"),
});

api.post("/devices/pair", async (c) => {
  const ip = c.req.header("cf-connecting-ip") ?? "unknown";
  if (c.env.PAIR_LIMITER) {
    const { success } = await c.env.PAIR_LIMITER.limit({ key: ip });
    if (!success) return apiError(c, 429, "rate_limited", "Too many login attempts. Wait a minute and try again.");
  }
  const parsed = await readJson(c, pairStartSchema);
  if (!parsed.ok) return parsed.res;
  const now = new Date();
  const pending = await c.env.DB.prepare(
    "select count(*) as n from pairings where status = 'pending' and expires_at > ? and requested_ip = ?",
  )
    .bind(now.toISOString(), ip)
    .first<{ n: number }>();
  if ((pending?.n ?? 0) >= MAX_PENDING_PAIRINGS_PER_IP) {
    return apiError(
      c,
      429,
      "rate_limited",
      "Too many logins from this address are waiting for approval. Approve or let them expire first.",
    );
  }
  const code = pairingCode();
  const expires = new Date(now.getTime() + PAIRING_MINUTES * 60_000).toISOString();
  await c.env.DB.prepare(
    "insert into pairings (code, name, public_key, requested_ip, expires_at) values (?, ?, ?, ?, ?)",
  )
    .bind(code, parsed.value.name, parsed.value.public_key, ip, expires)
    .run();
  return c.json<PairStartResponse>(
    { code, approve_url: `${c.get("config").origin}/pair/${code}`, expires_at: expires },
    201,
  );
});

api.get("/devices/pair/:code", async (c) => {
  const row = await c.env.DB.prepare("select status, device_id, expires_at from pairings where code = ?")
    .bind(c.req.param("code"))
    .first<{ status: string; device_id: string | null; expires_at: string }>();
  if (!row) return c.json<PairPollResponse>({ status: "expired" });
  if (row.status === "approved" && row.device_id)
    return c.json<PairPollResponse>({ status: "approved", device_id: row.device_id });
  if (row.status === "denied") return c.json<PairPollResponse>({ status: "denied" });
  if (Date.parse(row.expires_at) <= Date.now()) return c.json<PairPollResponse>({ status: "expired" });
  return c.json<PairPollResponse>({ status: "pending" });
});

// --- Everything below is signed by a paired device ---

const signed = new Hono<AppEnv>();
signed.use(requireDevice());

const checkSchema = z.object({ hashes: z.array(z.string().regex(SHA256_HEX)).max(MAX_FILES_PER_VERSION) });

signed.post("/blobs/check", async (c) => {
  const parsed = await readJson(c, checkSchema);
  if (!parsed.ok) return parsed.res;
  const unique = [...new Set(parsed.value.hashes)];
  const heads = await Promise.all(unique.map((h) => c.env.BLOBS.head(blobKey(h))));
  return c.json<BlobCheckResponse>({ missing: unique.filter((_, i) => !heads[i]) });
});

signed.put("/blobs/:sha256{[0-9a-f]{64}}", async (c) => {
  const sha256 = c.req.param("sha256");
  const length = Number(c.req.header("content-length"));
  if (!Number.isSafeInteger(length) || length < 0) {
    return apiError(c, 411, "length_required", "Send Content-Length with the file.");
  }
  if (length > MAX_FILE_BYTES) {
    return apiError(c, 413, "too_large", `A file may be at most 25MB; this one is ${Math.ceil(length / 1048576)}MB.`);
  }
  if (await c.env.BLOBS.head(blobKey(sha256))) return c.body(null, 204);
  try {
    // Streamed without reading it here; R2 rejects the write if the bytes do not hash to sha256.
    await c.env.BLOBS.put(blobKey(sha256), c.req.raw.body ?? new Uint8Array(), { sha256 });
  } catch {
    return apiError(c, 400, "bad_content_hash", "The file does not match its sha256.");
  }
  return c.body(null, 201);
});

/**
 * Checks that `parentId` can hold `page` (undefined: a new page) in `project`: it exists, is in that
 * project and is not the page or under it. Returns the error response, or undefined.
 */
async function parentProblem(
  c: Context<AppEnv>,
  parentId: string,
  project: string | null,
  page?: ArtifactRow,
): Promise<Response | undefined> {
  const parent = await getArtifact(c.env.DB, parentId);
  if (!parent) return apiError(c, 400, "bad_parent", "The parent page does not exist (or it is in the trash).");
  if (parent.project !== project) {
    return apiError(
      c,
      400,
      "bad_parent",
      `The parent page is in ${parent.project ? `the project ${parent.project}` : "no project"}; a page and its parent share one.`,
    );
  }
  if (page && subtreeOf(await listProjectPages(c.env.DB, project), page.id).has(parentId)) {
    return apiError(c, 400, "bad_parent", "A page cannot go under itself or a page below it.");
  }
  return undefined;
}

signed.post("/artifacts", async (c) => {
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
  await recordAuditEvent(c, {
    actorType: "device",
    actorId: device.id,
    actorLabel: device.name,
    action: "artifact.create",
    targetType: "artifact",
    targetId: id,
    metadata: { version: 1, externalHosts: manifest.allow_connect?.length ?? 0 },
  });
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

function conflict(c: Context<AppEnv>, current: number) {
  return apiError(
    c,
    409,
    "version_conflict",
    `Version ${current} is the latest. Read it, merge your changes into it, and publish again.`,
    { current_version: current },
  );
}

signed.put("/artifacts/:id", async (c) => {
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
  await recordAuditEvent(c, {
    actorType: "device",
    actorId: device.id,
    actorLabel: device.name,
    action: "artifact.update",
    targetType: "artifact",
    targetId: artifact.id,
    metadata: { version: base + 1, externalHosts: manifest.allow_connect?.length ?? 0 },
  });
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

/** The set's pages with each one's parent first, in the order the build gave them otherwise. */
function parentsFirst(pages: SetRequest["pages"]): SetRequest["pages"] {
  const out: SetRequest["pages"] = [];
  const placed = new Set<string>();
  const place = (p: SetRequest["pages"][number]): void => {
    if (placed.has(p.key)) return;
    const parent = p.parent ? pages.find((q) => q.key === p.parent) : undefined;
    if (parent) place(parent);
    placed.add(p.key);
    out.push(p);
  };
  pages.forEach(place);
  return out;
}

/**
 * Pages published together from one build: a map and a film of each of its flows, say. The set is found by
 * its project and key, each page by its key in the set, so publishing the same build again updates the same
 * pages at the same URLs; `adopt` makes pages that exist already into pages of the set. Every page's version
 * holds all of the set's files, so a page's links to the others' files work wherever it is opened; in the
 * viewer such a link opens that page (nav.js). A page keeps its version when its own file, the files the
 * pages share, its title, description and text are what it has already; it then takes the build's source,
 * since the same files now come from this build. Pages of the set that the build no longer has are listed in
 * `left` and stay (`artifact publish --prune` moves them to the trash). A page of the set that is in the trash
 * comes back, at its URL, when a build has its key again. Each page in the answer says what its bar shows now,
 * read back from the database, so the publisher can check every page names the build it just sent.
 */
signed.post("/sets", async (c) => {
  const parsed = await readJson(c, setRequestSchema);
  if (!parsed.ok) return parsed.res;
  const req = parsed.value;
  const db = c.env.DB;
  const device = c.get("device");
  const adopted = new Map<string, ArtifactRow>();
  for (const [key, id] of Object.entries(req.adopt ?? {})) {
    const page = await getArtifact(db, id);
    if (!page) return apiError(c, 400, "bad_adopt", `adopt: ${key}: no page has the id ${id} (or it is in the trash).`);
    adopted.set(key, page);
  }
  const top = req.parent ? await getArtifact(db, req.parent) : undefined;
  if (req.parent && !top)
    return apiError(c, 400, "bad_parent", "The parent page does not exist (or it is in the trash).");
  // The set's project: as asked; otherwise an adopted page's, or the parent's.
  const project = (await projectNamed(db, req.project)) ?? [...adopted.values()][0]?.project ?? top?.project ?? null;
  const where = (p: string | null) => (p ? `the project ${p}` : "no project");
  if (top && top.project !== project)
    return apiError(
      c,
      400,
      "bad_parent",
      `The parent page is in ${where(top.project)}; the set's pages are in ${where(project)}.`,
    );
  for (const [key, page] of adopted) {
    if (page.project !== project)
      return apiError(
        c,
        400,
        "bad_adopt",
        `adopt: ${key} is in ${where(page.project)}; the set's pages are in ${where(project)}.`,
      );
  }
  const resolved = await resolveFiles(c, req);
  if (!resolved.ok) return resolved.res;
  let set = await findSet(db, project, req.key);
  for (const [key, page] of adopted) {
    if (page.set_id && (page.set_id !== set?.id || page.set_key !== key)) {
      return apiError(
        c,
        400,
        "bad_adopt",
        `adopt: ${key} is already ${page.set_id === set?.id ? `the page ${page.set_key} of this set` : "a page of another set"}.`,
      );
    }
  }
  if (set) await touchSet(db, set.id, req.title ?? null);
  else {
    await createSet(db, randomId(), project, req.key, req.title ?? null);
    set = (await findSet(db, project, req.key))!;
  }
  const members = new Map((await setPages(db, set.id)).map((p) => [p.set_key, p]));
  const entries = new Set(req.pages.map((p) => p.entry));
  // The files the pages share: everything but the pages' own files.
  const shared = Object.entries(resolved.files).filter(([path]) => !entries.has(path));
  const allowConnect = [...(req.allow_connect ?? [])].sort();
  const ids = new Map<string, string>();
  const done = new Map<string, SetPageResult>();
  const happened = async (id: string, kind: "created" | "updated", version: number) => {
    await recordAuditEvent(c, {
      actorType: "device",
      actorId: device.id,
      actorLabel: device.name,
      action: kind === "created" ? "artifact.create" : "artifact.update",
      targetType: "artifact",
      targetId: id,
      metadata: { version, externalHosts: allowConnect.length, set: req.key },
    });
    indexLater(semanticEnv(c.env), c.executionCtx, id);
    await attempt("activity", () =>
      record(db, { artifactId: id, project, kind, actor: { deviceId: device.id, name: device.name }, version }),
    );
  };
  for (const page of parentsFirst(req.pages)) {
    const v: NewVersion = {
      title: page.title,
      description: page.description,
      text: page.text,
      links: page.links,
      labels: page.labels,
      entry: page.entry,
      files: resolved.files,
      allowConnect,
      deviceId: device.id,
      source: req.source ? JSON.stringify(req.source) : undefined,
    };
    // A page under another page of the set goes under that page; a top page under the request's parent, if it names one.
    const parent = page.parent ? ids.get(page.parent) : req.parent;
    let memberId = members.get(page.key)?.id ?? adopted.get(page.key)?.id;
    // The key's page is in the trash (deleted by hand, or pruned when a build no longer had it). The build has it
    // again, so it comes back at its URL; unless a page is adopted for the key, which takes it, and the page in the
    // trash stays there, out of the set.
    const trashed = members.has(page.key) ? undefined : await trashedSetPage(db, set.id, page.key);
    let restored = false;
    if (trashed && memberId) await leaveSet(db, trashed);
    else if (trashed) {
      const problem = parent ? await parentProblem(c, parent, project) : undefined;
      if (problem) return problem;
      await restoreArtifact(db, trashed, parent);
      await recordAuditEvent(c, {
        actorType: "device",
        actorId: device.id,
        actorLabel: device.name,
        action: "artifact.restore",
        targetType: "artifact",
        targetId: trashed,
        metadata: { set: req.key },
      });
      memberId = trashed;
      restored = true;
    }
    const current = memberId ? await getArtifact(db, memberId) : undefined;
    if (!current) {
      const id = randomId();
      await createArtifact(db, id, {
        ...v,
        project: project ?? undefined,
        parent: parent ?? (await homeOf(db, project))?.id,
      });
      await joinSet(db, id, set.id, page.key);
      ids.set(page.key, id);
      done.set(page.key, { key: page.key, id, url: artifactUrl(c, id), version: 1, status: "created" });
      await happened(id, "created", 1);
      continue;
    }
    ids.set(page.key, current.id);
    if (current.set_id !== set.id || current.set_key !== page.key) await joinSet(db, current.id, set.id, page.key);
    if (parent && parent !== current.parent) {
      const problem = await parentProblem(c, parent, project, current);
      if (problem) return problem;
      await setParent(db, current.id, parent);
    }
    const now = await getVersion(db, current.id, current.current_version);
    const same =
      !!now &&
      now.entry === page.entry &&
      now.files[page.entry]?.sha256 === resolved.files[page.entry]!.sha256 &&
      shared.every(([path, f]) => now.files[path]?.sha256 === f.sha256) &&
      Object.keys(now.files).every((path) => path in resolved.files || entries.has(path)) &&
      current.title === page.title &&
      (current.description ?? undefined) === page.description &&
      JSON.stringify([...now.allow_connect].sort()) === JSON.stringify(allowConnect) &&
      (page.text === undefined || (await versionText(db, current.id, current.current_version)) === page.text);
    if (same) {
      // The same files from this build: the version says what this build was made from.
      if (v.source !== undefined && JSON.stringify(now.source) !== v.source)
        await setVersionSource(db, current.id, current.current_version, v.source);
      done.set(page.key, {
        key: page.key,
        id: current.id,
        url: artifactUrl(c, current.id),
        version: current.current_version,
        status: restored ? "restored" : "unchanged",
      });
      continue;
    }
    if (!(await addVersion(db, current.id, current.current_version, v))) {
      const latest = await getArtifact(db, current.id);
      return conflict(c, latest?.current_version ?? current.current_version + 1);
    }
    done.set(page.key, {
      key: page.key,
      id: current.id,
      url: artifactUrl(c, current.id),
      version: current.current_version + 1,
      status: restored ? "restored" : "updated",
    });
    await happened(current.id, "updated", current.current_version + 1);
  }
  const left = [...members.values()]
    .filter((m) => !done.has(m.set_key))
    .map((m) => ({ key: m.set_key, id: m.id, url: artifactUrl(c, m.id) }));
  const shown = await setPageSources(db, set.id);
  const pages = req.pages.map((p) => {
    const page = done.get(p.key)!;
    return { ...page, source: shown.get(page.id) ?? null };
  });
  return c.json<SetPublishResponse>({ set: req.key, project, pages, left });
});

/** `?project=<name>` lists one project; `?project=` (empty) lists pages without a project; `?label=` those with a label. */
signed.get("/artifacts", async (c) => {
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

/** Pages whose title, description or text has every word of `q`. An agent sees every project. */
signed.get("/search", async (c) => {
  const q = (c.req.query("q") ?? "").slice(0, 200);
  const limit = Math.min(Math.max(Number(c.req.query("limit") ?? 20) || 20, 1), 100);
  const hits = await labeledSearch(semanticEnv(c.env), q, limit);
  return c.json<SearchResponse>({
    results: hits.map((h) => ({
      id: h.id,
      url: artifactUrl(c, h.id),
      title: h.title,
      project: h.project,
      updated_at: h.updated_at,
      snippet: h.snippet.replaceAll(MARK_START, "[[").replaceAll(MARK_END, "]]"),
      match: h.match,
    })),
  });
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
signed.put("/artifacts/:id/text", async (c) => {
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

/** A page's comments, oldest first: each thread's first comment, then its replies after it. */
signed.get("/artifacts/:id/comments", async (c) => {
  const artifact = await getArtifact(c.env.DB, c.req.param("id"));
  if (!artifact) return apiError(c, 404, "not_found", "No artifact has this id (or it is in the trash).");
  const rows = await listComments(c.env.DB, artifact.id);
  return c.json<CommentListResponse>({
    comments: rows.map((r) => ({
      id: r.id,
      reply_to: r.reply_to,
      author: r.author_name,
      by_agent: r.author_device !== null,
      body: r.body,
      quote: r.quote,
      version: r.version,
      resolved: r.resolved_at !== null,
      created_at: r.created_at,
    })),
  });
});

const commentSchema = z.object({
  body: z.string().trim().min(1).max(MAX_COMMENT_CHARS),
  reply_to: z.string().optional(),
  quote: z.string().trim().max(MAX_QUOTE_CHARS).optional(),
  resolve: z.boolean().optional(),
});

/** An agent comments on a page, or replies in a thread (and may settle it, after doing what it asked). */
signed.post("/artifacts/:id/comments", async (c) => {
  const artifact = await getArtifact(c.env.DB, c.req.param("id"));
  if (!artifact) return apiError(c, 404, "not_found", "No artifact has this id (or it is in the trash).");
  const parsed = await readJson(c, commentSchema);
  if (!parsed.ok) return parsed.res;
  const req = parsed.value;
  if (req.reply_to) {
    const first = await getComment(c.env.DB, req.reply_to);
    if (!first || first.artifact_id !== artifact.id || first.reply_to)
      return apiError(
        c,
        400,
        "bad_thread",
        "reply_to is not a thread on this page (use the id of a thread's first comment).",
      );
  } else if (req.resolve) {
    return apiError(c, 400, "bad_request", "resolve settles the thread you reply in; send it with reply_to.");
  }
  const device = c.get("device");
  const id = await addComment(c.env.DB, {
    artifact_id: artifact.id,
    version: artifact.current_version,
    reply_to: req.reply_to ?? null,
    author_user: null,
    author_device: device.id,
    author_name: device.name,
    body: req.body,
    quote: req.reply_to ? null : req.quote || null,
  });
  if (req.reply_to && req.resolve) await setResolved(c.env.DB, req.reply_to, true);
  await attempt("activity", async () => {
    const thread = req.reply_to ? await threadPeople(c.env.DB, req.reply_to) : [];
    const actor = { deviceId: device.id, name: device.name };
    await record(c.env.DB, {
      artifactId: artifact.id,
      project: artifact.project,
      kind: req.reply_to ? "replied" : "commented",
      actor,
      commentId: id,
      thread,
    });
    if (req.reply_to && req.resolve)
      await record(c.env.DB, {
        artifactId: artifact.id,
        project: artifact.project,
        kind: "resolved",
        actor,
        commentId: req.reply_to,
        thread,
      });
  });
  await recordAuditEvent(c, {
    actorType: "device",
    actorId: device.id,
    actorLabel: device.name,
    action: "comment.create",
    targetType: "artifact",
    targetId: artifact.id,
    metadata: { comment: id, reply: !!req.reply_to },
  });
  return c.json({ id, url: `${artifactUrl(c, artifact.id)}?comments=1#c-${req.reply_to ?? id}` }, 201);
});

/** What changed lately: everywhere, in one project (?project=) or on one page (?page=). */
signed.get("/activity", async (c) => {
  const limit = Math.min(Math.max(Number(c.req.query("limit") ?? 30) || 30, 1), 200);
  const rows = await listActivity(c.env.DB, {
    project: (await projectNamed(c.env.DB, c.req.query("project"))) || undefined,
    artifactId: c.req.query("page") || undefined,
    limit,
  });
  return c.json<ActivityResponse>({
    activity: rows.map((a) => ({
      at: a.at,
      kind: a.kind,
      actor: a.actor_name,
      by_agent: a.actor_device !== null,
      page: { id: a.artifact_id, url: artifactUrl(c, a.artifact_id), title: a.title, project: a.project },
      version: a.version,
      comment_id: a.comment_id,
    })),
  });
});

/** The owner's own design instructions: for every page, and for the pages of ?project=. */
signed.get("/design", async (c) => {
  const found = await designPages(c.env.DB, {
    project: (await projectNamed(c.env.DB, c.req.query("project")?.trim())) || null,
  });
  const pages = await Promise.all(
    found
      .filter((p) => !p.unused)
      .map(async (p) => {
        const text = (await (await c.env.BLOBS.get(blobKey(p.file.sha256)))?.text()) ?? "";
        return {
          id: p.id,
          url: artifactUrl(c, p.id),
          title: p.title,
          project: p.project,
          version: p.version,
          updated_at: p.updated_at,
          text: text.slice(0, MAX_DESIGN_CHARS),
          ...(text.length > MAX_DESIGN_CHARS ? { cut: true as const } : {}),
        };
      }),
  );
  return c.json<DesignResponse>({
    pages,
    left_out: found.flatMap((p) => (p.unused ? [{ url: artifactUrl(c, p.id), why: p.unused }] : [])),
  });
});

signed.get("/projects", async (c) => {
  return c.json<ProjectListResponse>({ projects: await listProjects(c.env.DB) });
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
signed.patch("/artifacts/:id", async (c) => {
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
  const device = c.get("device");
  await recordAuditEvent(c, {
    actorType: "device",
    actorId: device.id,
    actorLabel: device.name,
    action: "artifact.move",
    targetType: "artifact",
    targetId: artifact.id,
    metadata: { project: moved.project, parent: moved.parent, position: moved.position },
  });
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
signed.post("/artifacts/:id/labels", async (c) => {
  const artifact = await getArtifact(c.env.DB, c.req.param("id"));
  if (!artifact) return apiError(c, 404, "not_found", "No artifact has this id (or it is in the trash).");
  const parsed = await readJson(c, labelChangeSchema);
  if (!parsed.ok) return parsed.res;
  const labels = await changeLabels(c.env.DB, artifact.id, parsed.value);
  const device = c.get("device");
  await recordAuditEvent(c, {
    actorType: "device",
    actorId: device.id,
    actorLabel: device.name,
    action: "artifact.labels",
    targetType: "artifact",
    targetId: artifact.id,
    metadata: { labels: labels.length },
  });
  return c.json<LabelResponse>({ id: artifact.id, labels });
});

signed.get("/artifacts/:id", async (c) => {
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

signed.get("/artifacts/:id/files/*", async (c) => {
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

signed.delete("/artifacts/:id", async (c) => {
  const id = c.req.param("id");
  // The pages under it move up, with its restriction.
  const trashed = await trashArtifact(c.env.DB, id);
  if (!trashed) return apiError(c, 404, "not_found", "No artifact has this id (or it is already in the trash).");
  const device = c.get("device");
  await recordAuditEvent(c, {
    actorType: "device",
    actorId: device.id,
    actorLabel: device.name,
    action: "artifact.trash",
    targetType: "artifact",
    targetId: id,
  });
  return c.json({ trashed: true, restore: `${c.get("config").origin}/settings#trash` });
});

const loginLinkSchema = z.object({ next: z.string().max(2000).optional() });

/**
 * A single-use sign-in link for the browser, for `artifact open`. It signs in as the user who
 * approved this device, but only with permission to browse artifacts. An unowned device may
 * create the first owner during initial bootstrap; it is never transferred to an existing owner.
 */
signed.post("/login-links", async (c) => {
  const parsed = await readJson(c, loginLinkSchema);
  if (!parsed.ok) return parsed.res;
  const device = c.get("device");
  let user = device.userId ? await getUser(c.env.DB, device.userId) : null;
  if (!user && device.userId) {
    // This should normally be handled by deleteUser. Fail closed if an inconsistent row remains.
    await c.env.DB.prepare("update devices set revoked_at = coalesce(revoked_at, ?) where id = ?")
      .bind(new Date().toISOString(), device.id)
      .run();
    return apiError(
      c,
      403,
      "device_owner_missing",
      "The person who approved this device no longer exists. Pair it again.",
    );
  }
  if (!user) {
    const root = await firstRoot(c.env.DB);
    if (root) {
      // Null ownership is reserved for first-owner bootstrap. Never transfer an orphaned key to
      // another owner, because it may belong to a user who was removed.
      await c.env.DB.prepare("update devices set revoked_at = coalesce(revoked_at, ?) where id = ?")
        .bind(new Date().toISOString(), device.id)
        .run();
      return apiError(c, 403, "device_owner_missing", "This device is not associated with an account. Pair it again.");
    }
    user = await createUser(c.env.DB, { name: "Owner", role: "root" });
    await c.env.DB.prepare("update devices set user_id = ? where id = ? and user_id is null")
      .bind(user.id, device.id)
      .run();
  }
  const next = safeNext(parsed.value.next, c.get("config").origin);
  const token = await createLoginLink(c.env.DB, user.id, next, "device");
  await recordAuditEvent(c, {
    actorType: "device",
    actorId: device.id,
    actorLabel: device.name,
    action: "auth.device_link_create",
    targetType: "user",
    targetId: user.id,
  });
  return c.json({ url: `${c.get("config").origin}/auth/link/${token}`, expires_in: LOGIN_LINK_SECONDS }, 201);
});

// --- Secret handoff: the recipient's browser holds the key; the API only relays ciphertext ---

signed.post("/secrets", async (c) => {
  const parsed = await readJson(c, secretCreateSchema);
  if (!parsed.ok) return parsed.res;
  const { label, expires_in_hours, share } = parsed.value;
  const mode = share ? "share" : "request";
  const id = randomId();
  const token = randomToken();
  const expiresAt = new Date(Date.now() + (expires_in_hours ?? SECRET_DEFAULT_HOURS) * 3600e3).toISOString();
  const device = c.get("device");
  await createSecret(c.env.DB, {
    id,
    mode,
    tokenHash: await sha256Hex(token),
    label,
    deviceId: device.id,
    expiresAt,
    // Share mode: the inner envelope; its key is in the part of the link the server never sees.
    ...(share ? { ciphertext: JSON.stringify(share) } : {}),
  });
  await recordAuditEvent(c, {
    actorType: "device",
    actorId: device.id,
    actorLabel: device.name,
    action: "secret.create",
    targetType: "secret",
    targetId: id,
    metadata: { hours: expires_in_hours ?? SECRET_DEFAULT_HOURS, mode },
  });
  return c.json<SecretCreateResponse>(
    { id, mode, url: `${c.get("config").origin}/secret/${token}`, label, expires_at: expiresAt },
    201,
  );
});

signed.get("/secrets", async (c) => {
  const limit = Math.min(Math.max(Number(c.req.query("limit") ?? 25) || 25, 1), 200);
  const rows = await listSecrets(c.env.DB, limit);
  return c.json<SecretListResponse>({ secrets: rows.map((r) => secretSummary(r)) });
});

const SECRET_NOT_FOUND = "No secret request has this id.";

signed.get("/secrets/:id", async (c) => {
  const row = await getSecret(c.env.DB, c.req.param("id"));
  if (!row) return apiError(c, 404, "not_found", SECRET_NOT_FOUND);
  return c.json<SecretSummary>(secretSummary(row));
});

signed.put("/secrets/:id/sealed", async (c) => {
  const row = await getSecret(c.env.DB, c.req.param("id"));
  if (!row) return apiError(c, 404, "not_found", SECRET_NOT_FOUND);
  if (row.mode === "share") {
    return apiError(
      c,
      409,
      "share_mode",
      "This is a share link: its ciphertext was put when it was made, and the first browser that opens it reads it.",
    );
  }
  const status = secretStatus(row);
  if (status === "waiting") {
    return apiError(
      c,
      409,
      "not_claimed",
      "Nobody has opened the link yet. Send it to the recipient, then wait until the status is claimed.",
    );
  }
  if (status === "sealed")
    return apiError(
      c,
      409,
      "already_sealed",
      "This request already holds a secret. Delete it and make a new request to send another.",
    );
  if (status !== "claimed") return apiError(c, 410, "gone", `This request has ended (${status}). Make a new request.`);
  const parsed = await readJson(c, secretSealSchema);
  if (!parsed.ok) return parsed.res;
  if (!(await sealSecret(c.env.DB, row.id, JSON.stringify(parsed.value.envelope)))) {
    return apiError(c, 409, "not_sealed", "The request changed while sending. Check its status and try again.");
  }
  const device = c.get("device");
  await recordAuditEvent(c, {
    actorType: "device",
    actorId: device.id,
    actorLabel: device.name,
    action: "secret.seal",
    targetType: "secret",
    targetId: row.id,
  });
  return c.json({ status: "sealed" });
});

signed.delete("/secrets/:id", async (c) => {
  const row = await getSecret(c.env.DB, c.req.param("id"));
  if (!row) return apiError(c, 404, "not_found", SECRET_NOT_FOUND);
  const finished = await finishSecret(c.env.DB, row.id, "device");
  if (finished) {
    const device = c.get("device");
    await recordAuditEvent(c, {
      actorType: "device",
      actorId: device.id,
      actorLabel: device.name,
      action: "secret.delete",
      targetType: "secret",
      targetId: row.id,
    });
  }
  return c.json({ deleted: true, status: finished ? "deleted" : secretStatus(row) });
});

// --- The vault (routes/vault.ts): wrapped keys and ciphertexts that only the members' keys open ---
signed.route("/vault", vault);

// --- Issues (routes/issues-api.ts): what is to be done, and where each thing stands ---
signed.route("/issues", issuesApi);

api.route("/", signed);

// Before the pages answer with their sign-in.
api.all("*", (c) => apiError(c, 404, "not_found", "This site has no such address. It may be older than your CLI."));
