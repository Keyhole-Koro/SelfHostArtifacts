import type { SetPageResult, SetRequest } from "@artifact/shared";
import { audit } from "../core/audit.ts";
import { randomId } from "../core/encoding.ts";
import { Refusal } from "../core/refusal.ts";
import type { Work } from "../core/work.ts";
import { projectNamed } from "../projects/spaces.ts";
import { checkParent, createPage, inProject, type Made, resolveFiles, saveVersion } from "./publish.ts";
import { insertSet, leaveSet, membersOf, setPages, setsWithKey, touchSet } from "./sets.ts";
import {
  type ArtifactRow,
  getArtifact,
  getVersion,
  type NewVersion,
  restoreArtifact,
  setVersionSource,
  type VersionRow,
  versionText,
} from "./store.ts";
import { move } from "./tree.ts";

type BuildPage = SetRequest["pages"][number];
type Parent = Pick<ArtifactRow, "id" | "project">;
type Published = Made & Pick<SetPageResult, "status">;

export interface PublishedSet {
  project: string | null;
  pages: Omit<SetPageResult, "url">[];
  /** The pages of the set that the build no longer has. */
  left: { key: string; id: string }[];
}

/** A build, with what the site has of it already. */
interface Build {
  asked: SetRequest;
  files: NewVersion["files"];
  project: string | null;
  setId: string;
  /** The pages of the set by key, also those in the trash. */
  members: Map<string, ArtifactRow>;
  adopted: Map<string, ArtifactRow>;
}

/**
 * Publishes the pages of one build together: a map and a film of each of its flows, say. The set is found by its
 * project and key, each page by its key in the set, so that the same build updates the same pages at the same URLs;
 * `adopt` makes pages that are there already into pages of the set. Every page's version holds all of the set's files,
 * so that a page's links to the others' files work wherever it is opened; in the viewer such a link opens that page
 * (nav.js). What the build no longer has is listed in `left` and stays: `artifact publish --prune` moves it to the
 * trash. Each page in the answer says what its bar shows now, read back from the database, so that the publisher can
 * check that every page names the build it just sent.
 */
export async function publishSet(work: Work, asked: SetRequest): Promise<PublishedSet> {
  const { db } = work;
  const { project, top, adopted } = await projectOf(work, asked);
  const files = await resolveFiles(work, asked.files);
  const setId = await setFor(work, asked, project, adopted);
  const members = new Map((await membersOf(db, setId)).map((page) => [page.set_key, page]));
  const build = { asked, files, project, setId, members, adopted };
  const done = new Map<string, Published>();
  for (const page of parentsFirst(asked.pages)) {
    // A page under another page of the set goes under that page; a top page under the request's parent, if it names one.
    const parent = page.parent ? done.get(page.parent) : top;
    done.set(page.key, await publishMember(work, build, page, parent));
  }
  const sources = new Map((await setPages(db, setId)).map((page) => [page.id, page.source]));
  return {
    project,
    pages: asked.pages.map(({ key }) => {
      const { id, version, status } = done.get(key)!;
      return { key, id, version, status, source: sources.get(id) ?? null };
    }),
    left: [...members]
      .filter(([key, page]) => !page.deleted_at && !done.has(key))
      .map(([key, page]) => ({ key, id: page.id })),
  };
}

/** The project of a build's pages, with the page it goes under and the pages it adopts, which have to be in it. */
async function projectOf(
  { db }: Work,
  asked: SetRequest,
): Promise<Pick<Build, "project" | "adopted"> & { top?: ArtifactRow }> {
  const adopted = new Map<string, ArtifactRow>();
  for (const [key, id] of Object.entries(asked.adopt ?? {})) {
    const page = await getArtifact(db, id);
    if (!page) throw new Refusal(400, "bad_adopt", `adopt: ${key}: no page has the id ${id} (or it is in the trash).`);
    adopted.set(key, page);
  }
  const top = asked.parent ? await getArtifact(db, asked.parent) : undefined;
  if (asked.parent && !top)
    throw new Refusal(400, "bad_parent", "The parent page does not exist (or it is in the trash).");
  // As asked; otherwise an adopted page's, or the parent's.
  const project = (await projectNamed(db, asked.project)) ?? [...adopted.values()][0]?.project ?? top?.project ?? null;
  if (top && top.project !== project)
    throw new Refusal(
      400,
      "bad_parent",
      `The parent page is ${inProject(top.project)}; the set's pages are ${inProject(project)}.`,
    );
  for (const [key, page] of adopted)
    if (page.project !== project)
      throw new Refusal(
        400,
        "bad_adopt",
        `adopt: ${key} is ${inProject(page.project)}; the set's pages are ${inProject(project)}.`,
      );
  return { project, top, adopted };
}

