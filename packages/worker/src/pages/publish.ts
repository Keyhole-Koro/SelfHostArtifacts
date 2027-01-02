import { contentTypeFor, hashOf, MAX_FILES_PER_VERSION, MAX_VERSION_BYTES, type Manifest } from "@codesk/shared";
import type { Restriction } from "../access/restrictions.ts";
import { attempt } from "../core/attempt.ts";
import { type AuditMetadata, audit } from "../core/audit.ts";
import { randomId } from "../core/encoding.ts";
import { Refusal } from "../core/refusal.ts";
import { first, type Sql, sql } from "../core/sql.ts";
import type { Work } from "../core/work.ts";
import { projectNamed } from "../projects/projects.ts";
import { record, refreshUpdate } from "./activity.ts";
import { blobsKept } from "./blobs.ts";
import { homeOf } from "./lists.ts";
import { leave } from "./presence.ts";
import { indexLater } from "./semantic.ts";
import { addVersion, getPage, insertPage, type Maker, type NewVersion, type PageRecord } from "./store.ts";
import { canHold, moving, overtaken, type Place } from "./tree.ts";
import { pageTarget, setWatch } from "./watches.ts";

/**
 * How a version of a page is made, whoever makes it: an agent with a manifest, a build with a set of pages
 * (publish-set.ts), or somebody in the browser (editing.ts).
 */

export interface Made {
  id: string;
  version: number;
  project: string | null;
}

export interface How {
  /** More for the audit log. */
  notes?: AuditMetadata;
  /** The page saved by itself, while somebody filled in its fields. */
  autosave?: boolean;
}

/** What is written together with a new page, by its id, or not at all: neither is the page, unless `holds` is true. */
export type Beside = (id: string) => { holds: Sql; statements: Sql[] };

/** Publishes a new page. `closed`: only the owner sees it, until they let somebody in. */
export async function publishPage(
  work: Work,
  { project, parent, files, ...said }: Manifest,
  { closed }: { closed?: boolean } = {},
): Promise<Made> {
  // The parent's project is the page's; a different project named with it is a mistake.
  const above = parent ? await getPage(work.db, parent) : undefined;
  const named = (await projectNamed(work.db, project)) ?? above?.project ?? null;
  if (parent) await checkParent(work, parent, named);
  const restriction = closed ? "view" : undefined;
  return createPage(work, { ...said, files: await resolveFiles(work, files) }, { project: named, parent, restriction });
}

/** Publishes the next version of a page, and moves the page if the manifest says where. */
export async function publishVersion(
  work: Work,
  page: PageRecord,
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
  { project, parent, set, restriction }: Place & { restriction?: Restriction | undefined },
  { beside, ...how }: How & { beside?: Beside } = {},
): Promise<Made> {
  const made = { id: randomId(), version: 1, project };
  const more = beside?.(made.id);
  const above = parent === undefined ? ((await homeOf(work.db, project))?.id ?? null) : parent;
  const place = { project, parent: above, set, restriction };
  // A page takes on what restricts the one above it. Under one that is in the trash by now, it would be open to all.
  const fits = canHold(above, project);
  const holds = more ? sql`${fits} and ${more.holds}` : fits;
  if (!(await insertPage(work.db, made.id, version, makerOf(work), place, { holds, statements: more?.statements }))) {
    if (above) await checkParent(work, above, project);
    throw new Refusal(409, "overtaken", "Something that this page needs has just been changed. Try again.");
  }
  await versionMade(work, "created", made, version, how);
  return made;
}

/** Makes the next version of a page and moves the page to its place, or neither: `page` may be behind by then. */
export async function saveVersion(
  work: Work,
  page: PageRecord,
  version: NewVersion,
  { place = page, ...how }: How & { place?: Place } = {},
): Promise<Made> {
  const made = { id: page.id, version: page.current_version + 1, project: place.project };
  const moves = await moving(work, page, place);
  if (!(await addVersion(work.db, page.id, made.version, version, makerOf(work), moves))) {
    const latest = await getPage(work.db, page.id);
    if (latest && latest.current_version !== page.current_version) throw conflict(work, latest.current_version);
    throw await overtaken(work.db, page.id);
  }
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
  indexLater(work, id);
  await attempt("activity", async () => {
    // Filling in saves at every pause: the same person's "updated" of a moment ago is brought up to date.
    if (!(autosave && (await refreshUpdate(db, id, by.id, version))))
      await record(work, { pageId: id, project, kind, version });
    if (by.type === "device") return;
    await setWatch(db, by.id, pageTarget(id), true);
    await leave(db, id, by.id);
  });
}

function makerOf({ actor }: Work): Maker {
  if (actor.type === "user" || actor.type === "device") return actor;
  throw new Error("Only a person or an agent makes a version.");
}

/** Looks up every file of a manifest. `others` are those that the version has besides. */
export async function resolveFiles(
  { db }: Work,
  asked: Manifest["files"],
  others: NewVersion["files"] = {},
): Promise<NewVersion["files"]> {
  const files: NewVersion["files"] = {};
  const missing: string[] = [];
  const kept = await blobsKept(db, Object.values(asked).map(hashOf));
  for (const [path, ref] of Object.entries(asked)) {
    const sha256 = hashOf(ref);
    const size = kept.get(sha256);
    if (size === undefined) missing.push(path);
    else files[path] = { sha256, size, type: contentTypeFor(path)! };
  }
  if (missing.length)
    throw new Refusal(400, "missing_blobs", `These files were not uploaded: ${missing.sort().join(", ")}`, { missing });
  const all = Object.values({ ...others, ...files });
  if (all.length > MAX_FILES_PER_VERSION)
    throw new Refusal(413, "too_large", `A version may hold at most ${MAX_FILES_PER_VERSION} files.`);
  const total = all.reduce((sum, file) => sum + file.size, 0);
  if (total > MAX_VERSION_BYTES)
    throw new Refusal(
      413,
      "too_large",
      `A version may hold at most 100MB; this one is ${Math.ceil(total / 1048576)}MB.`,
    );
  return files;
}

export const inProject = (project: string | null) => (project ? `in the project ${project}` : "in no project");

/**
 * Refuses a parent that cannot hold `page` (undefined: a new page) in `project`: it has to be there, in that project,
 * and neither the page itself nor under it.
 */
export async function checkParent(
  { db }: Work,
  parentId: string,
  project: string | null,
  page?: PageRecord,
): Promise<void> {
  const parent = await first<Pick<PageRecord, "project"> & { fits: number }>(
    db,
    sql`select project, ${canHold(parentId, project, page?.id)} as fits from artifacts
      where id = ${parentId} and deleted_at is null`,
  );
  if (!parent) throw new Refusal(400, "bad_parent", "The parent page does not exist (or it is in the trash).");
  if (parent.project !== project)
    throw new Refusal(
      400,
      "bad_parent",
      `The parent page is ${inProject(parent.project)}; a page and its parent share one.`,
    );
  if (!parent.fits) throw new Refusal(400, "bad_parent", "A page cannot go under itself or a page below it.");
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
