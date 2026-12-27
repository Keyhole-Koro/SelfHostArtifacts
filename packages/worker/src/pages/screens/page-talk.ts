import type { Actor } from "../../core/work.ts";
import { DRAFT } from "../../render/messages.ts";
import { answersIn, comment, onlyLooks, replyIn, sureRow, ways } from "../../ui/comment.ts";
import { message } from "../../ui/forms.ts";
import { attributes, type Html, html, type Piece } from "../../ui/html.ts";
import { icon } from "../../ui/icons.ts";
import { form, title } from "../../ui/parts.ts";
import { addressAfter, addressWith, type Screen } from "../../ui/screen.ts";
import {
  type ListedComment,
  MAX_COMMENT_CHARS,
  MAX_QUOTE_CHARS,
  mayDelete,
  maySettle,
  type Thread,
} from "../comments.ts";
import { PAGE_WORDS } from "../page-words.ts";
import { PAGE_SCRIPT_WORDS } from "../script/words.ts";
import { whoSaid } from "../who.ts";
import { besideWords, type PageShown } from "./page-shown.ts";

export interface TalkShown extends PageShown {
  actor: Actor;
  /** Makes HTML of a comment. */
  render(markdown: string): Html;
}

/** The names that the script offers behind an "@", for whoever may write: those of the others. */
const names = ({ people, may, screen }: PageShown): Piece => {
  const others = people.filter(({ id }) => id !== screen.viewer.userId);
  return attributes({ "data-names": may.join && JSON.stringify(others.map(({ id, name }) => [id, name])) });
};

const isSettled = ({ first }: Thread): boolean => first.resolved_at !== null;
/** A thread has a place in the page: it is about a passage, and waits to be settled. */
const hasPlace = (thread: Thread): boolean => !!thread.first.quote && !isSettled(thread);

/**
 * What people and agents say about a page: the field for more of it, the threads, and those that are settled. The newest
 * thread comes first: what somebody has just sent stands right under the field.
 */
export function drawTalk(shown: TalkShown, all: readonly Thread[]): Html {
  const { screen, may } = shown;
  const t = PAGE_WORDS[screen.lang];
  const threads = all.toReversed();
  const open = threads.filter((thread) => !isSettled(thread));
  const settled = threads.filter(isSettled);
  return html`<div class="talk"${names(shown)}>${may.join ? begin(shown) : onlyLooks(screen)}${open.map((thread) =>
    drawThread(shown, thread),
  )}${!threads.length && html`<p class="empty">${title(t.noComments)}</p>`}${
    settled.length > 0 &&
    html`<details class="fold" data-key="settled"><summary>${t.settled(settled.length)}${icon("down", 16)}</summary>${settled.map((thread) => drawThread(shown, thread))}</details>`
  }</div>`;
}

/** The name under which a browser keeps what somebody has begun to say about the page as a whole. */
const aboutPage = ({ id }: PageShown["page"]): string => `page:${id}`;

interface Field {
  says: string;
  draft: string;
  orElse?: string;
  id?: string;
}

const write = ({ lang }: Screen, field: Field): Html =>
  message({ name: "body", max: MAX_COMMENT_CHARS, send: PAGE_WORDS[lang].send, ...field });

/** Begins a thread about the page. One about a passage begins at the passage (`newCard`). */
function begin({ screen, page }: PageShown): Html {
  const t = PAGE_WORDS[screen.lang];
  return form(
    screen,
    `/a/${page.id}/comments`,
    { back: addressWith(screen.url, {}), mentions: "" },
    html`${write(screen, { says: t.write, draft: aboutPage(page), id: "say" })}<p class="hint">${title(t.writeHint)}</p>`,
  );
}

/** The address of this screen with the card of a thread on it, in which an `answer` may be meant, or with none. */
const withCard = ({ url }: Screen, thread: string | null, answer: string | null = null): string =>
  addressWith(url, { thread, answer });

/**
 * The card: its place in the page is the script's (script/card.browser.ts), and on a phone it is a sheet, which is
 * pulled higher for a long thread (`lifts`, ui/frame/pulled.browser.ts).
 */
const card = (shown: PageShown, id: string, label: string, inner: Piece): Html => {
  const { screen } = shown;
  const t = PAGE_WORDS[screen.lang];
  return html`<section class="remark sheet lifts" role="dialog" data-card="${id}" aria-label="${label}"${names(shown)}><a class="grab" href="${withCard(screen, null)}" aria-label="${t.close}"></a>${inner}</section>`;
};
const closes = ({ screen }: PageShown): Html =>
  html`<a class="tool" href="${withCard(screen, null)}" data-close aria-label="${PAGE_WORDS[screen.lang].close}">${icon("close")}</a>`;

/**
 * What is said about a passage, in a card that floats at the passage. `threads` are all that are about the same words,
 * and the address names the first of them. One alone has the field for an answer open, and the button that settles it
 * at the top; several are drawn as beside the page. The passage is not repeated: it is right there.
 */
export function drawCard(shown: TalkShown, named: string, threads: readonly Thread[]): Html {
  const { screen, may } = shown;
  const meant = screen.url.searchParams.get("answer");
  const t = PAGE_WORDS[screen.lang];
  const count = threads.reduce((sum, { replies }) => sum + 1 + replies.length, 0);
  const only = threads.length === 1 ? threads[0] : undefined;
  /** What the address names once a thread is gone from the card. */
  const after = ({ first }: Thread) => threads.find((other) => other.first.id !== first.id)?.first.id ?? null;
  const end = only ? may.join && reply(shown, only.first) : null;
  return card(
    shown,
    named,
    t.onPassage,
    html`<header><h2>${PAGE_SCRIPT_WORDS[screen.lang].comments(count)}</h2>${only && settle(shown, only, after(only))}${closes(shown)}</header><div class="said">${threads.map(
      (thread) => drawThread(shown, thread, { alone: !!only, after: after(thread), meant }),
    )}</div>${(end || !may.join) && html`<footer>${end || onlyLooks(screen)}</footer>`}`,
  );
}

