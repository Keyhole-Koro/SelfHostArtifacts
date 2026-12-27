import { bar } from "../../fronts/arranging.ts";
import type { Quote } from "../../render/messages.ts";
import type { Beside, DockPlace, Panes, Step } from "../../ui/frame.ts";
import { attributes, type Html, html, type Piece } from "../../ui/html.ts";
import { icon } from "../../ui/icons.ts";
import { form, newsCount, time, toast } from "../../ui/parts.ts";
import { addressAfter, justDone, wordsFound } from "../../ui/screen.ts";
import { FRAME_WORDS } from "../../ui/words.ts";
import { sameWords } from "../comments.ts";
import { PAGE_WORDS } from "../page-words.ts";
import { paperTemplate } from "../papers/template.ts";
import { shareActive } from "../share.ts";
import { whoSaved } from "../who.ts";
import { PIP_SCRIPT } from "./page-scripts.ts";
import { besideAddress, draftName, fillName, isRestricted, type PageShown, type Tab } from "./page-shown.ts";
import { comingCard, newCard } from "./page-talk.ts";
import { stage } from "./stage.ts";

/** What is drawn of a page wherever it is, in a project or in none. */
export interface PageView extends Required<Pick<Panes, "trail" | "tools" | "centre" | "opens" | "filled">> {
  panel: Beside | undefined;
  /** What a phone has at its lower edge for it. */
  acts: DockPlace[];
  /** It says that this is an older version. */
  bar: Html | undefined;
  toast: Piece;
}

/**
 * `src`: the address of its files, for this reader and for a while. `inner`: what the open part of the panel shows.
 * `card`: what is said about a passage, for the script to put at the passage (page-talk.ts).
 */
export function pageView(shown: PageShown, src: string, inner: Piece, card: Piece): PageView {
  const { page, beside, isLatest } = shown;
  const t = PAGE_WORDS[shown.screen.lang];
  return {
    trail: [...stepsAbove(shown), { label: page.title }],
    tools: tools(shown),
    acts: acts(shown),
    centre: opened(shown, src, card),
    filled: true,
    panel: beside.tab && panel(shown, beside.tab, inner),
    opens: { label: t.thisPage, href: besideAddress(shown, "about") },
    bar: isLatest ? undefined : oldBar(shown),
    toast: done(shown),
  };
}

/** The pages that it is under, from the top on. The front page of the project is above all of them. */
export const stepsAbove = ({ path, home }: Pick<PageShown, "path" | "home">): Step[] =>
  path
    .slice(1)
    .filter(({ id }) => id !== home)
    .reverse()
    .map(({ id, title }) => ({ label: title, href: `/a/${id}` }));

const saverOf = ({ authors, version, screen }: PageShown): string => {
  const author = authors.find((one) => one.version === version.version);
  return author ? whoSaved(author, screen) : "";
};

/** The passages with open comments. Threads on the same words share a mark, which counts the comments of all of them. */
function passages({ screen, open }: PageShown): Quote[] {
  const t = PAGE_WORDS[screen.lang];
  return open.flatMap((thread) => {
    const count = open.reduce((sum, one) => sum + (sameWords(one.quote, thread.quote) ? one.count : 0), 0);
    return thread.quote ? [{ id: thread.id, text: thread.quote, count, label: t.marked(count) }] : [];
  });
}

function opened(shown: PageShown, src: string, card: Piece): Html {
  const { screen, page, version, isLatest, may } = shown;
  const more = {
    "data-by": saverOf(shown),
    // They have just gone back to an older version, or saved one from where they were not waiting for it any more, and
    // see it at once.
    "data-asked": ["restored", "saved", "joined"].includes(justDone(screen)?.what ?? ""),
    // The fields of a Markdown page are filled in where it is read, by whoever may edit it.
    "data-fill": isLatest && version.entry.endsWith(".md") && may.change,
    "data-say": may.join,
    "data-quotes": JSON.stringify(passages(shown)),
    "data-find": wordsFound(screen),
    "data-engine": PIP_SCRIPT.url,
    // Under this name their browser keeps what they have filled in, when it could not be saved (script/filling.browser.ts).
    "data-fill-kept": isLatest && version.entry.endsWith(".md") && may.change && fillName(screen.viewer, page.id),
  };
  return html`${stage({ at: `/a/${page.id}`, page, version: version.version, src, more })}${paperTemplate(screen.lang)}${may.join && newCard(shown)}${comingCard(shown)}${card}`;
}

// --- The header, and the bar of a phone ---

const canEdit = ({ isLatest, may }: PageShown): boolean => isLatest && may.change;

function tools(shown: PageShown): Html {
  const { screen, page, version, editing, open, beside } = shown;
  const t = PAGE_WORDS[screen.lang];
  const sign = (says: string, to: "share" | "access" | "about") =>
    html`<a class="tool text sign" href="${besideAddress(shown, to)}">${says}</a>`;
  const isOpen = beside.tab === "comments";
  return html`${editing.length > 0 && html`<span class="sign">${t.editing(editing.join(", "))}</span>`}${
    shareActive(page) && sign(t.onTheWeb, "share")
  }${isRestricted(shown) && sign(t.limited, "access")}${version.allow_connect.length > 0 && sign(t.reachesOut, "about")}${
    canEdit(shown) &&
    html`<a class="tool text" href="/a/${page.id}/edit" data-begun="${draftName(screen.viewer, page.id)}">${icon("write", 20)}<span>${t.edit}</span></a>`
  }<a class="tool text" href="${besideAddress(shown, isOpen ? undefined : "comments")}" aria-expanded="${String(isOpen)}">${icon("chat", 20)}${t.comments}${newsCount(open.length)}</a>`;
}

function acts(shown: PageShown): DockPlace[] {
  const { screen, page, open } = shown;
  const t = PAGE_WORDS[screen.lang];
  const edit: DockPlace = {
    href: `/a/${page.id}/edit`,
    icon: "write",
    label: t.edit,
    data: { "data-begun": draftName(screen.viewer, page.id) },
  };
  return [
    { href: besideAddress(shown, "comments"), icon: "chat", label: t.comments, news: open.length },
    ...(canEdit(shown) ? [edit] : []),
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
    html`<p>${t.version(version.version)}<small>${author && html`${time(author.created_at, screen.clock)} · ${whoSaved(author, screen)}`}</small></p><div class="c"><a class="btn flat" href="${changes}">${t.changes}</a>${again}<a class="btn go" href="${latest}" data-swap>${t.showLatest}</a></div>`,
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
  // "moved.<the page that it was under>", "resolved.<the thread>"
  const act =
    (what === "moved" && !!about && may.change && undo("parent", { parent: about === "-" ? "" : about })) ||
    (what === "resolved" && !!about && may.join && undo(`comments/${about}/resolve`, { resolved: 0 }));
  return toast(typeof says === "string" ? says : says(about), act);
}
