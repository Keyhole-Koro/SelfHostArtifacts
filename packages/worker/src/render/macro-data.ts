/** What the macros of a page show (macros.ts) to one person: only pages that they may see. */
import { labelSchema, type VersionFile } from "@artifact/shared";
import type { Reader, Work } from "../core/work.ts";
import { blobKey } from "../pages/blobs.ts";
import { listArtifacts } from "../pages/lists.ts";
import { findPage } from "../pages/pages.ts";
import { type ArtifactRow, getVersion } from "../pages/store.ts";
import { childrenOf, treeFor } from "../pages/tree.ts";
import { includedId, type MacroData, type MacroPage, macrosIn } from "./macros.ts";

/** How many labels one page may list, and how many pages it may embed. */
const MAX_LABELS = 5;
const MAX_INCLUDES = 5;
const MAX_INCLUDE_BYTES = 200_000;
const LIST_LENGTH = 50;
const RECENT_LENGTH = 10;

type PageReader = Reader & Pick<Work, "blobs">;

/** For the macros in `file`, which has the text of `page`. */
export async function macroData(reader: PageReader, page: ArtifactRow, file: VersionFile): Promise<MacroData> {
  const macros = macrosIn((await textOf(reader, file)) ?? "");
  const argsOf = (name: string) => [...new Set(macros.filter((it) => it.name === name).map(({ arg }) => arg))];
  const [children, recent] = [argsOf("children"), argsOf("recent")];
  const labels = argsOf("label").slice(0, MAX_LABELS);
  const includes = argsOf("include").slice(0, MAX_INCLUDES);

  const data: MacroData = {};
  if (children.length) data.children = await pagesUnder(reader, page);
  if (recent.length) data.recent = await pagesLike(reader, { project: page.project, limit: RECENT_LENGTH });
  if (labels.length) data.labels = await byArg(labels, (arg) => pagesLabeled(reader, arg));
  if (includes.length) data.include = await byArg(includes, (arg) => included(reader, page, arg));
  return data;
}

async function byArg<Shown>(args: string[], show: (arg: string) => Promise<Shown>): Promise<Record<string, Shown>> {
  const shown: [string, Shown][] = [];
  for (const arg of args) shown.push([arg, await show(arg)]);
  return Object.fromEntries(shown);
}

const href = (id: string) => `/a/${id}`;

async function pagesUnder(reader: Reader, page: ArtifactRow): Promise<MacroPage[]> {
  const children = childrenOf(await treeFor(reader, page.project)).get(page.id) ?? [];
  return children.map(({ id, title }) => ({ title, href: href(id) }));
}

async function pagesLabeled(reader: Reader, arg: string): Promise<MacroPage[]> {
  const label = labelSchema.safeParse(arg);
  return label.success ? pagesLike(reader, { label: label.data, limit: LIST_LENGTH }) : [];
}

async function pagesLike(reader: Reader, wanted: Parameters<typeof listArtifacts>[1]): Promise<MacroPage[]> {
  const pages = await listArtifacts(reader, wanted);
  return pages.map(({ id, title, updated_at }) => ({ title, href: href(id), updated_at }));
}

type Included = NonNullable<MacroData["include"]>[string];

/** The page that a macro of `page` embeds, or why it does not. */
async function included(reader: PageReader, page: ArtifactRow, arg: string): Promise<Included> {
  const id = includedId(arg);
  const target = id ? await findPage(reader, id) : undefined;
  if (target?.project !== page.project) return { error: "Only a page of the same project can be embedded." };
  if (target.id === page.id) return { error: "A page cannot embed itself." };
  const version = await getVersion(reader.db, target.id, target.current_version);
  const file = version?.entry.endsWith(".md") ? version.files[version.entry] : undefined;
  if (!file) return { error: "Only a page written in Markdown can be embedded." };
  const markdown = file.size <= MAX_INCLUDE_BYTES ? await textOf(reader, file) : undefined;
  if (markdown === undefined) return { error: "That page is too large to embed." };
  return { title: target.title, href: href(target.id), markdown };
}

const textOf = async ({ blobs }: PageReader, { sha256 }: VersionFile): Promise<string | undefined> =>
  (await blobs.get(blobKey(sha256)))?.text();
