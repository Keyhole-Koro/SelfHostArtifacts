import { contentTypeFor, hashOf, MAX_VERSION_BYTES, type Manifest } from "@artifact/shared";
import { attempt } from "../core/attempt.ts";
import { type AuditMetadata, audit } from "../core/audit.ts";
import { randomId } from "../core/encoding.ts";
import { semanticEnv } from "../core/env.ts";
import { Refusal } from "../core/refusal.ts";
import type { Work } from "../core/work.ts";
import { projectNamed } from "../projects/spaces.ts";
import { pageTarget, record, refreshUpdate, setWatch } from "./activity.ts";
import { blobKey } from "./blobs.ts";
import { homeOf } from "./lists.ts";
import { leave } from "./presence.ts";
import { indexLater } from "./semantic.ts";
import { type ArtifactRow, addVersion, createArtifact, getArtifact, type Maker, type NewVersion } from "./store.ts";
import { type Place, setParent, setProject, subtreeOf, wholeTree } from "./tree.ts";

/**
 * How a version of a page is made, whoever makes it: an agent with a manifest, a build with a set of pages
 * (api/sets.ts), or somebody in the browser (screens/edit.tsx).
 */

export interface Made {
  id: string;
  version: number;
  project: string | null;
}

interface How {
  /** More for the audit log. */
  notes?: AuditMetadata;
  /** The page saved by itself, while somebody filled in its fields. */
  autosave?: boolean;
}

/** Publishes a new page. */
export async function publishPage(work: Work, { project, parent, files, ...said }: Manifest): Promise<Made> {
  // The parent's project is the page's; a different project named with it is a mistake.
  const above = parent ? await getArtifact(work.db, parent) : undefined;
  const named = (await projectNamed(work.db, project)) ?? above?.project ?? null;
  if (parent) await checkParent(work, parent, named);
  return createPage(work, { ...said, files: await resolveFiles(work, files) }, { project: named, parent });
}

/** Publishes the next version of a page, and moves the page if the manifest says where. */
export async function publishVersion(
  work: Work,
  page: ArtifactRow,
  { base_version, project, parent, files, ...said }: Manifest,
): Promise<Made> {
  if (base_version && base_version !== page.current_version) throw conflict(work, page.current_version);
  const named = (await projectNamed(work.db, project)) ?? page.project;
  if (parent) await checkParent(work, parent, named, page);
  const version = { ...said, files: await resolveFiles(work, files) };
  return saveVersion(work, page, version, { place: { project: named, parent } });
}

/** Makes a page with its first version. */
export async function createPage(
  work: Work,
  version: NewVersion,
  { project, parent }: Place,
  how: How = {},
): Promise<Made> {
  const made = { id: randomId(), version: 1, project };
  const above = parent === undefined ? ((await homeOf(work.db, project))?.id ?? null) : parent;
  await createArtifact(work.db, made.id, version, makerOf(work), { project, parent: above });
  await versionMade(work, "created", made, version, how);
  return made;
}

/** Makes the next version of a page, unless there is one already that `page` does not know of. */
export async function saveVersion(
  work: Work,
  page: ArtifactRow,
  version: NewVersion,
  { place = page, ...how }: How & { place?: Place } = {},
): Promise<Made> {
  const made = { id: page.id, version: page.current_version + 1, project: place.project };
  if (!(await addVersion(work.db, page.id, made.version, version, makerOf(work)))) {
    const latest = await getArtifact(work.db, page.id);
    throw conflict(work, latest?.current_version ?? made.version);
  }
  if (place.project !== page.project) await setProject(work.db, page.id, place.project);
  if (place.parent && place.parent !== page.parent) await setParent(work.db, page.id, place.parent);
  await versionMade(work, "updated", made, version, how);
  return made;
}

