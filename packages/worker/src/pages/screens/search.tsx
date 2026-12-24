import { STATE_NAMES } from "@artifact/shared";
import { Hono } from "hono";
import { raw } from "hono/html";
import { accessFor } from "../../access/access.ts";
import { signedIn } from "../../accounts/session.ts";
import type { AppEnv } from "../../core/app.ts";
import { semanticEnv } from "../../core/env.ts";
import { searchIssues } from "../../issues/store.ts";
import { Page, Time } from "../../ui/layout.tsx";
import { LabelChips, TREE_STYLES } from "../../ui/tree.tsx";
import { labeledSearch, labelsOf } from "../labels.ts";
import { MARK_END, MARK_START } from "../search.ts";

export const searchScreen = new Hono<AppEnv>();

const SEARCH_STYLES = `
.hits { list-style: none; margin: 0; padding: 0; display: grid; gap: var(--space-4); }
.hits a.title { font-weight: 600; font-size: var(--text-md); }
.hits .snip { margin: var(--space-1) 0 0; color: var(--text-2); font-size: var(--text-sm); }
.hits mark { background: color-mix(in srgb, var(--accent) 20%, transparent); color: var(--text); border-radius: 2px; padding: 0 1px; }
.searchbar { display: flex; gap: var(--space-2); margin-bottom: var(--space-5); }
.searchbar input { flex: 1; }
`;

/** Escapes `text` for HTML and turns the search marks into <mark>. */
export function marked(text: string): string {
  // The marks are \u0001 and \u0002; every other character that HTML could read as markup is escaped.
  const esc = text.replace(/[&<>"'\u0000\u0003-\u0008]/g, (ch) => `&#${ch.charCodeAt(0)};`);
  return esc.replaceAll(MARK_START, "<mark>").replaceAll(MARK_END, "</mark>");
}

searchScreen.get("/search", signedIn, async (c) => {
  const viewer = c.get("viewer");
  const q = (c.req.query("q") ?? "").trim().slice(0, 200);
  const access = await accessFor(c.env.DB, viewer);
  const [hits, issues] = q
    ? await Promise.all([
        labeledSearch(semanticEnv(c.env), q, 100).then((all) => all.filter((h) => access.sees(h))),
        // Issues have labels of their own: those are chosen on their page.
        /(^|\s)label:/.test(q) ? [] : searchIssues(c.env.DB, q, 9, access.hiddenProjects),
      ])
    : [[], []];
  const labels = await labelsOf(
    c.env.DB,
    hits.map((h) => h.id),
  );
  return c.html(
    <Page title={q ? `${q} · Search` : "Search"} viewer={viewer}>
      <style>{raw(SEARCH_STYLES + TREE_STYLES)}</style>
      <h1>Search</h1>
      <form class="searchbar" method="get" action="/search" role="search">
        <input
          class="search"
          type="search"
          name="q"
          value={q}
          placeholder="Words in a page's title or text; label:name for a label"
          aria-label="Search pages"
          autofocus
        />
        <button type="submit" class="primary">
          Search
        </button>
      </form>
      {issues.length > 0 && (
        <>
          <h2>Issues</h2>
          <ul class="hits">
            {issues.slice(0, 8).map((i) => (
              <li>
                <a class="title" href={`/issues/${i.key}`}>
                  {i.key} {i.title}
                </a>{" "}
                <span class="badge">{STATE_NAMES[i.state]}</span> <span class="badge">{i.project}</span>{" "}
                <span class="muted small">
                  · <Time iso={i.updated_at} />
                </span>
                {i.snippet && <p class="snip">{raw(marked(i.snippet))}</p>}
              </li>
            ))}
          </ul>
          {issues.length > 8 && (
            <p class="small">
              <a href={`/issues?q=${encodeURIComponent(q)}`}>All issues with these words →</a>
            </p>
          )}
          <h2>Pages</h2>
        </>
      )}
      {q && (
        <p class="muted small">
          {hits.length === 0
            ? "No page has every one of these words."
            : `${hits.length} ${hits.length === 1 ? "page" : "pages"}`}
        </p>
      )}
      <ul class="hits">
        {hits.map((h) => (
          <li>
            <a class="title" href={`/a/${h.id}`}>
              {h.title}
            </a>{" "}
            {h.project && <span class="badge">{h.project}</span>}{" "}
            {h.match === "meaning" && (
              <span
                class="badge"
                title="Found by meaning: the page does not have these words, but says something close"
              >
                by meaning
              </span>
            )}{" "}
            <LabelChips labels={labels.get(h.id)} />{" "}
            <span class="muted small">
              · <Time iso={h.updated_at} />
            </span>
            {h.snippet && <p class="snip">{raw(marked(h.snippet))}</p>}
          </li>
        ))}
      </ul>
    </Page>,
  );
});
