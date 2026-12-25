import { bar } from "../../fronts/arranging.ts";
import { MOST_LEAVES } from "../../fronts/blocks/tree.ts";
import { SANDBOX_FLAGS } from "../../render/content.ts";
import { type Beside, type DockPlace, type Panes, pagesAddress, type Step } from "../../ui/frame.ts";
import { attributes, type Html, html, type Piece } from "../../ui/html.ts";
import { icon } from "../../ui/icons.ts";
import { form, more, newsCount, row, time, toast } from "../../ui/parts.ts";
import { addressAfter, justDone } from "../../ui/screen.ts";
import { FRAME_WORDS, KIND_WORDS } from "../../ui/words.ts";
import { PAGE_WORDS } from "../page-words.ts";
import { paperTemplate } from "../papers/template.ts";
import type { PageLook } from "../reading.ts";
import { shareActive } from "../share.ts";
import { childrenOf, type TreeRow } from "../tree.ts";
import { whoSaved } from "../who.ts";
import { PIP_SCRIPT } from "./page-scripts.ts";
import { besideAddress, isRestricted, type PageShown, type Tab } from "./page-shown.ts";

/** What is drawn of a page wherever it is, in a project or in none. */
export interface PageView extends Required<Pick<Panes, "trail" | "tools" | "centre" | "opens" | "filled">> {
  panel: Beside | undefined;
  /** What a phone has at its lower edge for it. */
  acts: DockPlace[];
  /** It says that this is an older version. */
  bar: Html | undefined;
  toast: Piece;
}

/** `src`: the address of its files, for this reader and for a while. `inner`: what the open part of the panel shows. */
export function pageView(shown: PageShown, src: string, inner: Piece): PageView {
  const { page, path, home, beside, isLatest } = shown;
  const t = PAGE_WORDS[shown.screen.lang];
  const above = path.slice(1).filter(({ id }) => id !== home);
  return {
    trail: [
      ...above.reverse().map(({ id, title }): Step => ({ label: title, href: `/a/${id}` })),
      { label: page.title },
    ],
    tools: tools(shown),
    acts: acts(shown),
    centre: stage(shown, src),
    filled: true,
    panel: beside.tab && panel(shown, beside.tab, inner),
    opens: { label: t.thisPage, href: besideAddress(shown, "about") },
    bar: isLatest ? undefined : oldBar(shown),
    toast: done(shown),
  };
}

const saverOf = ({ authors, version, screen }: PageShown): string => {
  const author = authors.find((one) => one.version === version.version);
  return author ? whoSaved(author, screen) : "";
};

/**
 * Where the script opens the page in a frame, which no answer of ours touches again. What the frame is for stands at its
 * place, so that the script notices when that changes, as when somebody else saves the page (pages/script/).
 */
function stage(shown: PageShown, src: string): Html {
  const { screen, page, version, isLatest, may, open } = shown;
  const isMarkdown = version.entry.endsWith(".md");
  const about = attributes({
    "data-own": true,
    "data-page": page.id,
    "data-title": page.title,
    "data-src": src,
    "data-version": version.version,
    "data-by": saverOf(shown),
    // They have just gone back to an older version, and see it at once.
    "data-asked": justDone(screen)?.what === "restored",
    // The fields of a Markdown page are filled in where it is read, by whoever may edit it.
    "data-fill": isLatest && isMarkdown && may.change,
    "data-say": may.join,
    "data-quotes": JSON.stringify(open.flatMap(({ id, quote }) => (quote ? [{ id, text: quote }] : []))),
    "data-sandbox": SANDBOX_FLAGS,
    "data-engine": PIP_SCRIPT.url,
  });
  const frame = html`<iframe src="${src}" sandbox="${SANDBOX_FLAGS}" title="${page.title}"></iframe>`;
  return html`<div class="stage"${about}></div><noscript>${frame}</noscript>${paperTemplate(screen.lang)}`;
}

// --- The header, and the bar of a phone ---

const canEdit = ({ version, isLatest, may }: PageShown): boolean =>
  isLatest && may.change && version.entry.endsWith(".md");

function tools(shown: PageShown): Html {
  const { screen, page, editing, open, beside } = shown;
  const t = PAGE_WORDS[screen.lang];
  const sign = (says: string, to: "share" | "access") =>
    html`<a class="tool text sign" href="${besideAddress(shown, to)}">${says}</a>`;
  const isOpen = beside.tab === "comments";
  return html`${editing.length > 0 && html`<span class="sign">${t.editing(editing.join(", "))}</span>`}${
    shareActive(page) && sign(t.onTheWeb, "share")
  }${isRestricted(shown) && sign(t.limited, "access")}${
    canEdit(shown) && html`<a class="tool text" href="/a/${page.id}/edit">${icon("write", 20)}${t.edit}</a>`
  }<a class="tool text" href="${besideAddress(shown, isOpen ? undefined : "comments")}" aria-expanded="${String(isOpen)}">${icon("chat", 20)}${t.comments}${newsCount(open.length)}</a>`;
}

