import { type SetPageResult, type SetPublishResponse, type SetRequest, setRequestSchema } from "@artifact/shared";
import { Hono } from "hono";
import type { AppEnv } from "../../core/app.ts";
import { audit } from "../../core/audit.ts";
import { randomId } from "../../core/encoding.ts";
import { Refusal } from "../../core/refusal.ts";
import { jsonBody } from "../../core/request.ts";
import { projectNamed } from "../../projects/spaces.ts";
import { artifactUrl } from "../links.ts";
import { checkParent, createPage, resolveFiles, saveVersion } from "../publish.ts";
import { createSet, findSet, joinSet, leaveSet, setPageSources, setPages, touchSet, trashedSetPage } from "../sets.ts";
import {
  type ArtifactRow,
  getArtifact,
  getVersion,
  type NewVersion,
  restoreArtifact,
  setVersionSource,
  versionText,
} from "../store.ts";
import { move } from "../tree.ts";

export const setsApi = new Hono<AppEnv>();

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
setsApi.post("/sets", async (c) => {
  const req = await jsonBody(c, setRequestSchema);
  const db = c.env.DB;
  const adopted = new Map<string, ArtifactRow>();
  for (const [key, id] of Object.entries(req.adopt ?? {})) {
    const page = await getArtifact(db, id);
    if (!page) throw new Refusal(400, "bad_adopt", `adopt: ${key}: no page has the id ${id} (or it is in the trash).`);
    adopted.set(key, page);
  }
  const top = req.parent ? await getArtifact(db, req.parent) : undefined;
  if (req.parent && !top)
    throw new Refusal(400, "bad_parent", "The parent page does not exist (or it is in the trash).");
  // The set's project: as asked; otherwise an adopted page's, or the parent's.
  const project = (await projectNamed(db, req.project)) ?? [...adopted.values()][0]?.project ?? top?.project ?? null;
  const where = (p: string | null) => (p ? `the project ${p}` : "no project");
  if (top && top.project !== project)
    throw new Refusal(
      400,
      "bad_parent",
      `The parent page is in ${where(top.project)}; the set's pages are in ${where(project)}.`,
    );
  for (const [key, page] of adopted) {
    if (page.project !== project)
      throw new Refusal(
        400,
        "bad_adopt",
        `adopt: ${key} is in ${where(page.project)}; the set's pages are in ${where(project)}.`,
      );
  }
  const files = await resolveFiles(c.var.work, req.files);
  let set = await findSet(db, project, req.key);
  for (const [key, page] of adopted) {
    if (page.set_id && (page.set_id !== set?.id || page.set_key !== key)) {
      throw new Refusal(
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
  const shared = Object.entries(files).filter(([path]) => !entries.has(path));
  const allowConnect = [...(req.allow_connect ?? [])].sort();
  const ids = new Map<string, string>();
  const done = new Map<string, SetPageResult>();
  for (const page of parentsFirst(req.pages)) {
    const v: NewVersion = {
      title: page.title,
      description: page.description,
      text: page.text,
      links: page.links,
      labels: page.labels,
      entry: page.entry,
      files,
      allow_connect: allowConnect,
      source: req.source,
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
      if (parent) await checkParent(c.var.work, parent, project);
      await restoreArtifact(db, trashed, parent);
      await audit(c.var.work, "artifact.restore", { type: "artifact", id: trashed }, { metadata: { set: req.key } });
      memberId = trashed;
      restored = true;
    }
    const current = memberId ? await getArtifact(db, memberId) : undefined;
    if (!current) {
      const { id } = await createPage(c.var.work, v, { project, parent }, { notes: { set: req.key } });
      await joinSet(db, id, set.id, page.key);
      ids.set(page.key, id);
      done.set(page.key, { key: page.key, id, url: artifactUrl(c, id), version: 1, status: "created" });
      continue;
    }
    ids.set(page.key, current.id);
    if (current.set_id !== set.id || current.set_key !== page.key) await joinSet(db, current.id, set.id, page.key);
    if (parent && parent !== current.parent) {
      await checkParent(c.var.work, parent, project, current);
      await move(db, current, { project: current.project, parent });
    }
    const now = await getVersion(db, current.id, current.current_version);
    const same =
      !!now &&
      now.entry === page.entry &&
      now.files[page.entry]?.sha256 === files[page.entry]!.sha256 &&
      shared.every(([path, f]) => now.files[path]?.sha256 === f.sha256) &&
      Object.keys(now.files).every((path) => path in files || entries.has(path)) &&
      current.title === page.title &&
      (current.description ?? undefined) === page.description &&
      JSON.stringify([...now.allow_connect].sort()) === JSON.stringify(allowConnect) &&
      (page.text === undefined || (await versionText(db, current.id, current.current_version)) === page.text);
    if (same) {
      // The same files from this build: the version says what this build was made from.
      const source = JSON.stringify(req.source);
      if (source !== undefined && JSON.stringify(now.source) !== source)
        await setVersionSource(db, current.id, current.current_version, source);
      done.set(page.key, {
        key: page.key,
        id: current.id,
        url: artifactUrl(c, current.id),
        version: current.current_version,
        status: restored ? "restored" : "unchanged",
      });
      continue;
    }
    const { version } = await saveVersion(c.var.work, current, v, { notes: { set: req.key } });
    done.set(page.key, {
      key: page.key,
      id: current.id,
      url: artifactUrl(c, current.id),
      version,
      status: restored ? "restored" : "updated",
    });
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
