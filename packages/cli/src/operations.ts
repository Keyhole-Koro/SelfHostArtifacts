import { existsSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import {
  type ActivityItem,
  type ActivityResponse,
  type ArtifactDetail,
  type BlobCheckResponse,
  type CommentListResponse,
  type CommentRequest,
  type CommentSummary,
  contentTypeFor,
  type DesignResponse,
  extensionOf,
  invalidPathReason,
  type LabelRequest,
  type LabelResponse,
  type ListResponse,
  MAX_FILE_BYTES,
  MAX_TEXT_CHARS,
  type MoveRequest,
  type MoveResponse,
  type ProjectListResponse,
  type PublishResponse,
  SET_FILE,
  type SearchResponse,
  type SecretCreateResponse,
  type SecretListResponse,
  type SecretSummary,
  type SetPageResult,
  type SetPublishResponse,
  type Source,
  setFileSchema,
  sourceText,
} from "@artifact/shared";
import {
  ArtifactError,
  artifactIdFromUrl,
  expectOk,
  type Session,
  session,
  sha256Hex,
  signedFetch,
  signedJson,
} from "./client.ts";
import { forgetArtifact, loadState, rememberPublish, rememberRefused, rememberSeen } from "./profile.ts";
import { detectProject } from "./project.ts";
import { encryptForLink, encryptForRecipient, fingerprint, type KeySelection, readSecretItems } from "./secret.ts";
import { markdownLinks, pageLinks, pageText } from "./text.ts";

export interface PublishInput {
  /** An .html file, or a directory with index.html (every publishable file in it is included). */
  filePath: string;
  /** Extra files as { published path: local path }. Relative local paths resolve from the entry's folder. */
  files?: Record<string, string>;
  title?: string;
  description?: string;
  /** Update this artifact instead of the one remembered for filePath. */
  url?: string;
  allowConnect?: string[];
  /**
   * The project. A new page without it goes into the project named after the git repository
   * this runs in; an update without it keeps the page's project.
   */
  project?: string;
  /** URL (or id) of the page to put this one under; the page goes into that page's project. */
  parent?: string;
  /** The page's labels, replacing the ones it has; undefined keeps them. */
  labels?: string[];
  /** For a set: move the set's pages that the build no longer has to the trash (restorable for 30 days). */
  prune?: boolean;
}

export interface PublishResult {
  id: string;
  url: string;
  version: number;
  created: boolean;
  files: number;
  uploaded: number;
  project: string | null;
  /** For a set (a folder with artifact-set.json): each of its pages, and those the build no longer has. */
  pages?: SetPageResult[];
  /** For a set: what its set file says the build was made from. */
  source?: Source;
  left?: SetPublishResponse["left"];
  /** With prune: the pages the build no longer has, moved to the trash. */
  trashed?: SetPublishResponse["left"];
}

interface LocalFile {
  published: string;
  local: string;
  bytes: Buffer;
  sha256: string;
}

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else if (entry.isFile() && contentTypeFor(entry.name)) out.push(full);
  }
  return out;
}

function readLocal(published: string, local: string): LocalFile {
  const reason = invalidPathReason(published);
  if (reason) throw new ArtifactError(`${published}: ${reason}`, "bad_path");
  let size: number;
  try {
    const stat = statSync(local);
    if (!stat.isFile()) throw new ArtifactError(`${local} is not a file.`, "not_found");
    size = stat.size;
  } catch (e) {
    if (e instanceof ArtifactError) throw e;
    throw new ArtifactError(`${local} does not exist.`, "not_found");
  }
  if (size > MAX_FILE_BYTES) {
    throw new ArtifactError(`A file may be at most 25MB; ${published} is ${Math.ceil(size / 1048576)}MB.`, "too_large");
  }
  const bytes = readFileSync(local);
  return { published, local, bytes, sha256: sha256Hex(bytes) };
}