/**
 * What the script takes when somebody comments on what they have selected in the page (script/card.browser.ts): a card
 * with the field. The script puts the passage into it, and where to come back to.
 */
export function newCard(shown: PageShown): Html {
  const { screen, page } = shown;
  const t = PAGE_WORDS[screen.lang];
  const field = form(
    screen,
    `/a/${page.id}/comments`,
    { back: "", quote: "", mentions: "" },
    write(screen, { says: t.writeHere, draft: `${aboutPage(page)}:passage` }),
  );
  // The script shows the line when more was selected than a passage can be.
  const cut = html`<p class="soft cut" hidden>${title(t.cutPassage(MAX_QUOTE_CHARS))}</p>`;
  const inner = html`<header><h2>${t.newComment}</h2>${closes(shown)}</header><footer>${cut}${field}</footer>`;
  return html`<template data-new-card>${card(shown, DRAFT, t.newComment, inner)}</template>`;
}

/**
 * What the script puts at a passage as soon as it is pressed, until the server has drawn the card: its top line, in
 * which the script says how many comments there are, and the room of the thread.
 */
export function comingCard(shown: PageShown): Html {
  const inner = html`<header><h2></h2>${closes(shown)}</header><div class="said" aria-busy="true"></div>`;
  return html`<template data-coming-card>${card(shown, "", PAGE_WORDS[shown.screen.lang].onPassage, inner)}</template>`;
}

/** In a card: whether the thread is alone there, what the address names when it is gone, and the answer that it means. */
interface InCard {
  alone: boolean;
  after: string | null;
  meant: string | null;
}

function settle(shown: TalkShown, { first }: Thread, after?: string | null): Piece {
  const { screen, page, may, actor } = shown;
  const t = PAGE_WORDS[screen.lang];
  const isSettled = first.resolved_at !== null;
  // A thread that is settled has no card any more.
  const changes = after === undefined ? {} : { thread: after, answer: null };
  const back = addressAfter(screen, isSettled ? "reopened" : "resolved", first.id, changes);
  return (
    may.join &&
    maySettle(actor, first, may.change) &&
    form(
      screen,
      `/a/${page.id}/comments/${first.id}/resolve`,
      { resolved: isSettled ? 0 : 1, back },
      html`<button class="tool text">${icon(isSettled ? "back" : "check", 18)}${isSettled ? t.reopen : t.settle}</button>`,
    )
  );
}

function drawThread(shown: TalkShown, thread: Thread, inCard?: InCard): Html {
  const { first, replies } = thread;
  const settles = !inCard?.alone && settle(shown, thread, inCard?.after);
  return draw(shown, thread, first, inCard, [
    answersIn(replies.map((one) => draw(shown, thread, one, inCard))),
    !inCard?.alone && shown.may.join && replyIn(PAGE_WORDS[shown.screen.lang].reply, reply(shown, first)),
    settles && html`<div class="thread-end">${settles}</div>`,
  ]);
}

function reply({ screen, page }: PageShown, first: ListedComment): Html {
  const t = PAGE_WORDS[screen.lang];
  const isOwn = first.author_user === screen.viewer.userId;
  return form(
    screen,
    `/a/${page.id}/comments`,
    { back: addressWith(screen.url, {}), reply_to: first.id, mentions: "" },
    write(screen, {
      says: isOwn ? t.addTo : t.replyTo(whoSaid(first, screen)),
      draft: `${aboutPage(page)}:${first.id}`,
      // When the thread is gone meanwhile, what was written is for the page.
      orElse: aboutPage(page),
    }),
  );
}

/** One comment of a thread, with what stands `under` it. */
function draw(shown: TalkShown, thread: Thread, one: ListedComment, inCard?: InCard, under?: Piece): Html {
  const { screen, page, may, actor, render } = shown;
  const t = PAGE_WORDS[screen.lang];
  const who = whoSaid(one, screen);
  // The script shows the passage in the page.
  const quote =
    !inCard &&
    one.quote &&
    html`<button type="button" class="passage" data-passage="${one.id}" title="${t.showQuote}"><span><q>${one.quote}</q></span></button>`;
  // With the first comment of a thread in a card, the thread goes from the card.
  const gone = inCard && !one.reply_to ? { thread: inCard.after, answer: null } : {};
  const remove =
    may.join &&
    mayDelete(actor, one) &&
    sureRow(screen, {
      does: t.remove,
      says: one.reply_to ? t.removes : t.removesThread,
      action: `/a/${page.id}/comments/${one.id}/delete`,
      values: { back: addressAfter(screen, "removed", "", gone) },
    });
  return comment(screen, {
    id: one.id,
    who,
    at: one.created_at,
    // What is said about a passage is read at the passage: an answer in the card of its thread, where it is meant.
    link: hasPlace(thread) ? withCard(screen, thread.first.id, one.reply_to && one.id) : undefined,
    // On a phone all comments are a sheet over the page: it gives way to the card, which would come up under it.
    alone:
      hasPlace(thread) && !inCard
        ? addressWith(screen.url, { ...besideWords(), thread: thread.first.id, answer: one.reply_to && one.id })
        : undefined,
    apart: !!inCard,
    meant: !!inCard && inCard.meant === one.id,
    // What was said about an older version need not be true of this one any more.
    also: [!one.reply_to && one.version !== page.current_version && t.onVersion(one.version)],
    ways: remove && ways(t.ways(who), remove),
    text: html`${quote}<div class="md">${render(one.body)}</div>`,
    under,
  });
}
