import { Hono } from "hono";
import { signedIn } from "../../accounts/session.ts";
import type { AppEnv } from "../../core/app.ts";
import type { Env } from "../../core/env.ts";
import { all, among, sql } from "../../core/sql.ts";
import type { Work } from "../../core/work.ts";
import { type IssueHit, searchIssues } from "../../issues/search.ts";
import { plainText } from "../../render/markdown.ts";
import { siteScreen } from "../../site/screen.ts";
import type { RailProject } from "../../ui/frame.ts";
import { type Html, html, type Piece } from "../../ui/html.ts";
import { projectSign } from "../../ui/looks.ts";
import { findField, more, row, time, title } from "../../ui/parts.ts";
import { addressOfFound, type Screen } from "../../ui/screen.ts";
import { FRAME_WORDS, KIND_WORDS } from "../../ui/words.ts";
import { excerptAt, type HybridHit, MARK_END, MARK_START, search, splitLabels, wordsOf } from "../search.ts";
import { SEARCH_WORDS } from "../search-words.ts";
import { type OpenedPage, openedQuery } from "../visits.ts";

export const searchScreen = new Hono<AppEnv>();

const [PAGES, ISSUES, OPENED] = [100, 8, 12];

/** Finds pages and issues, in all that whoever looks may see. Before that, it has the pages that they opened last. */
searchScreen.get("/search", signedIn, async (c) => {
  const { work } = c.var;
  const words = (c.req.query("q") ?? "").trim().slice(0, 200);
  const found = words ? await find(work, c.env, words) : undefined;
  const queries = found ? [] : [openedQuery(work, OPENED)];
  return siteScreen(c, queries, ([opened = []], screen, projects) => {
    const { search: heading } = FRAME_WORDS[screen.lang];
    const t = SEARCH_WORDS[screen.lang];
    return {
      at: "search",
      heading,
      title: words ? `${words} – ${heading}` : heading,
      place: words,
      centre: html`<section class="block">${findField({ to: "/search", says: t.field, value: words, isAlone: true })}</section>${
        found ? drawFound(found, words, screen, projects) : drawOpened(opened, screen, projects)
      }`,
      still: true,
    };
  });
});

interface Found {
  pages: HybridHit[];
  /** One more than are shown, if there are more. */
  issues: IssueHit[];
}

async function find(work: Work, env: Env, words: string): Promise<Found> {
  // Issues have labels of their own: one looks for those in their list.
  const isForPages = splitLabels(words).labels.length > 0;
  const [pages, issues] = await Promise.all([
    search(env, work.actor, words, PAGES).then((hits) => cutWhereRead(work, hits, words)),
    isForPages ? [] : searchIssues(work, words, ISSUES + 1),
  ]);
  return { pages, issues };
}

/** So many excerpts are cut anew for one screen, */
const CUT_ANEW = 20;
/** and so many places of their texts are drawn for it, to see what each shows: that is the work of a small page each time. */
const DRAWN = 200;

/** Whether an excerpt shows one of the words that were looked for, to whoever reads it. */
const shows = (snippet: string): boolean => plainText(snippet).includes(MARK_START);

/**
 * An excerpt is cut where the words are written, and that may be in the address of a link, which nobody reads: such an
 * excerpt says something else, and none of the words. It is cut anew where the text says them, if it does.
 */
async function cutWhereRead(work: Work, hits: HybridHit[], query: string): Promise<HybridHit[]> {
  const unseen = hits.filter(({ snippet }) => snippet.includes(MARK_START) && !shows(snippet)).slice(0, CUT_ANEW);
  if (unseen.length === 0) return hits;
  const ids = unseen.map(({ id }) => id);
  // The index finds a text by its words alone: asked for the text of one page, it goes through those of all pages. So the
  // text is read where it is kept by the page's key, with its version; the index has that of the newest that came with one.
  const texts = await all(
    work.db,
    sql<{ id: string; body: string }>`select a.id, coalesce((select v.text from versions v
        where v.artifact_id = a.id and v.version <= a.current_version and v.text is not null
        order by v.version desc limit 1), '') as body
      from artifacts a where a.id in ${among(ids)}`,
  );
  const words = wordsOf(splitLabels(query).rest);
  let left = DRAWN;
  const showsStill = (excerpt: string) => left-- > 0 && shows(excerpt);
  const anew = new Map(texts.map(({ id, body }) => [id, excerptAt(body, words, showsStill)]));
  return hits.map((hit) => ({ ...hit, snippet: (ids.includes(hit.id) && anew.get(hit.id)) || hit.snippet }));
}

function drawFound({ pages, issues }: Found, words: string, screen: Screen, projects: readonly RailProject[]): Piece {
  const { clock, lang } = screen;
  const t = SEARCH_WORDS[lang];
  const k = KIND_WORDS[lang];
  if (!pages.length && !issues.length)
    return html`<section class="block"><p class="empty">${title(t.nothing)}</p></section>`;
  const rowsOfIssues = issues.slice(0, ISSUES).map((issue) =>
    row({
      href: `/issues/${issue.key}`,
      title: issue.title,
      sign: projectSign(projects, issue.project),
      under: [issue.project, issue.key, k.states[issue.state]],
      quote: excerpt(issue),
      end: time(issue.updated_at, clock),
    }),
  );
  const rowsOfPages = pages.map((page) =>
    row({
      // What was found by its words opens at them. What means the same may not have one of them.
      href: addressOfFound(`/a/${page.id}`, page.match === "meaning" ? "" : splitLabels(words).rest),
      title: page.title,
      sign: projectSign(projects, page.project),
      under: [page.project, page.match === "meaning" && t.meaning],
      quote: excerpt(page),
      end: time(page.updated_at, clock),
    }),
  );
  return [
    list(
      k.issues,
      rowsOfIssues,
      issues.length > ISSUES && more(`/issues?${String(new URLSearchParams({ q: words }))}`, t.allIssues),
    ),
    list(k.pages, rowsOfPages),
  ];
}

const drawOpened = (opened: readonly OpenedPage[], { clock, lang }: Screen, projects: readonly RailProject[]): Piece =>
  list(
    SEARCH_WORDS[lang].lately,
    opened.map((page) =>
      row({
        href: `/a/${page.id}`,
        title: page.title,
        sign: projectSign(projects, page.project),
        under: [page.project],
        end: time(page.at, clock),
      }),
    ),
  );

const list = (name: string, rows: Html[], end?: Piece): Piece =>
  rows.length > 0 &&
  html`<section class="block is-list"><h2>${name}</h2><div class="rows">${rows}</div>${end}</section>`;

/** The words around those that were found, which are marked. Nothing where they only repeat the title. */
function excerpt({ title, snippet }: { title: string; snippet: string }): Piece {
  const parts = plainText(snippet).split(MARKS);
  const says = parts.filter((part) => !MARKS.test(part)).join("");
  if (!says || says === title) return null;
  let depth = 0; // One word can be a part of another one.
  return html`${parts.map((part) => {
    if (part === MARK_START) depth++;
    else if (part === MARK_END) depth--;
    else return depth > 0 ? html`<mark>${part}</mark>` : part;
    return null;
  })}`;
}
const MARKS = new RegExp(`([${MARK_START}${MARK_END}])`);