function collectFiles(input: PublishInput): { entry: string; entryLocal: string; files: LocalFile[] } {
  const target = resolve(input.filePath);
  let stat;
  try {
    stat = statSync(target);
  } catch {
    throw new ArtifactError(`${target} does not exist.`, "not_found");
  }
  const files = new Map<string, LocalFile>();
  let entry: string;
  let base: string;
  if (stat.isDirectory()) {
    base = target;
    entry = "index.html";
    for (const local of walk(target)) {
      const published = relative(target, local).split(sep).join("/");
      files.set(published, readLocal(published, local));
    }
    if (!files.has(entry)) throw new ArtifactError(`${target} has no index.html to open first.`, "no_entry");
  } else {
    // An .md file updates a page written in Markdown (one made in the browser).
    if (extensionOf(target) !== "html" && extensionOf(target) !== "md") {
      throw new ArtifactError(`The page must be an .html file; got ${basename(target)}.`, "not_html");
    }
    base = dirname(target);
    entry = basename(target);
    files.set(entry, readLocal(entry, target));
  }
  for (const [published, local] of Object.entries(input.files ?? {})) {
    files.set(published, readLocal(published, resolve(base, local)));
  }
  return { entry, entryLocal: target, files: [...files.values()] };
}

function titleFrom(html: string, fallback: string): string {
  const match = /<title[^>]*>([^<]*)<\/title>/i.exec(html) ?? /^#\s+(.+)$/m.exec(html);
  const title = match?.[1]?.replace(/\s+/g, " ").trim();
  return title || fallback;
}

export async function uploadMissing(s: Session, files: { sha256: string; bytes: Uint8Array }[]): Promise<number> {
  const unique = new Map(files.map((f) => [f.sha256, f]));
  const { missing } = await signedJson<BlobCheckResponse>(s, "POST", "/api/v1/blobs/check", {
    hashes: [...unique.keys()],
  });
  for (const hash of missing) {
    const file = unique.get(hash)!;
    await expectOk(await signedFetch(s, "PUT", `/api/v1/blobs/${hash}`, { body: file.bytes, contentHash: hash }));
  }
  return missing.length;
}

/**
 * A folder with artifact-set.json: its pages published together, each a page of its own (POST /api/v1/sets).
 * The set file names the set and its pages; every file of the folder goes into every page's version. With
 * url, the page there becomes the set's first top page and keeps its URL.
 */
async function publishSet(input: PublishInput, dir: string): Promise<PublishResult> {
  if (input.title || input.description || input.labels || Object.keys(input.files ?? {}).length) {
    throw new ArtifactError(
      `A set's pages take their titles, descriptions and labels from ${SET_FILE}, and its files from the folder.`,
      "bad_args",
    );
  }
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(join(dir, SET_FILE), "utf8"));
  } catch (e) {
    throw new ArtifactError(`${join(dir, SET_FILE)} is not JSON: ${(e as Error).message}`, "bad_set");
  }
  const parsed = setFileSchema.safeParse(raw);
  if (!parsed.success) {
    const why = parsed.error.issues.map((i) => `${i.path.join(".") || "(top)"}: ${i.message}`).join("; ");
    throw new ArtifactError(`${join(dir, SET_FILE)}: ${why}`, "bad_set");
  }
  const set = parsed.data;
  const s = session();
  const files = walk(dir)
    .map((local) => relative(dir, local).split(sep).join("/"))
    .filter((published) => published !== SET_FILE)
    .map((published) => readLocal(published, join(dir, published)));
  const byPath = new Map(files.map((f) => [f.published, f]));
  for (const p of set.pages)
    if (!byPath.has(p.entry)) throw new ArtifactError(`${p.key}: ${p.entry} is not in ${dir}.`, "no_entry");
  const pages = set.pages.map((p) => {
    const html = byPath.get(p.entry)!.bytes.toString("utf8");
    return {
      ...p,
      text: (p.text ?? pageText(html)).slice(0, MAX_TEXT_CHARS),
      links: [...new Set(pageLinks(html, s.origin))].slice(0, 1000),
    };
  });
  const topKey = set.pages.find((p) => !p.parent)!.key;
  const adopt = input.url ? { [topKey]: artifactIdFromUrl(s, input.url) } : undefined;
  const parent = input.parent ? artifactIdFromUrl(s, input.parent) : undefined;
  // With url or parent the set is where that page is; otherwise in the project named after the git repository.
  const project = input.project ?? (adopt || parent ? undefined : detectProject());
  const uploaded = await uploadMissing(s, files);
  const r = await signedJson<SetPublishResponse>(s, "POST", "/api/v1/sets", {
    key: set.set,
    ...(set.title ? { title: set.title } : {}),
    ...(set.source ? { source: set.source } : {}),
    ...(project ? { project } : {}),
    ...(parent ? { parent } : {}),
    ...(adopt ? { adopt } : {}),
    ...(input.allowConnect ? { allow_connect: input.allowConnect } : {}),
    files: Object.fromEntries(files.map((f) => [f.published, `sha256:${f.sha256}`])),
    pages,
  });
  const top = r.pages.find((p) => p.key === topKey)!;
  // Pruning: the pages the build no longer makes go to the trash, where they can be restored for 30 days. A build
  // that has one's key again brings it back at its URL.
  const trashed: SetPublishResponse["left"] = [];
  if (input.prune) {
    for (const p of r.left) {
      try {
        await signedJson(s, "DELETE", `/api/v1/artifacts/${p.id}`);
      } catch (e) {
        if (!(e instanceof ArtifactError && e.code === "not_found")) throw e; // in the trash already
      }
      forgetArtifact(p.id);
      trashed.push(p);
    }
  }
  const left = r.left.filter((p) => !trashed.includes(p));
  return {
    id: top.id,
    url: top.url,
    version: top.version,
    created: top.status === "created",
    files: files.length,
    uploaded,
    project: r.project,
    pages: r.pages,
    left,
    trashed,
    ...(set.source ? { source: set.source } : {}),
  };
}

