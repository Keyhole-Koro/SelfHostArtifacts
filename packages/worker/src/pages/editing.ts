import {
  MAX_TEXT_CHARS,
  markdownLinks,
  pageLinks,
  pageText,
  projectSchema,
  SHA256_HEX,
  titleSchema,
} from "@codesk/shared";
import { z } from "zod";
import { utf8 } from "../core/encoding.ts";
import { Refusal } from "../core/refusal.ts";
import { checked } from "../core/request.ts";
import type { Reader, Work } from "../core/work.ts";
import { mayChangeProject, projectNamed } from "../projects/projects.ts";
import { folderOf } from "../render/links.ts";
import type { Clock } from "../ui/when.ts";
import { readText, storeText } from "./blobs.ts";
import { isPutIn } from "./editor/text/picture-paths.ts";
import { homeOf } from "./lists.ts";
import { mergeFiles, mergeFilled, mergeMarkdown, refuseMarks } from "./merging.ts";
import { ownersAlone } from "./owners.ts";
import { mayChange, noSuchVersion, pageToChange } from "./pages.ts";
import { conflict, createPage, type How, type Made, resolveFiles, saveVersion } from "./publish.ts";
import { entriesOfOthers } from "./sets.ts";
import { getPage, getVersion, type NewVersion, type PageRecord, savedByWhom, type VersionRow } from "./store.ts";
import { startingFrom } from "./templates.ts";

/**
 * What people write in the browser: a new page in Markdown, and the saves of the two editors, that of a Markdown page's
 * text and that of an HTML page's files. What somebody else saved meanwhile is merged in, when the editor asks for that.
 */

export const MARKDOWN = "text/markdown; charset=utf-8";

/** What the search finds of a page, and the pages that it links to. */
type Said = Pick<NewVersion, "text" | "links">;

export const saidInMarkdown = ({ config }: Work, markdown: string): Said => ({
  text: markdown.slice(0, MAX_TEXT_CHARS),
  links: markdownLinks(markdown, config.origins),
});

/**
 * The same of a page's HTML files, its entry first. `texts` has those that were written just now. A page of a set has the
 * files of all the others too, which may be closed to its readers, so it says only what its entry does, as when it was
 * published.
 */
async function saidInHtml(
  { blobs, config }: Work,
  { set_id }: Pick<PageRecord, "set_id">,
  entry: string,
  files: NewVersion["files"],
  texts: Record<string, string>,
): Promise<Said> {
  const others = set_id ? [] : Object.keys(files).filter((path) => path !== entry && /\.html?$/i.test(path));
  const htmls = await Promise.all(
    [entry, ...others].map(async (path) => texts[path] ?? (await readText(blobs, files[path]!)) ?? ""),
  );
  return {
    text: htmls.map(pageText).join("\n").slice(0, MAX_TEXT_CHARS),
    links: [...new Set(htmls.flatMap((html) => pageLinks(html, config.origins)))].slice(0, 1000),
  };
}

/** The same of a version as it is kept. */
const saidIn = async (work: Work, page: PageRecord, { entry, files }: VersionRow): Promise<Said> =>
  entry.endsWith(".md")
    ? saidInMarkdown(work, (await readText(work.blobs, files[entry]!)) ?? "")
    : saidInHtml(work, page, entry, files, {});

/**
 * Makes an older version the latest again, as a version of its own, so that those after it stay to go back to. The page
 * keeps its title, its labels and its place, which no version has.
 */
export async function bringBack(work: Work, page: PageRecord, number: number): Promise<Made> {
  const old = await getVersion(work.db, page.id, number);
  if (!old) throw noSuchVersion(number);
  if (number === page.current_version) return { id: page.id, version: number, project: page.project };
  const { entry, files, allow_connect, source } = old;
  const { title, description } = page;
  const version = {
    title,
    ...(description && { description }),
    entry,
    files,
    allow_connect,
    ...(await saidIn(work, page, old)),
    ...(source && { source }),
  };
  return saveVersion(work, page, version, { notes: { from: number } });
}

// --- A new page ---

interface NewPage {
  title: string;
  project?: string;
  /** The page to put it under. "-" asks for the top of the project, and nothing for the project's front page. */
  parent?: string;
  template?: string;
}

export const notTheirs = () =>
  new Refusal(403, "read_only", "Only the owner and this project's editors can add pages to it.");

