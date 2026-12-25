import { answersIn, comment, replyIn, sureRow, ways } from "../../ui/comment.ts";
import { attributes, type Html, html, type Piece } from "../../ui/html.ts";
import { icon } from "../../ui/icons.ts";
import { inLanguages } from "../../ui/lang.ts";
import { form, time, title } from "../../ui/parts.ts";
import type { CommentBy } from "../detail.ts";
import type { HistoryRow } from "../history.ts";
import { shortAddress, whoActed, whoWrote } from "../pieces.ts";
import { choicesOf } from "../rows.ts";
import { type Detail, happened, type Naming, together } from "./happened.ts";
import { ISSUE_WORDS } from "./issue-words.ts";
import type { Shown } from "./shown.ts";
import { writer } from "./writer.ts";

/** More changes in a row than this fold, but for the last two. */
const RUN = 5;

/**
 * What was said about an issue and what happened to it, in the order of time. An answer stands under what it answers.
 * What waits for the owner is no concern of others: they read a question like any comment.
 */
export function talk(shown: Shown): Html | undefined {
  const { comments, history, isOwner, screen } = shown;
  const ids = new Set(comments.map(({ id }) => id));
  const threads = comments.filter(({ reply_to }) => !reply_to || !ids.has(reply_to));
  // Its head says who made it, and its facts with what.
  const begun = history.find(({ kind }) => kind === "created")?.at;
  const events = history.filter(
    ({ kind, at }) => at !== begun && (isOwner || (kind !== "waiting" && kind !== "settled")),
  );
  const all = [
    ...atOnce(events).map((those) => ({ at: those[0]!.at, those })),
    ...threads.map((comment) => ({ at: comment.created_at, comment })),
  ].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));

  const drawn: Piece[] = [];
  let run: Html[] = [];
  const endRun = () => {
    const folded = run.length > RUN ? run.splice(0, run.length - 2) : [];
    if (folded.length)
      drawn.push(
        html`<details class="fold"><summary>${ISSUE_WORDS[screen.lang].changes(folded.length)}${icon("down", 16)}</summary>${folded}</details>`,
      );
    drawn.push(...run);
    run = [];
  };
  for (const one of all) {
    if ("those" in one) run.push(line(shown, one.those));
    else {
      endRun();
      drawn.push(thread(shown, one.comment));
    }
  }
  endRun();
  return drawn.length > 0 ? html`<div class="talk">${drawn}</div>` : undefined;
}

/** What one did at the same moment is one line. */
function atOnce(history: readonly HistoryRow[]): HistoryRow[][] {
  const lines: HistoryRow[][] = [];
  for (const event of history) {
    const last = lines.at(-1)?.[0];
    const isSame =
      last?.at === event.at &&
      last.actor_name === event.actor_name &&
      last.actor_user === event.actor_user &&
      last.actor_device === event.actor_device;
    if (isSame) lines.at(-1)!.push(event);
    else lines.push([event]);
  }
  return lines;
}

function line(shown: Shown, those: readonly HistoryRow[]): Html {
  const { screen, key } = shown;
  const { lang } = screen;
  const [first] = those;
  const all = those.map((event) => ({ ...event, detail: JSON.parse(event.detail ?? "{}") as Detail }));
  // What GitHub tells is by who did it there, whichever way the news came.
  const isNews = all.some(({ kind, detail }) => kind === "pull" || kind === "commit" || detail["by"] !== undefined);
  const who = isNews ? first!.actor_name : whoActed(first!, screen);
  const naming = namingFor(shown);
  const did = all.map(({ id, kind, detail }) => {
    const says = happened(kind, detail, naming, lang);
    if (kind !== "body") return says;
    return [says, " ", html`<a href="/issues/${key}/was/${id}">${ISSUE_WORDS[lang].before}</a>`];
  });
  return html`<p class="event" data-key="${first!.id}"><span>${together(who, did, lang)}</span> ${time(first!.at, screen.clock)}</p>`;
}

const SOMETHING = inLanguages({
  en: { issue: "another issue", page: "a page" },
  ja: { issue: "別の課題", page: "別のページ" },
});