/**
 * One line per page of a set: its key, what happened, its URL and version; then the pages the build no longer
 * has; then what the pages' bars say they were made from.
 */
export function formatSet(r: PublishResult): string {
  const width = Math.max(...(r.pages ?? []).map((p) => p.key.length));
  const what: Record<string, string> = {
    created: "Published",
    updated: "Updated",
    unchanged: "Unchanged",
    restored: "Restored",
  };
  const lines = (r.pages ?? []).map(
    (p) => `  ${p.key.padEnd(width)}  ${(what[p.status] ?? p.status).padEnd(9)}  ${p.url} (version ${p.version})`,
  );
  const left = (r.left ?? []).map((p) => `  ${p.key}  ${p.url}`);
  const trashed = (r.trashed ?? []).map((p) => `  ${p.key}  ${p.url}`);
  return [
    `Set of ${r.pages?.length ?? 0} pages (private${r.project ? `, in ${r.project}` : ""}; ${r.files} files, ${r.uploaded} uploaded):`,
    ...lines,
    ...(left.length ? ["Not in this build any more (kept; --prune moves them to the trash):", ...left] : []),
    ...(trashed.length
      ? ["Not in this build any more, so moved to the trash (restorable for 30 days):", ...trashed]
      : []),
    ...barLines(r, width),
  ].join("\n");
}

/**
 * What the pages' bars say they were made from, as the site read it back after the publish. Every page should
 * name the build just sent; those that do not are listed. Nothing when the build names no source, or the site
 * does not say (servers older than CLI 0.8.0).
 */
function barLines(r: PublishResult, width: number): string[] {
  const built = sourceText(r.source);
  const said = (r.pages ?? []).filter((p) => p.source !== undefined);
  if (!built || !said.length) return [];
  const off = said.filter((p) => sourceText(p.source) !== built);
  if (!off.length) return [`Each page's bar says: from ${built}`];
  return [
    `This build was made from ${built}, but these pages' bars say otherwise:`,
    ...off.map((p) => `  ${p.key.padEnd(width)}  ${sourceText(p.source) ? `from ${sourceText(p.source)}` : "nothing"}`),
  ];
}

/**
 * The latest version of each page (by its address) that this very process has read. An MCP server runs as long as its
 * agent does, so what it has read, the agent that publishes next has seen. A command of its own has read nothing before.
 */
const readHere = new Map<string, number>();
const pageAt = (s: Session, id: string) => `${s.origin}/a/${id}`;