/** What follows once a version is stored: the audit log, the search by meaning, the feed, and who edits the page. */
async function versionMade(
  work: Work,
  kind: "created" | "updated",
  { id, version, project }: Made,
  { allow_connect = [] }: NewVersion,
  { notes, autosave }: How,
): Promise<void> {
  const { db } = work;
  const by = makerOf(work);
  const metadata = {
    version,
    ...(by.type === "user" ? { browser: true } : { externalHosts: allow_connect.length }),
    ...notes,
    ...(autosave ? { autosave } : {}),
  };
  await audit(work, kind === "created" ? "artifact.create" : "artifact.update", { type: "artifact", id }, { metadata });
  indexSoon(work, id);
  await attempt("activity", async () => {
    if (by.type === "device") {
      await record(db, { artifactId: id, project, kind, actor: { deviceId: by.id, name: by.name }, version });
      return;
    }
    // Filling in saves at every pause: the same person's "updated" of a moment ago is brought up to date.
    if (!(autosave && (await refreshUpdate(db, id, by.id, version))))
      await record(db, { artifactId: id, project, kind, actor: { userId: by.id, name: by.name }, version });
    await setWatch(db, by.id, pageTarget(id), true);
    await leave(db, id, by.id);
  });
}

function makerOf({ actor }: Work): Maker {
  if (actor.type === "user" || actor.type === "device") return actor;
  throw new Error("Only a person or an agent makes a version.");
}

/** The search by meaning reads the page after the answer is sent. */
export function indexSoon(work: Work, id: string): void {
  indexLater(semanticEnv(work.env), { waitUntil: (done) => work.later("semantic index", () => done) }, id);
}

/** Looks up every file of a manifest in the bucket. */
export async function resolveFiles({ blobs }: Work, asked: Manifest["files"]): Promise<NewVersion["files"]> {
  const files: NewVersion["files"] = {};
  const missing: string[] = [];
  const stored = await Promise.all(Object.values(asked).map((ref) => blobs.head(blobKey(hashOf(ref)))));
  Object.entries(asked).forEach(([path, ref], i) => {
    const object = stored[i];
    if (object) files[path] = { sha256: hashOf(ref), size: object.size, type: contentTypeFor(path)! };
    else missing.push(path);
  });
  if (missing.length)
    throw new Refusal(400, "missing_blobs", `These files were not uploaded: ${missing.sort().join(", ")}`, { missing });
  const total = Object.values(files).reduce((sum, file) => sum + file.size, 0);
  if (total > MAX_VERSION_BYTES)
    throw new Refusal(
      413,
      "too_large",
      `A version may hold at most 100MB; this one is ${Math.ceil(total / 1048576)}MB.`,
    );
  return files;
}

/**
 * Refuses a parent that cannot hold `page` (undefined: a new page) in `project`: it has to be there, in that project,
 * and neither the page itself nor under it.
 */
export async function checkParent(
  { db }: Work,
  parentId: string,
  project: string | null,
  page?: ArtifactRow,
): Promise<void> {
  const parent = await getArtifact(db, parentId);
  if (!parent) throw new Refusal(400, "bad_parent", "The parent page does not exist (or it is in the trash).");
  if (parent.project !== project)
    throw new Refusal(
      400,
      "bad_parent",
      `The parent page is in ${parent.project ? `the project ${parent.project}` : "no project"}; a page and its parent share one.`,
    );
  if (page && subtreeOf(await wholeTree(db, project), page.id).has(parentId))
    throw new Refusal(400, "bad_parent", "A page cannot go under itself or a page below it.");
}

/** Another version was saved meanwhile. An agent reads what to do, the script of an editor knows (`more` helps it). */
export const conflict = ({ actor }: Work, current: number, more: object = {}) =>
  new Refusal(
    409,
    "version_conflict",
    actor.type === "user"
      ? "version_conflict"
      : `Version ${current} is the latest. Read it, merge your changes into it, and publish again.`,
    { current_version: current, ...more },
  );
