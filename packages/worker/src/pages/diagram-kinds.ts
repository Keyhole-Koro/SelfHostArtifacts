/**
 * The kinds of diagram that a site has besides those of every site (LANGUAGES in ui/diagrams.ts). Each is a script,
 * <name>.js, beside a Markdown page labeled "diagram-kind", which says how one is written. The script turns what stands in
 * a block of code in the language <name> into a diagram in one of our languages, on every screen
 * (render/diagrams/kind.browser.ts). So these pages are the owner's alone, as their instructions for agents are.
 */
import { DIAGRAM_LABEL } from "@codesk/shared";
import { sql } from "../core/sql.ts";
import type { Work } from "../core/work.ts";
import { isKindName, LANGUAGES } from "../ui/diagrams.ts";
import { readText } from "./blobs.ts";
import { type OwnersPage, ownersPages } from "./owners.ts";

/** A script has at most so many bytes: a library in it can be loaded from elsewhere. */
export const MAX_KIND_BYTES = 200_000;
/** So many kinds are given at once. */
const MANY = 20;

export interface KindsPage extends Omit<OwnersPage, "unused"> {
  /** The kinds that it brings. */
  names: string[];
  /** Also when no script is beside it that brings one. */
  unused?: OwnersPage["unused"] | "script";
}

/** The pages with kinds of diagram, the first ones first. What one of them has called so stays its own. */
export async function kindsPages(db: D1Database): Promise<KindsPage[]> {
  const pages = await ownersPages(db, DIAGRAM_LABEL, { order: sql`a.created_at, a.id` });
  const taken = new Set<string>(LANGUAGES);
  return pages.map((page) => {
    if (page.unused) return { ...page, names: [] };
    const names = Object.entries(page.files).flatMap(([file, { size }]) => {
      const name = file.replace(/\.js$/, "");
      return name !== file && isKindName(name) && size <= MAX_KIND_BYTES && !taken.has(name) ? name : [];
    });
    for (const name of names) taken.add(name);
    return names.length ? { ...page, names } : { ...page, names, unused: "script" };
  });
}

/** The scripts of the kinds with these names, as far as there are any. */
export async function kindScripts({ db, blobs }: Work, asked: readonly string[]): Promise<Record<string, string>> {
  const wanted = asked.filter(isKindName).slice(0, MANY);
  if (!wanted.length) return {};
  const pages = await kindsPages(db);
  const scripts = pages.flatMap(({ names, files }) =>
    names
      .filter((name) => wanted.includes(name))
      .map(async (name) => [name, (await readText(blobs, files[`${name}.js`]!)) ?? ""] as const),
  );
  return Object.fromEntries(await Promise.all(scripts));
}

/** Those of these languages in which something is written in a text. */
export const writtenIn = (markdown: string, asked: readonly string[]): string[] => {
  const written = new Set(
    [...markdown.matchAll(/(?:`{3}|~{3})[ \t]*([^\s`~]+)/g)].map(([, name]) => name!.toLowerCase()),
  );
  return asked.filter((name) => written.has(name));
};