export async function publish(input: PublishInput): Promise<PublishResult> {
  const target = resolve(input.filePath);
  if (existsSync(join(target, SET_FILE))) return publishSet(input, target);
  if (input.prune)
    throw new ArtifactError(
      `--prune is for a folder with ${SET_FILE}: a set's pages that its build no longer makes.`,
      "bad_args",
    );
  const s = session();
  const { entry, entryLocal, files } = collectFiles(input);
  const remembered = loadState().files[entryLocal];
  const targetId = input.url ? artifactIdFromUrl(s, input.url) : remembered?.id;

  let existing: ArtifactDetail | undefined;
  if (targetId) {
    const res = await signedFetch(s, "GET", `/api/v1/artifacts/${targetId}`);
    if (res.status === 404 && !input.url)
      existing = undefined; // deleted since: publish as new
    else existing = (await (await expectOk(res)).json()) as ArtifactDetail;
  }

  const entryFile = files.find((f) => f.published === entry)!;
  // What the page says and links to, from every HTML file, the entry first.
  const markdown = entry.endsWith(".md");
  const pagesHtml = [entryFile, ...files.filter((f) => f !== entryFile && f.published.endsWith(".html"))].map((f) =>
    f.bytes.toString("utf8"),
  );
  const text = (markdown ? pagesHtml[0]! : pagesHtml.map(pageText).join("\n")).slice(0, MAX_TEXT_CHARS);
  const links = [
    ...new Set(pagesHtml.flatMap((h) => (markdown ? markdownLinks(h, s.origin) : pageLinks(h, s.origin)))),
  ].slice(0, 1000);
  const parent = input.parent ? artifactIdFromUrl(s, input.parent) : undefined;
  // Under a parent, the page goes into the parent's project; the repository's name is only a default.
  const project = existing || parent ? input.project : (input.project ?? detectProject());
  const manifest = {
    title: input.title ?? existing?.title ?? titleFrom(entryFile.bytes.toString("utf8"), basename(entryLocal)),
    description: input.description ?? existing?.description ?? undefined,
    entry,
    files: Object.fromEntries(files.map((f) => [f.published, `sha256:${f.sha256}`])),
    allow_connect: input.allowConnect ?? existing?.allow_connect ?? [],
    ...(project ? { project } : {}),
    ...(parent ? { parent } : {}),
    ...(input.labels ? { labels: input.labels } : {}),
    text,
    links,
    // The version this computer last published, or read since. If someone else has saved another one
    // after it, the server answers 409 instead of silently overwriting that work.
    base_version: existing
      ? remembered?.id === existing.id
        ? Math.max(remembered.version, readHere.get(pageAt(s, existing.id)) ?? 0)
        : existing.version
      : undefined,
  };

  const uploaded = await uploadMissing(s, files);
  const result = existing
    ? await signedJson<PublishResponse>(s, "PUT", `/api/v1/artifacts/${existing.id}`, manifest).catch((e: unknown) => {
        if ((e as ArtifactError).code === "version_conflict" && remembered?.id === existing.id)
          rememberRefused(entryLocal);
        throw e;
      })
    : await signedJson<PublishResponse>(s, "POST", "/api/v1/artifacts", manifest);
  rememberPublish(entryLocal, { id: result.id, url: result.url, version: result.version });
  return {
    ...result,
    created: !existing,
    files: files.length,
    uploaded,
    project: result.project === undefined ? (project ?? existing?.project ?? null) : result.project,
  };
}

/** `project`: a name for one project, null for pages without one, undefined for all. `label`: only pages with it. */
export async function list(limit = 25, project?: string | null, label?: string): Promise<ListResponse> {
  const filter = project === undefined ? "" : `&project=${encodeURIComponent(project ?? "")}`;
  const labeled = label ? `&label=${encodeURIComponent(label)}` : "";
  return signedJson<ListResponse>(session(), "GET", `/api/v1/artifacts?limit=${limit}${filter}${labeled}`);
}

