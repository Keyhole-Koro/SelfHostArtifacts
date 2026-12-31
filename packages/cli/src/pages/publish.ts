import { existsSync, statSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import {
  extensionOf,
  type Manifest,
  type Noted,
  OLD_SET_FILE,
  type PageDetail,
  type PublishResponse,
  SET_FILE,
} from "@codesk/shared";
import { expectOk, pageIdFrom, type Session, session, signedFetch, signedJson, uploadMissing } from "../client.ts";
import { badArgs, CommandError } from "../error.ts";
import { withNote } from "../format.ts";
import { command, tool } from "../operation.ts";
import { flag, orEmpty, value, values } from "../options.ts";
import { loadState, type PublishedFile, rememberPublish, rememberRefused } from "../profile.ts";
import { detectProject } from "../project.ts";
import { contentsOf } from "./contents.ts";
import { unreadInstructions } from "./design.ts";
import { byHash, filesIn, type LeftOut, type LocalFile, leftOutLine, readLocal } from "./files.ts";
import { readHere } from "./read.ts";
import { formatSet, type PublishedSet, publishSet } from "./sets.ts";

export interface PublishInput {
  /** An .html file, or a folder with index.html, whose files are published with it. */
  file_path: string;
  /** Extra files as { published path: local path }. Relative local paths resolve from the entry's folder. */
  files?: Record<string, string>;
  title?: string;
  description?: string;
  /** Update this page instead of the one remembered for file_path. */
  url?: string;
  allow_connect?: string[];
  /**
   * The project. A new page without it goes into the project named after the git repository
   * this runs in; an update without it keeps the page's project.
   */
  project?: string;
  /** URL (or id) of the page to put this one under; the page goes into that page's project. */
  parent?: string;
  /** The page's labels, replacing the ones it has; undefined keeps them. */
  labels?: string[];
  /** A new page that only the owner sees. Refused where the page is there already and others see it. */
  only_me?: boolean;
  /** For a set: move the set's pages that the build no longer has to the trash (restorable for 30 days). */
  prune?: boolean;
}

export interface Published extends LeftOut, Noted {
  id: string;
  url: string;
  version: number;
  created: boolean;
  files: number;
  uploaded: number;
  project: string | null;
  /** Only the owner sees it, and whom they let in themselves. */
  only_me?: true;
  /** Why this computer could not note which page the file is now. */
  not_noted?: string;
}

/** The files that make a page: the one to open first, and all of them. */
function filesOf({ file_path, files: more = {} }: PublishInput) {
  const target = resolve(file_path);
  let isFolder: boolean;
  try {
    isFolder = statSync(target).isDirectory();
  } catch {
    throw new CommandError(`${target} does not exist.`, "not_found");
  }
  const files = new Map<string, LocalFile>();
  const add = (published: string, local: string) => files.set(published, readLocal(published, local));
  const base = isFolder ? target : dirname(target);
  const entry = isFolder ? "index.html" : basename(target);
  const folder = isFolder ? filesIn(target, Object.keys(more)) : undefined;
  if (folder) {
    for (const path of folder.files) add(path, join(target, path));
    if (!files.has(entry)) throw new CommandError(`${target} has no index.html to open first.`, "no_entry");
  } else {
    // An .md file updates a page written in Markdown (one made in the browser).
    if (extensionOf(target) !== "html" && extensionOf(target) !== "md")
      throw new CommandError(`The page must be an .html file; got ${entry}.`, "not_html");
    add(entry, target);
  }
  for (const [published, local] of Object.entries(more)) add(published, resolve(base, local));
  return { entry: files.get(entry)!, files: [...files.values()], left_out: folder?.left_out };
}

function titleFrom(html: string): string | undefined {
  const match = /<title[^>]*>([^<]*)<\/title>/i.exec(html) ?? /^#\s+(.+)$/m.exec(html);
  return match?.[1]?.replace(/\s+/g, " ").trim() || undefined;
}

/** The page that a publish updates: the one it names, or the one that this computer has published this file as. */
async function pageToUpdate(
  s: Session,
  url: string | undefined,
  remembered: PublishedFile | undefined,
): Promise<PageDetail | undefined> {
  const id = url ? await pageIdFrom(s, url) : remembered?.id;
  if (!id) return undefined;
  const res = await signedFetch(s, "GET", `/api/v1/artifacts/${id}`);
  // Deleted since this computer published it: it is published as a new one.
  if (res.status === 404 && !url) return undefined;
  return (await (await expectOk(res)).json()) as PageDetail;
}

export async function publishPage(input: PublishInput): Promise<Published | PublishedSet> {
  const target = resolve(input.file_path);
  if ([SET_FILE, OLD_SET_FILE].some((name) => existsSync(join(target, name)))) return publishSet(input);
  if (input.prune)
    throw badArgs(`--prune is for a folder with ${SET_FILE}: a set's pages that its build no longer makes.`);
  const s = session();
  const { entry, files, left_out } = filesOf(input);
  const remembered = loadState().files[target];
  const existing = await pageToUpdate(s, input.url, remembered);
  if (input.only_me && existing && existing.restriction !== "view")
    throw new CommandError(
      `${existing.url} is there already, and others may see it. Nothing was published. Limit who sees it in the browser (Details), or publish from another file.`,
      "not_closed",
    );
  const isRemembered = existing !== undefined && existing.id === remembered?.id;

  const others = files.filter((f) => f !== entry && f.published.endsWith(".html"));
  const sources = [entry, ...others].map((f) => f.bytes.toString("utf8"));
  const parent = input.parent ? await pageIdFrom(s, input.parent) : undefined;
  // Under a parent, the page goes into the parent's project; the repository's name is only a default.
  const project = existing || parent ? input.project : (input.project ?? detectProject());
  // The first question to the site for a new page. Its answer may name another host, to which a link of the page leads.
  const uploaded = await uploadMissing(s, files);
  const manifest = {
    title: input.title ?? existing?.title ?? titleFrom(sources[0]!) ?? basename(target),
    description: input.description ?? existing?.description ?? undefined,
    entry: entry.published,
    files: byHash(files),
    allow_connect: input.allow_connect ?? existing?.allow_connect ?? [],
    project: project || undefined,
    parent,
    labels: input.labels,
    ...contentsOf(sources, entry.published.endsWith(".md"), s.origins),
    // The version this computer last published, or read since. If someone else has saved another one
    // after it, the site answers 409 instead of silently overwriting that work.
    base_version: isRemembered ? Math.max(remembered!.version, readHere(s, existing.id)) : existing?.version,
  } satisfies Manifest;

  const result = existing
    ? await signedJson<PublishResponse>(s, "PUT", `/api/v1/artifacts/${existing.id}`, manifest).catch(
        async (e: unknown) => {
          if (isRemembered && (e as CommandError).code === "version_conflict")
            await rememberRefused(target).catch(() => undefined);
          throw e;
        },
      )
    : await signedJson<PublishResponse>(
        s,
        "POST",
        `/api/v1/artifacts${input.only_me ? "/closed" : ""}`,
        manifest,
      ).catch((e: unknown) => {
        if (!input.only_me || !["not_found", "http_404"].includes((e as CommandError).code)) throw e;
        throw new CommandError(
          "This site is older than --only-me (CoDesk 1.1.0). Nothing was published: everybody on the site would have seen it. Update the site first.",
          "old_site",
        );
      });
  // The page is there now, whatever comes of the note. Without its address it would only be published once more.
  const not_noted = await rememberPublish(target, { id: result.id, url: result.url, version: result.version }).then(
    () => undefined,
    (e: Error) => e.message,
  );
  return {
    ...result,
    created: !existing,
    files: files.length,
    uploaded,
    // A site before 0.10.1 does not say where the page is.
    project: result.project === undefined ? (project ?? existing?.project ?? null) : result.project,
    ...(input.only_me && { only_me: true }),
    ...(left_out && { left_out }),
    ...(not_noted !== undefined && { not_noted }),
  };
}

/** --file published=local */
function filesFrom(pairs: string[]): Record<string, string> {
  return Object.fromEntries(
    pairs.map((pair) => {
      const eq = pair.indexOf("=");
      if (eq <= 0) throw badArgs(`--file takes published=local, e.g. --file css/site.css=./site.css (got "${pair}")`);
      return [pair.slice(0, eq), pair.slice(eq + 1)];
    }),
  );
}

const formatPublished = (r: Published, more = "") =>
  [
    `${r.created ? "Published" : "Updated"}: ${r.url} (version ${r.version}, ${r.only_me ? "only you see it" : "private"}${r.project ? `, in ${r.project}` : ""}${more})`,
    ...leftOutLine(r),
    ...(r.not_noted
      ? [
          `This computer could not note which page the file is (${r.not_noted}). Name the page when you publish it again (--url, or the tool's url), or there will be a second one.`,
        ]
      : []),
  ].join("\n");

export const publish = {
  command: command({
    name: "publish",
    help: `  codesk publish <file.html|dir>    Publish; publishing the same file again updates the same URL
                                    A dir with codesk-set.json publishes its pages as a set: one page each
      --title <t> --description <d> --url <page url> --file <published=local> --allow-connect <host>
      --project <name>              A new page goes into the project named after this git repository unless given
                                    ("": into none)
      --parent <url>                Put the page under another page, in that page's project
      --labels <a,b>                Set the page's labels (left out: they stay)
      --only-me                     A new page that nobody else on the site sees
      --prune                       For a set: move its pages that the build no longer makes to the trash`,
    words: [1, 1],
    usage: "publish <file.html|dir>",
    options: {
      title: value,
      description: orEmpty(value),
      url: value,
      file: values,
      "allow-connect": values,
      // Empty, it stands for no project at all, where a new page would go into the one named after the repository.
      project: orEmpty(value),
      parent: value,
      labels: orEmpty(value),
      "only-me": flag,
      prune: flag,
    },
    run: ({ words: [path], options: o }) =>
      publishPage({
        file_path: path,
        files: o.file && filesFrom(o.file),
        title: o.title,
        description: o.description,
        url: o.url,
        allow_connect: o["allow-connect"],
        project: o.project,
        parent: o.parent,
        labels: o.labels?.split(/[,\s]+/).filter(Boolean),
        only_me: o["only-me"],
        prune: o.prune,
      }),
    text: (r) => withNote("pages" in r ? formatSet(r) : formatPublished(r), r),
  }),

  tool: tool({
    name: "publish",
    title: "Publish a page",
    description:
      "Publish a local HTML page as a private web page and return its URL. Publishing the same file_path again updates the same URL " +
      "(a new version). Pass url to update a page that was published from another file. A new page goes into the project named after the " +
      "git repository you are working in; pass project only to choose another. A folder with a codesk-set.json (written by a build " +
      "such as `make atlas`) is published as a set: each page it names becomes a page of its own, at the same URL each time; with url, the " +
      "page there becomes the set's top page; with prune, the set's pages the build no longer makes go to the trash. The result ends with what " +
      "the pages' bars say they were made from, read back from the site: check that it names the build you published. Before writing the page, call design " +
      "for the user's own instructions and read the codesk-design skill. Never put secrets, credentials or personal data in a page.",
    input: (z) => ({
      file_path: z
        .string()
        .describe(
          "Absolute path of the .html page, or of a folder that has an index.html (its files are published with it; links and types that a page cannot have are left out, and named in the result) or a codesk-set.json (a set of pages)",
        ),
      files: z
        .record(z.string(), z.string())
        .optional()
        .describe('Extra files as { "published/path": "/local/path" }: CSS, scripts, images, data'),
      title: z.string().optional().describe("Defaults to the page's <title>"),
      description: z.string().optional().describe("One sentence shown in the list of pages"),
      url: z.string().optional().describe("URL of an existing page to update"),
      allow_connect: z
        .array(z.string())
        .optional()
        .describe(
          'Hostnames the page may fetch from, e.g. ["api.example.com"]. Only when the page needs live data from them',
        ),
      project: z
        .string()
        .optional()
        .describe(
          "Project to put the page in. Leave it out: a new page goes into the current git repository's project, an update stays where it is",
        ),
      parent: z
        .string()
        .optional()
        .describe(
          "URL of the page to put this one under, as a child page in that page's project. Use it to build a tree of related pages",
        ),
      labels: z
        .array(z.string())
        .optional()
        .describe(
          'Labels that group pages across projects, e.g. ["decision"]. They replace the page\'s labels; leave out to keep them',
        ),
      only_me: z
        .boolean()
        .optional()
        .describe(
          "A new page that only the user sees, and none of the people they have invited to the site. When they ask for that",
        ),
      prune: z
        .boolean()
        .optional()
        .describe(
          "For a set only: move its pages that the build no longer makes to the trash (restorable for 30 days). Only when the user wants them gone",
        ),
    }),
    run: async (input, agent) => {
      const r = await publishPage(input);
      if ("pages" in r) return withNote(formatSet(r), r);
      const unread = input.file_path.endsWith(".md") ? "" : await unreadInstructions(r.project, agent);
      return withNote(formatPublished(r, `; ${r.files} files, ${r.uploaded} uploaded`) + unread, r);
    },
  }),
};