function acts(shown: PageShown): DockPlace[] {
  const { screen, page, open } = shown;
  const t = PAGE_WORDS[screen.lang];
  return [
    { href: besideAddress(shown, "comments"), icon: "chat", label: t.comments, news: open.length },
    ...(canEdit(shown) ? [{ href: `/a/${page.id}/edit`, icon: "write" as const, label: t.edit }] : []),
    { href: besideAddress(shown, "about"), icon: "dots", label: t.thisPage },
  ];
}

/** That this is not how the page is now, with the way to that, and the one to have it like this again. */
function oldBar(shown: PageShown): Html {
  const { screen, page, version, authors, may, beside } = shown;
  const t = PAGE_WORDS[screen.lang];
  const author = authors.find((one) => one.version === version.version);
  const latest = `/a/${page.id}${beside.tab ? `?${beside.tab}=1` : ""}`;
  const changes = `/a/${page.id}/diff?from=${version.version}&to=${page.current_version}`;
  const again =
    may.change &&
    form(
      screen,
      `/a/${page.id}/versions`,
      {
        version: version.version,
        back: addressAfter({ ...screen, url: new URL(latest, screen.url) }, "restored", version.version),
      },
      html`<button class="btn flat">${t.bringBack}</button>`,
    );
  return bar(
    t.version(version.version),
    html`<p>${t.version(version.version)}<small>${author && html`${time(author.created_at, screen.clock)} · ${whoSaved(author, screen)}`}</small></p><div class="c"><a class="btn flat" href="${changes}">${t.changes}</a>${again}<a class="btn go" href="${latest}">${t.showLatest}</a></div>`,
  );
}

// --- Beside it ---

function panel(shown: PageShown, open: Tab, inner: Piece): Beside {
  const { screen, open: threads, page } = shown;
  const t = PAGE_WORDS[screen.lang];
  const close = besideAddress(shown);
  const tab = (name: Tab, n: number) =>
    html`<a href="${besideAddress(shown, name)}"${attributes({ "aria-current": name === open && "true" })}>${t[name]}${n > 0 && html`<span class="n">${n}</span>`}</a>`;
  return {
    label: t.thisPage,
    close,
    // Beside papers, which are other pages, it says which one it is about (pages/page.css).
    inner: html`<header><h2>${t.thisPage}<small>${page.title}</small></h2><a class="tool" href="${close}" data-close aria-label="${t.close}">${icon("close")}</a></header>
<nav class="seg" aria-label="${t.thisPage}">${tab("comments", threads.length)}${tab("about", 0)}${tab("versions", page.current_version)}</nav>
<div class="body" data-key="${open}">${inner}</div>`,
  };
}

/** The pages of a project along the way down to this one, with its neighbours and what is below it. */
export function branch({ page, path }: PageLook, tree: TreeRow[], lang: PageShown["screen"]["lang"]): Piece {
  const children = childrenOf(tree);
  const onTheWay = new Set(path.map(({ id }) => id));
  const rows = (parent: string | null, depth: number): Html[] =>
    (children.get(parent) ?? []).flatMap(({ id, title }) => [
      row({
        href: `/a/${id}`,
        title,
        sign: html`<span class="ic">${icon("page", 18)}</span>`,
        depth,
        current: id === page.id,
      }),
      ...(onTheWay.has(id) ? rows(id, depth + 1) : []),
    ]);
  const all = rows(null, 0);
  const t = KIND_WORDS[lang];
  return (
    all.length > 1 &&
    html`<nav class="branch" data-block="branch" aria-label="${t.pages}"><div class="rows">${all.slice(0, MOST_LEAVES)}</div>${
      all.length > MOST_LEAVES && more(pagesAddress(page.project), t.nPages(tree.length))
    }</nav>`
  );
}

// --- What was just done ---

function done({ screen, page, may }: PageShown): Piece {
  const { what = "", about = "" } = justDone(screen) ?? {};
  const t = PAGE_WORDS[screen.lang].did;
  if (!Object.hasOwn(t, what)) return null;
  const says = t[what as keyof typeof t];
  const undo = (deed: string, values: Record<string, string | number>) =>
    form(
      screen,
      `/a/${page.id}/${deed}`,
      { ...values, back: addressAfter(screen, "undone") },
      html`<button>${FRAME_WORDS[screen.lang].undo}</button>`,
    );
  // "moved.<the page that it was under>", "settled.<the thread>"
  const act =
    (what === "moved" && !!about && may.change && undo("parent", { parent: about === "-" ? "" : about })) ||
    (what === "settled" && !!about && may.join && undo(`comments/${about}/resolve`, { resolved: 0 }));
  return toast(typeof says === "string" ? says : says(about), act);
}