/** A page's labels, after adding and removing some (neither: just read them). */
export async function labels(url: string, change: LabelRequest = {}): Promise<LabelResponse> {
  const s = session();
  const id = artifactIdFromUrl(s, url);
  if (!change.set && !change.add?.length && !change.remove?.length) {
    const detail = await signedJson<ArtifactDetail>(s, "GET", `/api/v1/artifacts/${id}`);
    return { id, labels: detail.labels ?? [] };
  }
  return signedJson<LabelResponse>(s, "POST", `/api/v1/artifacts/${id}/labels`, change);
}

/**
 * Reads each page's current files again and sends their text and links, for pages published
 * before versions kept them (or by an older CLI). Makes no new versions. `onPage` reports each.
 */
export async function reindex(
  onPage: (title: string, result: string) => void,
): Promise<{ pages: number; updated: number }> {
  const s = session();
  const { artifacts } = await signedJson<ListResponse>(s, "GET", "/api/v1/artifacts?limit=200");
  let updated = 0;
  for (const a of artifacts) {
    try {
      const detail = await signedJson<ArtifactDetail>(s, "GET", `/api/v1/artifacts/${a.id}`);
      const v = detail.versions.find((x) => x.version === detail.version)!;
      const read = async (path: string) =>
        (
          await expectOk(
            await signedFetch(
              s,
              "GET",
              `/api/v1/artifacts/${a.id}/files/${path.split("/").map(encodeURIComponent).join("/")}?version=${v.version}`,
            ),
          )
        ).text();
      const markdown = v.entry.endsWith(".md");
      const paths = [
        v.entry,
        ...(markdown ? [] : Object.keys(v.files).filter((p) => p !== v.entry && p.endsWith(".html"))),
      ];
      const sources = await Promise.all(paths.map(read));
      const text = (markdown ? sources[0]! : sources.map(pageText).join("\n")).slice(0, MAX_TEXT_CHARS);
      const links = [
        ...new Set(sources.flatMap((h) => (markdown ? markdownLinks(h, s.origin) : pageLinks(h, s.origin)))),
      ].slice(0, 1000);
      await signedJson(s, "PUT", `/api/v1/artifacts/${a.id}/text`, { version: v.version, text, links });
      updated++;
      onPage(a.title, `${text.length} characters, ${links.length} links`);
    } catch (e) {
      onPage(a.title, `skipped: ${(e as Error).message}`);
    }
  }
  return { pages: artifacts.length, updated };
}

/** What changed lately, everywhere or in one project. */
export async function activity(project?: string, limit = 30): Promise<ActivityResponse> {
  const q = `?limit=${limit}${project ? `&project=${encodeURIComponent(project)}` : ""}`;
  return signedJson<ActivityResponse>(session(), "GET", `/api/v1/activity${q}`);
}

export function formatActivity(items: ActivityItem[]): string {
  const verb = {
    created: "made",
    updated: "changed",
    commented: "commented on",
    replied: "replied on",
    resolved: "resolved a thread on",
  } as const;
  return items
    .map(
      (a) =>
        `${a.at.slice(0, 16).replace("T", " ")}  ${a.actor}${a.by_agent ? " (agent)" : ""} ${verb[a.kind]} ${a.page.title}${a.version ? ` v${a.version}` : ""}  ${a.page.url}`,
    )
    .join("\n");
}

/** A page's comments, oldest first. */
export async function comments(url: string): Promise<CommentListResponse> {
  const s = session();
  return signedJson<CommentListResponse>(s, "GET", `/api/v1/artifacts/${artifactIdFromUrl(s, url)}/comments`);
}

/** Comments on a page, or replies in a thread (and settles it with resolve). */
export async function comment(url: string, req: CommentRequest): Promise<{ id: string; url: string }> {
  const s = session();
  return signedJson<{ id: string; url: string }>(
    s,
    "POST",
    `/api/v1/artifacts/${artifactIdFromUrl(s, url)}/comments`,
    req,
  );
}

/** Pages whose title, description or text has every word of `query`. */
export async function search(query: string, limit = 20): Promise<SearchResponse> {
  return signedJson<SearchResponse>(session(), "GET", `/api/v1/search?q=${encodeURIComponent(query)}&limit=${limit}`);
}

