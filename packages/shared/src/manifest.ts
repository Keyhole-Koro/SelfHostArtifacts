import { z } from "zod";
import { extensionOf, invalidPathReason, MAX_FILES_PER_VERSION } from "./pages.ts";
import { MAX_LINKS, MAX_TEXT_CHARS } from "./text.ts";

/** What the site takes for a page or for a set of pages. */

export const SHA256_HEX = /^[0-9a-f]{64}$/;

/** What stands in lists, where each line is another thing: a line break in it would make a line that nobody has written. */
export const oneLine = z.string().transform((text) => text.replace(/\s+/g, " ").trim());

const MAX_ALLOW_CONNECT = 20;
/** "example.com", or "*.example.com" for all that are under it. */
export const HOSTNAME = /^(\*\.)?([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

const allowConnectSchema = z
  .array(
    z
      .string()
      .transform((h) => h.trim().toLowerCase())
      .refine((h) => HOSTNAME.test(h), {
        message: 'each allow_connect entry must be a hostname such as "api.example.com" or "*.example.com"',
      }),
  )
  .max(MAX_ALLOW_CONNECT);

export const MAX_PROJECT_NAME = 60;

/** A project name: one line, no slashes (it appears in URLs and the list). */
export const projectSchema = z
  .string()
  .trim()
  .min(1, "project is empty")
  .max(MAX_PROJECT_NAME, `project is longer than ${MAX_PROJECT_NAME} characters`)
  .regex(/^[^\u0000-\u001f\u007f/\\]+$/, "project cannot contain slashes or control characters");

export const MAX_LABELS = 20;

/** A label: one word (letters, digits, - and _), lower case; spaces become -. */
export const labelSchema = z
  .string()
  .transform((l) => l.trim().toLowerCase().replace(/\s+/g, "-"))
  .pipe(
    z
      .string()
      .min(1, "a label is empty")
      .max(30, "a label is at most 30 characters")
      .regex(/^[\p{L}\p{N}][\p{L}\p{N}_-]*$/u, "a label is letters, digits, - and _"),
  );

export const labelsSchema = z
  .array(labelSchema)
  .max(MAX_LABELS, `at most ${MAX_LABELS} labels`)
  .transform((ls) => [...new Set(ls)]);

/** A page's id, as in /a/<id>. */
export const pageIdSchema = z
  .string()
  .regex(/^[0-9a-hjkmnp-tv-z]{16}$/, "a page's id is the 16 characters after /a/ in its URL");

/** What a page is called. */
export const titleSchema = oneLine.pipe(
  z.string().min(1, "A page needs a title.").max(200, "A title is at most 200 characters."),
);
const descriptionSchema = oneLine.pipe(z.string().max(1000));
const textSchema = z.string().max(MAX_TEXT_CHARS);
const linksSchema = z.array(pageIdSchema).max(MAX_LINKS);

/** The files of a version: the hash of each one's bytes, by path. */
const filesSchema = z.record(
  z.string(),
  z.string().regex(/^sha256:[0-9a-f]{64}$/, "file hashes look like sha256:<64 hex>"),
);

function checkFiles(files: z.infer<typeof filesSchema>, ctx: z.RefinementCtx): void {
  const paths = Object.keys(files);
  if (paths.length === 0) ctx.addIssue({ code: "custom", message: "files is empty", path: ["files"] });
  if (paths.length > MAX_FILES_PER_VERSION)
    ctx.addIssue({ code: "custom", message: `at most ${MAX_FILES_PER_VERSION} files per version`, path: ["files"] });
  for (const path of paths) {
    const reason = invalidPathReason(path);
    if (reason) ctx.addIssue({ code: "custom", message: `${path}: ${reason}`, path: ["files", path] });
  }
}

export const manifestSchema = z
  .object({
    title: titleSchema,
    description: descriptionSchema.optional(),
    /** On create, the page's project. On update, only sent to move the page; leaving it out keeps the project. */
    project: projectSchema.optional(),
    /** The page this one goes under, in the same project. On update, only sent to move the page. */
    parent: pageIdSchema.optional(),
    /** The page's text, as the command read it from its HTML: what search finds and what versions are compared by. */
    text: textSchema.optional(),
    /** Labels. On update, sending them replaces the page's labels; leaving them out keeps them. */
    labels: labelsSchema.optional(),
    /** The pages it links to (their ids), so each page can show what links to it. */
    links: linksSchema.optional(),
    entry: z.string(),
    files: filesSchema,
    allow_connect: allowConnectSchema.optional(),
    base_version: z.number().int().positive().optional(),
  })
  .superRefine((m, ctx) => {
    checkFiles(m.files, ctx);
    // An .md entry is a page written in Markdown (in the browser, or by an agent updating one).
    if (extensionOf(m.entry) !== "html" && extensionOf(m.entry) !== "md") {
      ctx.addIssue({ code: "custom", message: "entry must be an .html (or .md) file", path: ["entry"] });
    } else if (!(m.entry in m.files)) {
      ctx.addIssue({ code: "custom", message: `entry ${m.entry} is not in files`, path: ["entry"] });
    }
  });

export type Manifest = z.infer<typeof manifestSchema>;

export function hashOf(ref: string): string {
  return ref.slice("sha256:".length);
}

// ---- Page sets: several pages published together from one build ----

const MAX_SET_PAGES = 100;

/** A page's name in its set, and the set's name in its project: what stays the same from build to build. */
const setKeySchema = z
  .string()
  .trim()
  .min(1, "a key is empty")
  .max(100, "a key is at most 100 characters")
  .regex(/^[A-Za-z0-9][A-Za-z0-9._/-]*$/, "a key is letters, digits and . _ / -, starting with a letter or digit");

/** What a version was built from, as the build says: shown on the page, not checked. */
const sourceSchema = z
  .object({
    repo: z.string().trim().max(200).optional(),
    commit: z.string().trim().max(80).optional(),
    generator: z.string().trim().max(200).optional(),
    /** The build read changes not committed yet. */
    dirty: z.boolean().optional(),
  })
  .strict();

export type Source = z.infer<typeof sourceSchema>;

const setPageFields = {
  key: setKeySchema,
  title: titleSchema,
  description: descriptionSchema.optional(),
  /** The page's file among the set's files: what /a/<id> opens. */
  entry: z.string(),
  /** Another page of the set that this one goes under; without it the page is at the set's top. */
  parent: setKeySchema.optional(),
  /** What search finds, when the build knows better than the HTML (pages drawn by script). */
  text: textSchema.optional(),
  labels: labelsSchema.optional(),
};

function checkPages(
  pages: { key: string; entry: string; parent?: string | undefined }[],
  files: string[] | undefined,
  ctx: z.RefinementCtx,
): void {
  const keys = new Set<string>();
  for (const [i, p] of pages.entries()) {
    if (keys.has(p.key))
      ctx.addIssue({ code: "custom", message: `two pages have the key ${p.key}`, path: ["pages", i, "key"] });
    keys.add(p.key);
    if (extensionOf(p.entry) !== "html")
      ctx.addIssue({ code: "custom", message: `${p.key}: entry must be an .html file`, path: ["pages", i, "entry"] });
    else if (files && !files.includes(p.entry))
      ctx.addIssue({
        code: "custom",
        message: `${p.key}: entry ${p.entry} is not in files`,
        path: ["pages", i, "entry"],
      });
  }
  const entries = pages.map((p) => p.entry);
  if (new Set(entries).size !== entries.length)
    ctx.addIssue({ code: "custom", message: "two pages have the same entry", path: ["pages"] });
  const parentOf = new Map(pages.map((p) => [p.key, p.parent]));
  for (const [i, p] of pages.entries()) {
    if (p.parent === undefined) continue;
    if (!keys.has(p.parent)) {
      ctx.addIssue({
        code: "custom",
        message: `${p.key}: its parent ${p.parent} is not a page of the set`,
        path: ["pages", i, "parent"],
      });
      continue;
    }
    // Following parents from a page has to reach the top, not come back round.
    const seen = new Set([p.key]);
    for (let up: string | undefined = p.parent; up !== undefined; up = parentOf.get(up)) {
      if (seen.has(up)) {
        ctx.addIssue({
          code: "custom",
          message: `${p.key}: its parents go round in a circle`,
          path: ["pages", i, "parent"],
        });
        break;
      }
      seen.add(up);
    }
  }
}

/** codesk-set.json, as a build writes it. The files are the directory's. */
export const setFileSchema = z
  .object({
    /** The set's name in its project. Publishing the same name again updates its pages, at the same URLs. */
    set: setKeySchema,
    title: titleSchema.optional(),
    source: sourceSchema.optional(),
    pages: z.array(z.object(setPageFields).strict()).min(1, "a set has at least one page").max(MAX_SET_PAGES),
  })
  .strict()
  .superRefine((s, ctx) => checkPages(s.pages, undefined, ctx));

/** POST /api/v1/sets: a set's pages with all of its files. Every page's version holds every file. */
export const setRequestSchema = z
  .object({
    key: setKeySchema,
    title: titleSchema.optional(),
    /** The project of a new set. A set is found by its project and key. */
    project: projectSchema.optional(),
    /** Where the set's top pages go: on create, and to move them. */
    parent: pageIdSchema.optional(),
    /** Pages that exist already and become these keys, keeping their URLs. */
    adopt: z.record(setKeySchema, pageIdSchema).optional(),
    source: sourceSchema.optional(),
    files: filesSchema,
    allow_connect: allowConnectSchema.optional(),
    pages: z
      .array(z.object({ ...setPageFields, links: linksSchema.optional() }).strict())
      .min(1, "a set has at least one page")
      .max(MAX_SET_PAGES),
  })
  .superRefine((s, ctx) => {
    checkFiles(s.files, ctx);
    checkPages(s.pages, Object.keys(s.files), ctx);
    for (const key of Object.keys(s.adopt ?? {})) {
      if (!s.pages.some((p) => p.key === key))
        ctx.addIssue({ code: "custom", message: `adopt: ${key} is not a page of the set`, path: ["adopt", key] });
    }
  });

export type SetRequest = z.infer<typeof setRequestSchema>;
