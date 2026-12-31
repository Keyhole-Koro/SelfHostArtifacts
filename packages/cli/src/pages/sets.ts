import { join, resolve } from "node:path";
import {
  OLD_SET_FILE,
  SET_FILE,
  type SetPageResult,
  type SetPublishResponse,
  type SetRequest,
  type Source,
  sourceText,
} from "@codesk/shared";
import { pageIdFrom, type Session, session, signedJson, uploadMissing } from "../client.ts";
import { badArgs, CommandError } from "../error.ts";
import { forgetPage } from "../profile.ts";
import { detectProject } from "../project.ts";
import { contentsOf } from "./contents.ts";
import { byHash, filesIn, leftOutLine, readLocal } from "./files.ts";
import type { Published, PublishInput } from "./publish.ts";

/** What came of publishing a set; what is said of a single page is that of its first top page. */
export interface PublishedSet extends Published {
  pages: SetPageResult[];
  /** The pages that the build no longer has. */
  left: SetPublishResponse["left"];
  /** With prune: those of them that were moved to the trash. */
  trashed: SetPublishResponse["left"];
  /** What the set file says the build was made from. */
  source?: Source;
}

/**
 * A folder with codesk-set.json: its pages published together, each a page of its own (POST /api/v1/sets).
 * The set file names the set and its pages; every file of the folder goes into every page's version. With
 * url, the page there becomes the set's first top page and keeps its URL.
 */
export async function publishSet(input: PublishInput): Promise<PublishedSet> {
  if (input.title || input.description || input.labels || Object.keys(input.files ?? {}).length)
    throw badArgs(
      `A set's pages take their titles, descriptions and labels from ${SET_FILE}, and its files from the folder.`,
    );
  if (input.only_me) throw badArgs("--only-me is for a single page. Close a set's top page in the browser instead.");
  const dir = resolve(input.file_path);
  // Loaded only now: it brings zod along, which nobody else needs but the MCP server.
  const { readSetFile } = await import("./set-file.ts");
  const set = readSetFile(dir);
  const s = session();
  const { files: paths, left_out } = filesIn(dir);
  const files = paths
    .filter((path) => path !== SET_FILE && path !== OLD_SET_FILE)
    .map((path) => readLocal(path, join(dir, path)));
  const entries = set.pages.map((p) => {
    const entry = files.find((f) => f.published === p.entry);
    if (!entry) throw new CommandError(`${p.key}: ${p.entry} is not in ${dir}.`, "no_entry");
    return { ...p, source: entry.bytes.toString("utf8") };
  });
  const topKey = set.pages.find((p) => !p.parent)!.key;
  const adopt = input.url ? { [topKey]: await pageIdFrom(s, input.url) } : undefined;
  const parent = input.parent ? await pageIdFrom(s, input.parent) : undefined;
  // With url or parent the set is where that page is; otherwise in the project named after the git repository.
  const project = input.project ?? (adopt || parent ? undefined : detectProject());
  const uploaded = await uploadMissing(s, files);
  // Only now: its answer may name another host of the site, to which a link leads.
  const pages = entries.map(({ source, ...p }) => {
    const { text, links } = contentsOf([source], false, s.origins);
    return { ...p, text: p.text ?? text, links };
  });
  const r = await signedJson<SetPublishResponse>(s, "POST", "/api/v1/sets", {
    key: set.set,
    title: set.title,
    source: set.source,
    project: project || undefined,
    parent,
    adopt,
    allow_connect: input.allow_connect,
    files: byHash(files),
    pages,
  } satisfies SetRequest);
  if (input.prune) await moveToTrash(s, r.left);
  const top = r.pages.find((p) => p.key === topKey)!;
  return {
    id: top.id,
    url: top.url,
    version: top.version,
    created: top.status === "created",
    files: files.length,
    uploaded,
    project: r.project,
    pages: r.pages,
    left: input.prune ? [] : r.left,
    trashed: input.prune ? r.left : [],
    source: set.source,
    note: r.note,
    ...(left_out && { left_out }),
  };
}

/** They can be restored for 30 days, and a build that has one's key again brings it back at its URL. */
async function moveToTrash(s: Session, pages: SetPublishResponse["left"]): Promise<void> {
  for (const { id } of pages) {
    try {
      await signedJson(s, "DELETE", `/api/v1/artifacts/${id}`);
    } catch (e) {
      if (!(e instanceof CommandError && e.code === "not_found")) throw e; // in the trash already
    }
    await forgetPage(id);
  }
}

const WHAT = { created: "Published", updated: "Updated", unchanged: "Unchanged", restored: "Restored" };

/**
 * One line per page of a set: its key, what happened, its URL and version; then the pages the build no longer
 * has; then what the pages' bars say they were made from.
 */
export function formatSet(r: PublishedSet): string {
  const width = Math.max(...r.pages.map((p) => p.key.length));
  const listed = (pages: PublishedSet["left"]) => pages.map((p) => `  ${p.key}  ${p.url}`);
  return [
    `Set of ${r.pages.length} pages (private${r.project ? `, in ${r.project}` : ""}; ${r.files} files, ${r.uploaded} uploaded):`,
    ...r.pages.map(
      (p) => `  ${p.key.padEnd(width)}  ${(WHAT[p.status] ?? p.status).padEnd(9)}  ${p.url} (version ${p.version})`,
    ),
    ...(r.left.length
      ? ["Not in this build any more (kept; --prune moves them to the trash):", ...listed(r.left)]
      : []),
    ...(r.trashed.length
      ? ["Not in this build any more, so moved to the trash (restorable for 30 days):", ...listed(r.trashed)]
      : []),
    ...leftOutLine(r),
    ...barLines(r, width),
  ].join("\n");
}

/**
 * What the pages' bars say they were made from, as the site read it back after the publish. Every page should
 * name the build just sent; those that do not are listed. Nothing when the build names no source, or the site
 * does not say (one before 0.8.0).
 */
function barLines(r: PublishedSet, width: number): string[] {
  const built = sourceText(r.source);
  const said = r.pages.filter((p) => p.source !== undefined);
  if (!built || !said.length) return [];
  const off = said.filter((p) => sourceText(p.source) !== built);
  if (!off.length) return [`Each page's bar says: from ${built}`];
  return [
    `This build was made from ${built}, but these pages' bars say otherwise:`,
    ...off.map((p) => `  ${p.key.padEnd(width)}  ${sourceText(p.source) ? `from ${sourceText(p.source)}` : "nothing"}`),
  ];
}