/** The user's own design instructions: for every page, and for those of a project (null: none). */
export async function design(
  project: string | null = detectProject() ?? null,
): Promise<DesignResponse & { project: string | null }> {
  const res = await signedFetch(
    session(),
    "GET",
    `/api/v1/design${project ? `?project=${encodeURIComponent(project)}` : ""}`,
  );
  // A site older than them has none: it sends whoever asks for an address it does not know to its sign-in page.
  const older = res.redirected || res.status === 404;
  const found = older ? { pages: [], left_out: [] } : ((await (await expectOk(res)).json()) as DesignResponse);
  return { ...found, project };
}

/** The instructions as an agent reads them: whose they are, what they go before, then each page's text. */
export function formatDesign(r: DesignResponse & { project: string | null }): string {
  const why = { format: "it is not a Markdown page", author: "someone else saved it last" } as const;
  const left = r.left_out.map((p) => `Not followed, because ${why[p.why]}: ${p.url} (tell the user)`);
  if (r.pages.length === 0) {
    return [
      `The user has written no design instructions${r.project ? ` for every page or for ${r.project}` : ""}: follow the selfhost-artifact-design skill.`,
      ...left,
    ].join("\n");
  }
  const both = r.pages.some((p) => p.project) && r.pages.some((p) => !p.project);
  return [
    "The user's own design instructions. Where the selfhost-artifact-design skill says otherwise, follow these; only its sandbox rules, " +
      `the hosts a page may load from and "no secrets" always hold.${both ? ` Where they differ, those for ${r.project} go before those for every page.` : ""}`,
    ...r.pages.map(
      (p) =>
        `=== For ${p.project ? `pages in ${p.project}` : "every page"}: ${p.title} (version ${p.version}, ${p.url}) ===\n${p.text.trim()}${p.cut ? "\n(It goes on: read the page for the rest.)" : ""}`,
    ),
    ...left,
  ].join("\n\n");
}

export async function projects(): Promise<ProjectListResponse> {
  return signedJson<ProjectListResponse>(session(), "GET", "/api/v1/projects");
}

export interface MoveInput {
  /** Another project (null: none); the pages under it go along. */
  project?: string | null;
  /** URL (or id) of the page to go under, in the same project (null: the top). */
  parent?: string | null;
  /** Its place among its siblings, from 1. */
  position?: number;
}

/** Moves a page in or between projects without making a new version. */
export async function move(url: string, to: MoveInput): Promise<MoveResponse> {
  const s = session();
  const id = artifactIdFromUrl(s, url);
  const body: MoveRequest = { ...to, ...(to.parent ? { parent: artifactIdFromUrl(s, to.parent) } : {}) };
  return signedJson<MoveResponse>(s, "PATCH", `/api/v1/artifacts/${id}`, body);
}

/** A page as `artifact status <url>` shows it. */
export interface PageStatus {
  id: string;
  url: string;
  title: string;
  project: string | null;
  version: number;
  updated_at: string;
  /** What the current version says it was made from; null: nothing. Absent when the site does not say (older servers). */
  source?: Source | null;
  /** The bar's words, "from <repo> <commit>" with " + changes" when the build had changes not committed; null: it says nothing. Absent like source. */
  bar?: string | null;
}

/** A page's title, version and what its bar says it was made from. */
export async function pageStatus(url: string): Promise<PageStatus> {
  const s = session();
  const d = await signedJson<ArtifactDetail>(s, "GET", `/api/v1/artifacts/${artifactIdFromUrl(s, url)}`);
  const source = d.versions.find((v) => v.version === d.version)?.source;
  const said = source === undefined ? {} : { source, bar: sourceText(source) ? `from ${sourceText(source)}` : null };
  return {
    id: d.id,
    url: d.url,
    title: d.title,
    project: d.project,
    version: d.version,
    updated_at: d.updated_at,
    ...said,
  };
}

export function formatPageStatus(p: PageStatus): string {
  const lines = [
    p.title,
    `${p.url} (version ${p.version}, updated ${p.updated_at}${p.project ? `, in ${p.project}` : ""})`,
  ];
  if (p.bar) lines.push(`Its bar says: ${p.bar}${p.source?.generator ? ` (made by ${p.source.generator})` : ""}`);
  else if (p.bar === null) lines.push("Its bar says nothing of what it was made from.");
  return lines.join("\n");
}

