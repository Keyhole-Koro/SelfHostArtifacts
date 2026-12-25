import type { VersionFile } from "@artifact/shared";
import { Hono } from "hono";
import { signedIn } from "../../accounts/session.ts";
import type { AppEnv } from "../../core/app.ts";
import { all, sql } from "../../core/sql.ts";
import { around } from "../../fronts/around.ts";
import { inside } from "../../fronts/inside.ts";
import { siteScreen } from "../../site/screen.ts";
import { drawChanges } from "../../ui/changes.ts";
import { item, items, select } from "../../ui/forms.ts";
import { pagesAddress, type Step } from "../../ui/frame.ts";
import { type Html, html } from "../../ui/html.ts";
import { icon } from "../../ui/icons.ts";
import { time, title } from "../../ui/parts.ts";
import { type Screen, visitOf } from "../../ui/screen.ts";
import { KIND_WORDS } from "../../ui/words.ts";
import { PAGE_WORDS } from "../page-words.ts";
import { pageToSee } from "../pages.ts";
import { type VersionAuthor, versionAuthorsQuery } from "../store.ts";
import { whoSaved } from "../who.ts";

/** So many of the latest versions can be chosen. Older ones are reached from the list of versions. */
const MANY_CHOICES = 100;

/** What a version has that can be compared. */
interface Contents {
  version: number;
  entry: string;
  /** As JSON, by path. */
  files: string;
  /** What the command read in it. Null for one that was published before versions kept it. */
  text: string | null;
}

export const compareScreen = new Hono<AppEnv>();

/** What changed in a page from one of its versions to another. */
compareScreen.get("/a/:id/diff", signedIn, async (c) => {
  const { work } = c.var;
  const page = await pageToSee(work, c.req.param("id"));
  const { id, project } = page;
  const [askedFrom, askedTo] = [c.req.query("from"), c.req.query("to")].map(Number) as [number, number];
  const versions = await all<VersionAuthor>(
    work.db,
    versionAuthorsQuery(
      id,
      sql`(v.version > ${page.current_version - MANY_CHOICES} or v.version in (${askedFrom || 0}, ${askedTo || 0}))`,
    ),
  );
  const find = (asked: number) => versions.find(({ version }) => version === asked);
  const to = find(askedTo) ?? versions[0]!;
  const from = find(askedFrom) ?? versions.find(({ version }) => version < to.version) ?? to;
  const it = project === null ? undefined : await around(c, project);
  if (it instanceof Response) return it;

  const query = sql`select version, entry, files, text from versions
    where artifact_id = ${id} and version in (${from.version}, ${to.version})`;
  const draw = (screen: Screen, rows: Contents[]): Html => {
    const [before, after] = [from, to].map(({ version }) => rows.find((row) => row.version === version)!) as [
      Contents,
      Contents,
    ];
    return html`<section class="block">${choices(id, screen, versions, from, to)}${texts(before, after, screen)}${otherFiles(before, after, screen)}</section>`;
  };
  const t = PAGE_WORDS[visitOf(c).lang];
  const trail: Step[] = [{ label: page.title, href: `/a/${id}` }, { label: t.changes }];
  const shown = { title: `${page.title} ${t.changes}`, place: `${from.version} ${to.version}`, tools: false as const };

  if (!it)
    return siteScreen<[Contents]>(c, [query], ([rows], screen) => ({
      ...shown,
      trail,
      heading: t.noProject,
      headingTo: pagesAddress(null),
      centre: draw(screen, rows),
    }));
  return c.html(
    await inside(it, {
      ...shown,
      at: "pages",
      page: id,
      trail: [{ label: KIND_WORDS[it.screen.lang].pages, href: pagesAddress(it.project.name) }, ...trail],
      queries: [query],
      draw: ([rows]) => ({ centre: draw(it.screen, rows as Contents[]) }),
    }),
  );
});

/** The two versions. Another one is compared as soon as it is chosen. */
function choices(
  id: string,
  screen: Screen,
  versions: readonly VersionAuthor[],
  from: VersionAuthor,
  to: VersionAuthor,
): Html {
  const t = PAGE_WORDS[screen.lang];
  const options = versions.map(({ version }) => ({ value: String(version), says: t.version(version) }));
  const choice = (name: string, label: string, chosen: VersionAuthor) =>
    select({
      name,
      options,
      value: String(chosen.version),
      hint: html`${time(chosen.created_at, screen.clock)} · ${whoSaved(chosen, screen)}`,
      more: { "aria-label": label, "data-live": true },
    });
  return html`<form class="compare" method="get" action="/a/${id}/diff" data-soft>${choice("from", t.before, from)}${icon("next", 20)}${choice("to", t.after, to)}<noscript><button class="btn">${t.compare}</button></noscript></form>`;
}

function texts(before: Contents, after: Contents, { lang }: Screen): Html {
  const t = PAGE_WORDS[lang];
  const none = [before, after].find(({ text }) => text === null);
  if (none) return html`<p class="empty">${title(t.noText(none.version))}</p>`;
  if (before.text === after.text) return html`<p class="empty">${title(t.sameText)}</p>`;
  return drawChanges(before.text!, after.text!, lang);
}

/** The files that are others now. That a page in Markdown is among them, its text has said already. */
function otherFiles(before: Contents, after: Contents, { lang }: Screen) {
  const t = PAGE_WORDS[lang];
  const [were, are] = [before, after].map(({ files }): Record<string, VersionFile> => JSON.parse(files)) as [
    Record<string, VersionFile>,
    Record<string, VersionFile>,
  ];
  const changed = [...new Set([...Object.keys(were), ...Object.keys(are)])]
    .filter((path) => were[path]?.sha256 !== are[path]?.sha256 && !(path === after.entry && path.endsWith(".md")))
    .sort();
  return (
    changed.length > 0 &&
    html`<h3 class="h">${t.files}</h3>${items(
      changed.map((path) => item({ title: path, under: [!were[path] ? t.isNew : !are[path] ? t.isGone : t.isOther] })),
    )}`
  );
}