/** Starts a page from a template, in a project where the writer may add some. `clock`: theirs. */
export async function startPage(work: Work, asked: NewPage, clock: Clock): Promise<Made> {
  const title = checked(titleSchema, asked.title);
  if (asked.project && !projectSchema.safeParse(asked.project).success)
    throw new Refusal(400, "bad_project", "That is not a project name.");
  const named = await projectNamed(work.db, asked.project || null);
  const parent = await parentFor(work, asked.parent, named);
  const project = parent ? parent.project : named;
  if (!(await mayChangeProject(work, project))) throw notTheirs();
  // A page under another one takes on its restrictions, so it needs a parent its writer may change.
  if (parent && !(await mayChange(work, parent.id)))
    throw new Refusal(403, "read_only", "Only the people who may change that page can add pages under it.");
  const { markdown, labels } = await startingFrom(work, asked.template ?? "blank", { title, project, clock });
  const files = { "index.md": await storeText(work, markdown, MARKDOWN) };
  const version = { title, entry: "index.md", files, labels, ...saidInMarkdown(work, markdown) };
  return createPage(work, version, { project, parent: parent?.id ?? null });
}

async function parentFor(work: Work, asked: string | undefined, project: string | null) {
  if (asked === "-") return undefined;
  if (asked) {
    const parent = await getPage(work.db, asked);
    if (!parent) throw new Refusal(400, "bad_parent", "The page to put it under no longer exists.");
    return parent;
  }
  // The front page may be closed to this writer; then the page starts at the top instead.
  const home = await homeOf(work.db, project);
  return home && (await mayChange(work, home.id)) ? home : undefined;
}

// --- The editors ---

interface Edited {
  page: PageRecord;
  version: VersionRow;
}

/** The page with its current version, if whoever asks may change it, and an editor can. */
export async function pageToEdit(reader: Reader, id: string): Promise<Edited> {
  const page = await pageToChange(reader, id);
  const version = await getVersion(reader.db, id, page.current_version);
  if (!version) throw noSuchVersion(page.current_version);
  if (!canBeEdited(version)) throw notEditable();
  return { page, version };
}
export const canBeEdited = ({ entry }: Pick<VersionRow, "entry">): boolean => /\.(md|html?)$/i.test(entry);
export const notEditable = () => new Refusal(400, "not_editable", "This page cannot be changed in the browser.");

const order = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const MAX_SOURCE_BYTES = 1_000_000;
const TEXTS = /\.(html?|css|m?js|json|svg|txt|md|csv|xml|ya?ml)$/i;

/**
 * The files of a version that can be changed as text: the one that the page begins with first, then folder by folder. Pages
 * that were published together have all files in common. What another one of them begins with is changed there, and may be
 * closed to whoever changes this one.
 */
export async function filesToEdit(db: D1Database, { page, version }: Edited): Promise<string[]> {
  const { entry, files } = version;
  const theirs = new Set(await entriesOfOthers(db, page));
  const all = Object.entries(files)
    .filter(([path, { size }]) => TEXTS.test(path) && size <= MAX_SOURCE_BYTES && (path === entry || !theirs.has(path)))
    .map(([path]) => path)
    .sort((a, b) => order(folderOf(a), folderOf(b)) || order(a, b));
  return all.includes(entry) ? [entry, ...all.filter((path) => path !== entry)] : all;
}

export const saveSchema = z.object({
  base_version: z.number().int().positive(),
  /** Only when the person changed it: whatever the page is called by now stays otherwise. */
  title: titleSchema.optional(),
  /** A Markdown page's text. */
  markdown: z.string().optional(),
  /** The pictures that were put into it, by the paths that it has for them, each with the hash under which it is kept. */
  added: z.record(z.string(), z.string().regex(SHA256_HEX)).optional(),
  /** An HTML page's changed files, by path. */
  files: z.record(z.string(), z.string()).optional(),
  /** The version a file's text is from, where that is not base_version: one merged after a conflict. */
  file_bases: z.record(z.string(), z.number().int().positive()).optional(),
  merge: z.boolean().optional(),
  /** Saved by itself, as someone fills in the page's fields: the feed tells it once, not at each save. */
  autosave: z.boolean().optional(),
});

export type Save = z.infer<typeof saveSchema>;

export interface Saved {
  /** The version that has what was written, which is the current one when nothing in it was new. */
  version: number;
  /** Whether that has changes that somebody else saved meanwhile. */
  merged: boolean;
  /** After such a merge: the text of a page in Markdown, or the files that were sent, for whoever goes on from there. */
  markdown?: string;
  files?: Record<string, string>;
}

/** Makes the next version of a page from what somebody wrote in its editor. */
export async function saveEdit(work: Work, edited: Edited, save: Save): Promise<Saved> {
  const { page, version } = edited;
  const isMarkdown = version.entry.endsWith(".md");
  if (isMarkdown && save.markdown !== undefined) return saveMarkdown(work, edited, save, save.markdown);
  if (!isMarkdown && save.files) return saveFiles(work, edited, save, save.files);
  if (save.markdown === undefined && !save.files) return saveTitle(work, edited, save);
  // The page became HTML after it was opened, or Markdown: it has no place for what was written.
  throw conflict(work, page.current_version, await savedByWhom(work, version));
}

