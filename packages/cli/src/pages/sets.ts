import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  SET_FILE,
  type SetPageResult,
  type SetPublishResponse,
  type Source,
  setFileSchema,
  sourceText,
} from "@artifact/shared";
import { artifactIdFromUrl, type Session, session, signedJson, uploadMissing } from "../client.ts";
import { ArtifactError } from "../error.ts";
import { forgetArtifact } from "../profile.ts";
import { detectProject } from "../project.ts";
import { contentsOf } from "./contents.ts";
import { byHash, filesIn, readLocal } from "./files.ts";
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

function readSetFile(dir: string) {
  const path = join(dir, SET_FILE);
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, "utf8"));
  } catch (e) {
    throw new ArtifactError(`${path} is not JSON: ${(e as Error).message}`, "bad_set");
  }
  const { data, error } = setFileSchema.safeParse(raw);
  if (error) {
    const why = error.issues.map((i) => `${i.path.join(".") || "(top)"}: ${i.message}`).join("; ");
    throw new ArtifactError(`${path}: ${why}`, "bad_set");
  }
  return data;
}

/**
 * A folder with artifact-set.json: its pages published together, each a page of its own (POST /api/v1/sets).
 * The set file names the set and its pages; every file of the folder goes into every page's version. With
 * url, the page there becomes the set's first top page and keeps its URL.
 */
export async function publishSet(input: PublishInput): Promise<PublishedSet> {
  if (input.title || input.description || input.labels || Object.keys(input.files ?? {}).length)
    throw new ArtifactError(
      `A set's pages take their titles, descriptions and labels from ${SET_FILE}, and its files from the folder.`,
      "bad_args",
    );
  const dir = resolve(input.file_path);
  const set = readSetFile(dir);
  const s = session();
  const files = filesIn(dir)
    .filter((path) => path !== SET_FILE)
    .map((path) => readLocal(path, join(dir, path)));
  const pages = set.pages.map((p) => {
    const entry = files.find((f) => f.published === p.entry);
    if (!entry) throw new ArtifactError(`${p.key}: ${p.entry} is not in ${dir}.`, "no_entry");
    const { text, links } = contentsOf([entry.bytes.toString("utf8")], false, s.origin);
    return { ...p, text: p.text ?? text, links };
  });
  const topKey = set.pages.find((p) => !p.parent)!.key;
  const adopt = input.url ? { [topKey]: artifactIdFromUrl(s, input.url) } : undefined;
  const parent = input.parent ? artifactIdFromUrl(s, input.parent) : undefined;
  // With url or parent the set is where that page is; otherwise in the project named after the git repository.
  const project = input.project ?? (adopt || parent ? undefined : detectProject());
  const uploaded = await uploadMissing(s, files);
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
  });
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
  };
}

/** They can be restored for 30 days, and a build that has one's key again brings it back at its URL. */
async function moveToTrash(s: Session, pages: SetPublishResponse["left"]): Promise<void> {
  for (const { id } of pages) {
    try {
      await signedJson(s, "DELETE", `/api/v1/artifacts/${id}`);
    } catch (e) {
      if (!(e instanceof ArtifactError && e.code === "not_found")) throw e; // in the trash already
    }
    forgetArtifact(id);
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
    ...barLines(r, width),
  ].join("\n");
}

/**
 * What the pages' bars say they were made from, as the site read it back after the publish. Every page should
 * name the build just sent; those that do not are listed. Nothing when the build names no source, or the site
 * does not say (servers older than CLI 0.8.0).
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
