import { Hono } from "hono";
import { signedIn } from "../../accounts/session.ts";
import type { AppEnv } from "../../core/app.ts";
import { semanticEnv } from "../../core/env.ts";
import type { Work } from "../../core/work.ts";
import { type IssueHit, searchIssues } from "../../issues/search.ts";
import { plainText } from "../../render/markdown.ts";
import { siteScreen } from "../../site/screen.ts";
import type { RailProject } from "../../ui/frame.ts";
import { type Html, html, type Piece } from "../../ui/html.ts";
import { projectSign } from "../../ui/looks.ts";
import { findField, more, row, time, title } from "../../ui/parts.ts";
import type { Screen } from "../../ui/screen.ts";
import { FRAME_WORDS, KIND_WORDS } from "../../ui/words.ts";
import { type HybridHit, MARK_END, MARK_START, search, splitLabels } from "../search.ts";
import { SEARCH_WORDS } from "../search-words.ts";
import { type OpenedPage, openedQuery } from "../visits.ts";

export const searchScreen = new Hono<AppEnv>();

const [PAGES, ISSUES, OPENED] = [100, 8, 12];

/** Finds pages and issues, in all that whoever looks may see. Before that, it has the pages that they opened last. */
searchScreen.get("/search", signedIn, async (c) => {
  const { work } = c.var;
  const words = (c.req.query("q") ?? "").trim().slice(0, 200);
  const found = words ? await find(work, semanticEnv(c.env), words) : undefined;
  const queries = found ? [] : [openedQuery(work, OPENED)];
  return siteScreen<OpenedPage[]>(c, queries, ([opened = []], screen, projects) => {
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

async function find(work: Work, env: ReturnType<typeof semanticEnv>, words: string): Promise<Found> {
  // Issues have labels of their own: one looks for those in their list.
  const isForPages = splitLabels(words).labels.length > 0;
  const [pages, issues] = await Promise.all([
    search(env, work.actor, words, PAGES),
    isForPages ? [] : searchIssues(work, words, ISSUES + 1),
  ]);
  return { pages, issues };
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
      href: `/a/${page.id}`,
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