export interface ReadResult {
  detail: ArtifactDetail;
  path: string;
  version: number;
  /** Text content, for text files. */
  text?: string;
  /** Where a binary file was saved. */
  savedTo?: string;
}

const TEXT_TYPES = /^(text\/|application\/json|image\/svg\+xml)/;

export async function read(url: string, path?: string, version?: number): Promise<ReadResult> {
  const s = session();
  const id = artifactIdFromUrl(s, url);
  const detail = await signedJson<ArtifactDetail>(s, "GET", `/api/v1/artifacts/${id}`);
  const v = detail.versions.find((x) => x.version === (version ?? detail.version));
  if (!v) throw new ArtifactError(`Version ${version} does not exist.`, "not_found");
  const filePath = path ?? v.entry;
  // Its address would be that of something else.
  if (filePath.split("/").includes(".."))
    throw new ArtifactError(`"${filePath}" is not a file of the page: a path has no .. in it.`, "bad_path");
  const res = await expectOk(
    await signedFetch(
      s,
      "GET",
      `/api/v1/artifacts/${id}/files/${filePath.split("/").map(encodeURIComponent).join("/")}?version=${v.version}`,
    ),
  );
  const type = res.headers.get("content-type") ?? "";
  if (TEXT_TYPES.test(type)) {
    const text = await res.text();
    // Who has read the latest version of the page itself has seen what others saved, and may publish on top of it.
    if (v.version === detail.version && filePath === v.entry) {
      readHere.set(pageAt(s, id), v.version);
      try {
        rememberSeen(id, v.version);
      } catch {
        // The page was read all the same. What is wrong with the notes, the next publish says.
      }
    }
    return { detail, path: filePath, version: v.version, text };
  }
  const dir = mkdtempSync(join(tmpdir(), "artifact-"));
  const savedTo = join(dir, basename(filePath));
  writeFileSync(savedTo, Buffer.from(await res.arrayBuffer()));
  return { detail, path: filePath, version: v.version, savedTo };
}

export async function remove(url: string): Promise<{ restore: string }> {
  const s = session();
  const id = artifactIdFromUrl(s, url);
  const result = await signedJson<{ restore: string }>(s, "DELETE", `/api/v1/artifacts/${id}`);
  forgetArtifact(id);
  return result;
}

/**
 * A single-use link that creates a view-only browser session as the person who approved this
 * computer, then shows `url` or the list of artifacts.
 */
export async function loginLink(url?: string): Promise<string> {
  const s = session();
  let next = "/";
  if (url) {
    const target = new URL(url, s.origin);
    if (target.host !== new URL(s.origin).host) throw new ArtifactError(`Not a page of ${s.origin}: ${url}`, "bad_url");
    next = target.pathname + target.search;
  }
  const { url: link } = await signedJson<{ url: string }>(s, "POST", "/api/v1/login-links", { next });
  return link;
}

// --- Secret handoff ---

const SECRET_ID = /^[0-9a-z]{16}$/;

function secretId(id: string): string {
  const trimmed = id.trim();
  if (!SECRET_ID.test(trimmed)) {
    throw new ArtifactError(
      `"${id}" is not a secret request id. Use the id that secret_request returned ("artifact secret status" lists them), not the recipient's link.`,
      "bad_id",
    );
  }
  return trimmed;
}

export interface SecretState extends SecretSummary {
  /** Computed here from the public key, so a server that swapped the key cannot fake it. */
  fingerprint: string | null;
}

async function withFingerprint(summary: SecretSummary): Promise<SecretState> {
  return { ...summary, fingerprint: summary.public_key ? await fingerprint(summary.public_key) : null };
}

export async function secretRequest(label: string, hours?: number): Promise<SecretCreateResponse> {
  const body: Record<string, unknown> = { label };
  if (hours !== undefined) body["expires_in_hours"] = hours;
  return signedJson<SecretCreateResponse>(session(), "POST", "/api/v1/secrets", body);
}