/** Leads to what the history names, as far as the reader may know of it. */
function namingFor({ screen, titles, isOwner, row }: Shown): Naming {
  const words = SOMETHING[screen.lang];
  const pages = `${screen.url.origin}/a/`;
  return (target, called) => {
    const tracker = /^([A-Z][A-Z0-9]*)-\d+$/.exec(target)?.[1];
    if (tracker) {
      const issue = titles.issue(target);
      if (issue) return html`<a href="/issues/${target}" title="${issue.title}">${target}</a>`;
      return tracker === row.tracker_key ? target : words.issue;
    }
    if (target.startsWith(pages)) {
      const id = target.slice(pages.length);
      const page = titles.page(id);
      if (page !== undefined) return html`<a href="/a/${id}">${page}</a>`;
      return isOwner && called ? `“${called}”` : words.page;
    }
    const short = shortAddress(target);
    if (!/^https?:\/\//i.test(target)) return short;
    const says = /\/(?:pull|commit)\//.test(target) ? short : called || short;
    return html`<a href="${target}" target="_blank" rel="noopener noreferrer"${attributes({ title: called !== says && called })}>${says}</a>`;
  };
}

function thread(shown: Shown, comment: CommentBy): Html {
  const answers = shown.comments.filter(({ reply_to }) => reply_to === comment.id);
  const under = answersIn(answers.map((answer) => said(shown, answer)));
  return said(shown, comment, [under, shown.mayWrite && reply(shown, comment)]);
}

function reply(shown: Shown, comment: CommentBy): Html {
  const { screen, key, row } = shown;
  const t = ISSUE_WORDS[screen.lang];
  const field = writer(screen, {
    label: t.replyTo(whoWrote(comment, screen)),
    says: t.reply,
    project: row.project,
    draft: `reply:${comment.id}`,
    more: { required: true, rows: 2 },
    ends: html`<button type="reset" class="btn flat">${t.cancel}</button><button class="btn go">${t.reply}</button>`,
  });
  return replyIn(t.reply, form(screen, `/issues/${key}/comments`, { reply_to: comment.id }, field));
}

/** One comment, with what stands `under` it. */
function said(shown: Shown, one: CommentBy, under?: Piece): Html {
  const { screen, isOwner } = shown;
  const t = ISSUE_WORDS[screen.lang];
  const { id, asks, answers, settled_at, author_user, device_name, created_at, edited_at } = one;
  const waits = asks === 1 && !settled_at && isOwner;
  return comment(screen, {
    id,
    who: whoWrote(one, screen),
    at: created_at,
    tag: asks === 1 ? t.question : answers === 1 && t.decided,
    also: [author_user && device_name && t.via(device_name), edited_at && t.edited],
    ways: waysWith(shown, one),
    text: waits ? html`<p class="soft"><a href="#ask">${title(t.askedAbove)}</a></p>` : text(shown, one),
    under,
  });
}

/** What it says; or a field with it, for whoever is changing it. */
function text(shown: Shown, comment: CommentBy): Html {
  const { screen, key, row, render, comments, editing } = shown;
  const t = ISSUE_WORDS[screen.lang];
  const { id, body } = comment;
  if (editing === id && mayEdit(shown, comment))
    return form(
      screen,
      `/issues/${key}/comments/${id}`,
      {},
      writer(screen, {
        label: t.comment,
        value: body,
        project: row.project,
        draft: `edit:${id}`,
        more: { required: true, autofocus: true },
        ends: html`<a class="btn flat" href="/issues/${key}" data-give-up>${t.cancel}</a><button class="btn go">${t.save}</button>`,
      }),
    );
  const choices = choicesOf(comment);
  const answer = comments.find(({ reply_to, answers }) => answers === 1 && reply_to === id)?.body;
  const isTaken = (choice: string) => answer === choice || !!answer?.startsWith(`${choice}\n\n`);
  return html`<div class="md">${render(body)}</div>${
    choices.length > 0 &&
    html`<ul class="offered">${choices.map(
      (choice) =>
        html`<li${attributes({ class: isTaken(choice) && "taken" })}>${isTaken(choice) && icon("check", 16)}${title(choice)}${isTaken(choice) && html`<span class="unseen"> (${t.taken})</span>`}</li>`,
    )}</ul>`
  }`;
}

const isOwn = ({ screen }: Shown, { author_user }: CommentBy): boolean => author_user === screen.viewer.userId;
/** A question that is answered stays as it was asked. */
const mayEdit = (shown: Shown, comment: CommentBy): boolean =>
  shown.mayWrite && isOwn(shown, comment) && !(comment.asks === 1 && comment.settled_at);

/** What can be done with it. */
function waysWith(shown: Shown, one: CommentBy): Piece {
  const { screen, key, mayWrite, isOwner } = shown;
  const t = ISSUE_WORDS[screen.lang];
  if (!mayWrite || !(isOwner || isOwn(shown, one))) return null;
  // The owner's answer: without it the question waits again.
  const isAnswer = one.answers === 1;
  const edit =
    mayEdit(shown, one) &&
    html`<a class="row" href="/issues/${key}?edit=${one.id}">${icon("write", 18)}<span class="t">${t.edit}</span></a>`;
  const remove = sureRow(screen, {
    does: isAnswer ? t.takeBack : t.deleteComment,
    sign: isAnswer ? "back" : "bin",
    says: isAnswer ? t.takesBack : t.deletes,
    action: `/issues/${key}/comments/${one.id}/delete`,
  });
  return ways(t.ways(whoWrote(one, screen)), [edit, remove]);
}