/** The id of the set that a build names, which is made the first time. */
async function setFor(
  { db }: Work,
  { key, title }: SetRequest,
  project: string | null,
  adopted: Build["adopted"],
): Promise<string> {
  const known = await findSet(db, key, project);
  for (const [name, page] of adopted)
    if (page.set_id && (page.set_id !== known || page.set_key !== name))
      throw new Refusal(
        400,
        "bad_adopt",
        `adopt: ${name} is already ${page.set_id === known ? `the page ${page.set_key} of this set` : "a page of another set"}.`,
      );
  if (known) {
    await touchSet(db, known, title ?? null);
    return known;
  }
  const id = randomId();
  await insertSet(db, { id, project, key, title: title ?? null });
  return id;
}

async function findSet(db: D1Database, key: string, project: string | null): Promise<string | undefined> {
  // A set keeps its project's name as it was; the pages may have been moved to another spelling of it since.
  for (const set of await setsWithKey(db, key, project))
    if (set.project === project || (await projectNamed(db, set.project)) === project) return set.id;
  return undefined;
}

/** The pages with each one's parent first, in the order the build gave them otherwise. */
function parentsFirst(pages: BuildPage[]): BuildPage[] {
  const byKey = new Map(pages.map((page) => [page.key, page]));
  const placed = new Set<BuildPage>();
  const place = (page: BuildPage): void => {
    if (placed.has(page)) return;
    if (page.parent) place(byKey.get(page.parent)!);
    placed.add(page);
  };
  pages.forEach(place);
  return [...placed];
}

/** Does what one page of a build needs: makes it, brings it back, moves it, or gives it a version or only a source. */
async function publishMember(work: Work, build: Build, page: BuildPage, parent?: Parent): Promise<Published> {
  const { db } = work;
  const { asked, files, project, setId } = build;
  const { key, title, description, entry, text, links, labels } = page;
  const allow_connect = (asked.allow_connect ?? []).toSorted();
  const next = { title, description, entry, files, allow_connect, text, links, labels, source: asked.source };
  const set = { id: setId, key };
  const notes = { set: asked.key };
  const { member, restored } = await memberWith(work, build, key, parent);
  if (!member) {
    const place = { project: parent ? parent.project : project, parent: parent?.id, set };
    return { ...(await createPage(work, next, place, { notes })), status: "created" };
  }
  // Once somebody has moved the page, or the one it goes under, to another project, it stays where it is.
  const above = member.project === project && parent?.project === project ? parent.id : undefined;
  if (above && above !== member.parent) await checkParent(work, above, project, member);
  const place = { project: member.project, parent: above, set };
  const now = await getVersion(db, member.id, member.current_version);
  if (now && (await shows(work, build, member, now, next))) {
    await move(db, member, place);
    // The same files from this build: the version says what this build was made from.
    if (asked.source && JSON.stringify(now.source) !== JSON.stringify(asked.source))
      await setVersionSource(db, member.id, now.version, asked.source);
    const kept = { id: member.id, version: now.version, project: member.project };
    return { ...kept, status: restored ? "restored" : "unchanged" };
  }
  const made = await saveVersion(work, member, next, { place, notes });
  return { ...made, status: restored ? "restored" : "updated" };
}

/**
 * The page with a key of the set, if there is one. When it is in the trash (deleted by hand, or pruned when a build no
 * longer had it), it comes back at its URL, since the build has it again; unless a page is adopted for the key, which
 * takes it, and the page in the trash stays there, out of the set.
 */
async function memberWith(
  work: Work,
  { asked, members, adopted }: Build,
  key: string,
  parent?: Parent,
): Promise<{ member?: ArtifactRow; restored?: boolean }> {
  const member = members.get(key);
  if (!member?.deleted_at) return { member: member ?? adopted.get(key) };
  if (adopted.has(key)) {
    await leaveSet(work.db, member.id);
    return { member: adopted.get(key) };
  }
  await restoreArtifact(work.db, member.id, parent?.id);
  await audit(work, "artifact.restore", { type: "artifact", id: member.id }, { metadata: { set: asked.key } });
  return { member: await getArtifact(work.db, member.id), restored: true };
}

/** Whether a page is already as the build has it. The own files of the other pages may differ: only they show them. */
async function shows(
  { db }: Work,
  { asked, files }: Build,
  page: ArtifactRow,
  now: VersionRow,
  next: NewVersion,
): Promise<boolean> {
  const others = new Set(asked.pages.map(({ entry }) => entry).filter((entry) => entry !== next.entry));
  return (
    now.entry === next.entry &&
    Object.entries(files).every(([path, { sha256 }]) => others.has(path) || now.files[path]?.sha256 === sha256) &&
    Object.keys(now.files).every((path) => path in files) &&
    page.title === next.title &&
    (page.description ?? undefined) === next.description &&
    JSON.stringify(now.allow_connect.toSorted()) === JSON.stringify(next.allow_connect) &&
    (next.text === undefined || next.text === (await versionText(db, page.id, now.version)))
  );
}