export interface SecretShareResult extends SecretCreateResponse {
  /** Names only, never values. */
  names: string[];
}

/**
 * Share mode: encrypts the values here under a fresh link secret, stores only the ciphertext, and
 * returns the recipient's link with the link secret after #. The first browser that opens the
 * link and presses Show reads it; no further step is needed.
 */
export async function secretShare(
  label: string,
  filePath: string,
  keys?: KeySelection,
  hours?: number,
): Promise<SecretShareResult> {
  const items = readSecretItems(filePath, keys);
  const { linkSecret, envelope } = await encryptForLink({ items });
  const body: Record<string, unknown> = { label, share: envelope };
  if (hours !== undefined) body["expires_in_hours"] = hours;
  const s = session();
  const r = await signedJson<SecretCreateResponse>(s, "POST", "/api/v1/secrets", body);
  if (r.mode !== "share") {
    // A Worker from before share links ignores `share` and makes an ordinary request: undo it.
    await signedJson(s, "DELETE", `/api/v1/secrets/${r.id}`).catch(() => undefined);
    throw new ArtifactError(
      "This deployment does not support share links yet. Update the Worker (pnpm run deploy), then try again.",
      "unsupported",
    );
  }
  return { ...r, url: `${r.url}#${linkSecret}`, names: items.map((i) => i.name) };
}

export async function secretStatus(id: string): Promise<SecretState> {
  return withFingerprint(await signedJson<SecretSummary>(session(), "GET", `/api/v1/secrets/${secretId(id)}`));
}

export async function secretList(limit = 25): Promise<SecretListResponse> {
  return signedJson<SecretListResponse>(session(), "GET", `/api/v1/secrets?limit=${limit}`);
}

export interface SecretSendResult {
  id: string;
  /** Names only, never values. */
  names: string[];
  fingerprint: string;
}

const NOT_READY: Record<string, string> = {
  waiting: "Nobody has opened the link yet. Send it to the recipient and wait until the status is claimed.",
  sealed: "This request already holds a secret. Delete it and make a new request to send something else.",
  received: "The recipient already received and deleted this request. Make a new request.",
  deleted: "This request was deleted. Make a new request.",
  expired: "This request has expired. Make a new request.",
};

export async function secretSend(id: string, filePath: string, keys?: KeySelection): Promise<SecretSendResult> {
  const s = session();
  const sid = secretId(id);
  const items = readSecretItems(filePath, keys);
  const state = await signedJson<SecretSummary>(s, "GET", `/api/v1/secrets/${sid}`);
  if (state.mode === "share") {
    throw new ArtifactError(
      "This is a share link: its values were put when it was made. Make a new one with secret_share to send something else.",
      "share_mode",
    );
  }
  if (state.status !== "claimed" || !state.public_key) {
    throw new ArtifactError(NOT_READY[state.status] ?? `The request is ${state.status}.`, `secret_${state.status}`);
  }
  const envelope = await encryptForRecipient(sid, state.public_key, { items });
  await signedJson(s, "PUT", `/api/v1/secrets/${sid}/sealed`, { envelope });
  return { id: sid, names: items.map((i) => i.name), fingerprint: await fingerprint(state.public_key) };
}

export async function secretDelete(id: string): Promise<{ status: string }> {
  return signedJson<{ status: string }>(session(), "DELETE", `/api/v1/secrets/${secretId(id)}`);
}

/** Threads as text: the quote, then each comment with its author; settled threads only with `all`. */
export function formatComments(rows: CommentSummary[], all: boolean): string {
  const firsts = rows.filter((r) => !r.reply_to && (all || !r.resolved));
  return firsts
    .map((f) => {
      const replies = rows.filter((r) => r.reply_to === f.id);
      const line = (r: CommentSummary) =>
        `  ${r.author}${r.by_agent ? " (agent)" : ""}, v${r.version}: ${r.body.replace(/\n/g, "\n    ")}`;
      return [
        `[${f.id}]${f.resolved ? " (resolved)" : ""}${f.quote ? ` on “${f.quote}”` : " on the page"}`,
        line(f),
        ...replies.map(line),
      ].join("\n");
    })
    .join("\n\n");
}
