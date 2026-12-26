import type { Actor } from "../../core/work.ts";
import { answersIn, comment, onlyLooks, replyIn, sureRow, ways } from "../../ui/comment.ts";
import { attributes, type Html, html, type Piece } from "../../ui/html.ts";
import { icon } from "../../ui/icons.ts";
import { form, title } from "../../ui/parts.ts";
import { addressAfter, addressWith } from "../../ui/screen.ts";
import { type ListedComment, MAX_COMMENT_CHARS, mayDelete, maySettle, type Thread } from "../comments.ts";
import { PAGE_WORDS } from "../page-words.ts";
import type { PageTalk } from "../reading.ts";
import { whoSaid } from "../who.ts";
import type { PageShown } from "./page-shown.ts";

export interface TalkShown extends PageShown {
  talk: PageTalk;
  actor: Actor;
  /** Makes HTML of a comment. */
  render(markdown: string): Html;
}

/** What people and agents say about a page: the field for more of it, the threads, and those that are settled. */
export function drawTalk(shown: TalkShown): Html {
  const { screen, talk, may } = shown;
  const t = PAGE_WORDS[screen.lang];
  const isSettled = ({ first }: Thread) => first.resolved_at !== null;
  const open = talk.threads.filter((thread) => !isSettled(thread));
  const settled = talk.threads.filter(isSettled);
  // The script offers these names behind an "@".
  const names = may.join && JSON.stringify(talk.people.map(({ id, name }) => [id, name]));
  return html`<div class="talk"${attributes({ "data-names": names })}>${may.join ? begin(shown) : onlyLooks(screen)}${open.map(
    (thread) => drawThread(shown, thread),
  )}${!talk.threads.length && html`<p class="empty">${title(t.noComments)}</p>`}${
    settled.length > 0 &&
    html`<details class="fold" data-key="settled"><summary>${t.settled(settled.length)}${icon("down", 16)}</summary>${settled.map((thread) => drawThread(shown, thread))}</details>`
  }</div>`;
}

/** A field that grows, with a round button in its corner. */
const write = (says: string, send: string, draft: string, more: Parameters<typeof attributes>[0] = {}): Html =>
  html`<div class="write tall"><textarea${attributes({
    name: "body",
    required: true,
    maxlength: MAX_COMMENT_CHARS,
    rows: 2,
    "data-draft": draft,
    "aria-label": says,
    placeholder: says,
    ...more,
  })}></textarea><button class="btn go" aria-label="${send}">${icon("send", 20)}</button></div>`;

/** Begins a thread: about the page, or about a passage of it, which the script puts above the field (script/passages). */
function begin({ screen, page }: PageShown): Html {
  const t = PAGE_WORDS[screen.lang];
  const quoting = html`<template data-quote><q></q><input type="hidden" name="quote"><button type="button" class="tool" aria-label="${t.noQuote}">${icon("close", 18)}</button></template><div class="quoting" data-own data-quoting></div>`;
  return html`${form(
    screen,
    `/a/${page.id}/comments`,
    { back: addressWith(screen.url, {}), mentions: "" },
    html`${quoting}${write(t.write, t.send, `page:${page.id}`, { id: "say" })}<p class="hint">${title(t.writeHint)}</p>`,
  )}`;
}

function drawThread(shown: TalkShown, { first, replies }: Thread): Html {
  const { screen, page, may, actor } = shown;
  const t = PAGE_WORDS[screen.lang];
  const isSettled = first.resolved_at !== null;
  const action = `/a/${page.id}/comments/${first.id}/resolve`;
  const back = addressAfter(screen, isSettled ? "reopened" : "resolved", first.id);
  const settle =
    may.join &&
    maySettle(actor, first, may.change) &&
    form(
      screen,
      action,
      { resolved: isSettled ? 0 : 1, back },
      html`<button class="tool text">${icon(isSettled ? "back" : "check", 18)}${isSettled ? t.reopen : t.settle}</button>`,
    );
  return draw(shown, first, [
    answersIn(replies.map((reply) => draw(shown, reply))),
    may.join && reply(shown, first),
    settle && html`<div class="thread-end">${settle}</div>`,
  ]);
}

function reply({ screen, page }: PageShown, first: ListedComment): Html {
  const t = PAGE_WORDS[screen.lang];
  return replyIn(
    t.reply,
    form(
      screen,
      `/a/${page.id}/comments`,
      { back: addressWith(screen.url, {}), reply_to: first.id, mentions: "" },
      write(t.replyTo(whoSaid(first, screen)), t.send, `page:${page.id}:${first.id}`),
    ),
  );
}

/** One comment, with what stands `under` it. */
function draw({ screen, page, may, actor, render }: TalkShown, one: ListedComment, under?: Piece): Html {
  const t = PAGE_WORDS[screen.lang];
  const who = whoSaid(one, screen);
  // The script shows the passage in the page.
  const quote =
    one.quote &&
    html`<button type="button" class="passage" data-passage="${one.id}" title="${t.showQuote}"><q>${one.quote}</q></button>`;
  const remove =
    may.join &&
    mayDelete(actor, one) &&
    sureRow(screen, {
      does: t.remove,
      says: one.reply_to ? t.removes : t.removesThread,
      action: `/a/${page.id}/comments/${one.id}/delete`,
      values: { back: addressAfter(screen, "removed") },
    });
  return comment(screen, {
    id: one.id,
    who,
    at: one.created_at,
    // What was said about an older version need not be true of this one any more.
    also: [!one.reply_to && one.version !== page.current_version && t.onVersion(one.version)],
    ways: remove && ways(t.ways(who), remove),
    text: html`${quote}<div class="md">${render(one.body)}</div>`,
    under,
  });
}