/** Nothing but the title was written, so the page keeps what is in it by now, whoever that is from. */
async function saveTitle(work: Work, edited: Edited, save: Save): Promise<Saved> {
  const { page, version } = edited;
  const merged = save.base_version !== version.version;
  const said = () => saidIn(work, page, version);
  const number = await saveIfNew(work, edited, save, version.files, said, { notes: { merged } });
  return { version: number, merged };
}

async function saveMarkdown(work: Work, edited: Edited, save: Save, written: string): Promise<Saved> {
  if (utf8(written).length > MAX_SOURCE_BYTES) throw new Refusal(413, "too_large", "A page is at most 1 MB of text.");
  const { version } = edited;
  const merged = save.base_version !== version.version;
  const merge = save.autosave ? mergeFilled : mergeMarkdown;
  const markdown = merged ? await merge(work, version, save, written) : written;
  if (save.merge) await refuseMarks(work, "text", markdown, version.files[version.entry]!);
  const files = await withPictures(work, version, markdown, save.added);
  files[version.entry] = await storeText(work, markdown, MARKDOWN);
  const how = { notes: { merged }, autosave: save.autosave };
  const number = await saveIfNew(work, edited, save, files, async () => saidInMarkdown(work, markdown), how);
  return { version: number, merged, ...(merged ? { markdown } : {}) };
}

/** The files beside a text, with the pictures that were put into it, and without those that it shows no more. */
async function withPictures(
  work: Work,
  { entry, files }: VersionRow,
  markdown: string,
  added: Save["added"],
): Promise<NewVersion["files"]> {
  const folder = folderOf(entry);
  const stay = Object.entries(files).filter(([path]) => {
    const inText = path.startsWith(folder) ? path.slice(folder.length) : "";
    return !isPutIn(inText) || markdown.includes(inText);
  });
  const others = Object.fromEntries(stay);
  if (!added) return others;
  const strange = Object.keys(added).find((path) => !isPutIn(path));
  if (strange) throw new Refusal(400, "bad_path", `${strange} is no path for a picture.`);
  const shown = Object.entries(added).filter(([path]) => markdown.includes(path));
  const pictures = Object.fromEntries(shown.map(([path, sha256]) => [folder + path, `sha256:${sha256}`]));
  return { ...others, ...(await resolveFiles(work, pictures, others)) };
}

async function saveFiles(work: Work, edited: Edited, save: Save, written: Record<string, string>): Promise<Saved> {
  const { page, version } = edited;
  const editable = new Set(await filesToEdit(work.db, edited));
  for (const [path, text] of Object.entries(written)) {
    if (!editable.has(path)) throw new Refusal(400, "bad_path", `${path} cannot be changed here.`);
    if (utf8(text).length > MAX_SOURCE_BYTES) throw new Refusal(413, "too_large", `${path} is over 1 MB.`);
  }
  const merged = save.base_version !== version.version;
  const texts = merged ? await mergeFiles(work, version, save, written) : written;
  const files = { ...version.files };
  for (const [path, text] of Object.entries(texts)) {
    const now = version.files[path]!;
    if (save.merge) await refuseMarks(work, "source", text, now);
    files[path] = await storeText(work, text, now.type);
  }
  const said = () => saidInHtml(work, page, version.entry, files, texts);
  const notes = { merged, files: Object.keys(texts).length };
  const number = await saveIfNew(work, edited, save, files, said, { notes });
  return { version: number, merged, ...(merged ? { files: texts } : {}) };
}

/** Makes the next version with these files, and says which one it is, or the current one when nothing is new. */
async function saveIfNew(
  work: Work,
  { page, version }: Edited,
  save: Save,
  files: NewVersion["files"],
  said: () => Promise<Said>,
  how: How,
): Promise<number> {
  // Filling in a page never changes its title.
  const title = (!save.autosave && save.title) || page.title;
  const same =
    Object.keys(files).length === Object.keys(version.files).length &&
    Object.entries(files).every(([path, { sha256 }]) => version.files[path]?.sha256 === sha256);
  // What is the owner's alone gets its version even so: what someone else wrote there counts once the owner has saved it
  // (owners.ts).
  if (same && title === page.title && !(await ownersAlone(work.db, page.id))) return version.version;
  const { entry, allow_connect } = version;
  const description = page.description ?? undefined;
  const made = await saveVersion(
    work,
    page,
    { title, description, entry, files, allow_connect, ...(await said()) },
    how,
  );
  return made.version;
}
