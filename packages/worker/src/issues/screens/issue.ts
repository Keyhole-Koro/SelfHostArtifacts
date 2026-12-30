import { isClosed } from "@codesk/shared";
import { Hono } from "hono";
import { mayChangeQuery } from "../../access/access.ts";
import { signedIn } from "../../accounts/session.ts";
import type { AppEnv } from "../../core/app.ts";
import type { SomeAnswers } from "../../core/sql.ts";
import { around } from "../../fronts/around.ts";
import { inside } from "../../fronts/inside.ts";
import { renderMarkdown } from "../../render/markdown.ts";
import { onlyLooks } from "../../ui/comment.ts";
import { projectAddress } from "../../ui/frame.ts";
import { attributes, type Html, html, type Piece, raw } from "../../ui/html.ts";
import { icon } from "../../ui/icons.ts";
import { bar, form, more, row, stateSign, time, title, toast } from "../../ui/parts.ts";
import { addressAfter, justDone } from "../../ui/screen.ts";
import { FRAME_WORDS, KIND_WORDS } from "../../ui/words.ts";
import { answers } from "../asked.ts";
import { type WholeIssue, wholeIssue } from "../detail.ts";
import { labelsInUse, type UsedLabel } from "../labels.ts";
import { type MilestoneName, milestonesToChoose } from "../milestones.ts";
import { stands, whoWrote } from "../pieces.ts";
import { pageNamed } from "../refs.ts";
import { reviewPart } from "../review-part.ts";
import { type Taker, takersQuery } from "../reviewed.ts";
import { keyOf } from "../rows.ts";
import { type NamedIssue, type NamedPage, titleQueries, titlesFrom } from "../titles.ts";
import { type DeckRow, decksQuery } from "../work.ts";
import { facts, isLinkKind, OPTIONS } from "./facts.ts";
import { ISSUE_WORDS } from "./issue-words.ts";
import { KEY, theIssue } from "./request.ts";
import type { Shown } from "./shown.ts";
import { talk } from "./talk.ts";
import { ISSUE_SCRIPT, writer } from "./writer.ts";

export const issueScreen = new Hono<AppEnv>();

issueScreen.get(KEY, signedIn, async (c) => {
  const { work, viewer } = c.var;
  const issue = await theIssue(c);
  if (!issue) return c.notFound();
  const key = keyOf(issue);
  if (c.req.param("key") !== key) return c.redirect(`/issues/${key}${new URL(c.req.url).search}`, 302);
  const [it, whole] = await Promise.all([around(c, issue.project), wholeIssue(work, issue)]);
  if (it instanceof Response) return it;

  const { screen } = it;
  const { lang } = screen;
  const { origins } = work.config;
  const mayWrite = viewer.sessionKind === "full";
  const isOwner = viewer.role === "root";
  const editing = c.req.query("edit");
  const draw = ([may, milestones = [], labels = [], decks = [], takers = [], issues, pages]: SomeAnswers<Rows>) => {
    const titles = titlesFrom(issues, pages);
    const shown: Shown = {
      ...whole,
      screen,
      row: issue,
      key,
      titles,
      render: (markdown, boxes = false) => raw(renderMarkdown(markdown, { origins, ...titles, boxes })),
      milestones: milestones.map(({ name }) => name),
      labels: labels.map(({ label }) => label),
      decks,
      takers,
      isOwner,
      mayWrite,
      mayChange: mayWrite && !!may?.[0]?.may,
      editing,
    };
    const isEditing = editing === "1" && shown.mayChange;
    const others = shown.mayChange && html`<datalist id="${OPTIONS}"></datalist>`;
    return {
      centre: isEditing ? [edit(shown), others] : (below: Piece) => [centre(shown, below), others],
      right: facts(shown),
      tools: shown.mayChange && !isEditing && [newButton(shown), editButton(shown)],
      acts: isEditing ? [] : acts(shown),
      toast: done(shown),
    };
  };
  return c.html(
    await inside<Rows>(it, {
      at: "issues",
      place: editing === "1" ? "edit" : undefined,
      title: `${key} ${issue.title}`,
      trail: [{ label: KIND_WORDS[lang].issues, href: `${projectAddress(issue.project)}/issues` }, { label: key }],
      queries: [
        mayChangeQuery(work.actor, issue.project),
        milestonesToChoose(issue.project, issue.milestone),
        labelsInUse(issue.project),
        decksQuery(work),
        takersQuery(work, issue.project),
        ...titleQueries(work, textsOf(whole), origins),
      ],
      draw,
      scripts: [ISSUE_SCRIPT],
    }),
  );
});

type Rows = [may: { may: number }, MilestoneName, UsedLabel, DeckRow, Taker, NamedIssue, NamedPage];

/** All that can name another issue or a page. */
const textsOf = ({ issue, comments, history }: WholeIssue): string[] => [
  issue.body,
  ...comments.map(({ body }) => body),
  ...history.map(({ detail }) => detail ?? ""),
];

/** The next issue of the same project begins here too, with the key that begins one on the lists. */
const newButton = ({ screen: { lang }, row: { project } }: Shown): Html => {
  const says = ISSUE_WORDS[lang].newIssue;
  return html`<a class="tool" href="/issues/new?${String(new URLSearchParams({ project }))}" aria-label="${says}" title="${says}" aria-keyshortcuts="c">${icon("plus", 20)}</a>`;
};

const editButton = ({ screen: { lang }, key }: Shown): Html =>
  html`<a class="tool text" href="/issues/${key}?edit=1">${icon("write", 20)}${ISSUE_WORDS[lang].edit}</a>`;

/** What a phone has at its lower edge for this issue. */
function acts({ screen, key, mayWrite, mayChange }: Shown) {
  const t = ISSUE_WORDS[screen.lang];
  return [
    ...(mayWrite ? [{ href: "#say", icon: "chat" as const, label: t.comment }] : []),
    ...(mayChange ? [{ href: `/issues/${key}?edit=1`, icon: "write" as const, label: t.edit }] : []),
  ];
}

/** From above: what it is, what waits, what it is about, its parts, and what was said. `below`: the right pane, on a phone. */
function centre(shown: Shown, below: Piece): Piece {
  const { screen, row: issue, key, isOwner, mayWrite, mayChange, render, editing } = shown;
  const t = ISSUE_WORDS[screen.lang];
  const asks =
    issue.decision_at &&
    isOwner &&
    html`<section class="now" id="ask" aria-label="${t.waits}"><h3>${t.waits}</h3>${answers(key, shown.issue.questions, screen, { mayAnswer: mayWrite, render })}</section>`;
  // The script shows it to whoever has begun to rewrite this in their browser, and has not saved it yet.
  const goOn =
    mayChange &&
    html`<a class="more" href="/issues/${key}?edit=1" hidden data-goes-on="title:${key} body:${key}">${icon("write", 16)}${t.goOn}</a>`;
  const says = issue.body.trim()
    ? html`<div class="md">${render(issue.body, mayChange)}</div>${mayChange && issue.boxes > 0 && ticks(shown)}`
    : mayChange && html`<a class="more" href="/issues/${key}?edit=1">${icon("write", 16)}${t.describe}</a>`;
  const add =
    mayChange &&
    !isClosed(issue.state) &&
    `/issues/new?${new URLSearchParams({ project: issue.project, parent: key })}`;
  const all = parts(shown, add);
  const said = talk(shown);
  return html`<section class="block detail issue" data-block="issue">${over(shown)}<h2>${title(issue.title)}</h2>${goOn}${asks}${says}${reviewPart({ ...issue, ...shown.issue, takers: shown.takers }, screen)}${
    !all && add && html`<a class="more" href="${add}">${icon("plus", 16)}${t.addPart}</a>`
  }</section>${all}${below}${said && html`<section class="block" data-block="talk"><h2>${t.talk}</h2>${said}</section>`}${say(shown, !editing)}`;
}

/** Where it stands, and who made it when. */
function over({ screen, row: issue, key, maker, mayChange }: Shown): Html {
  const { lang, clock } = screen;
  const made = ISSUE_WORDS[lang].madeBy(whoWrote({ ...issue, ...maker }, screen));
  return html`<div class="over">${stands(screen, { ...issue, key }, mayChange)}<span>${made} ${time(issue.created_at, clock)}</span></div>`;
}

/** The form that a box in the text sends when somebody ticks it. The script fills it. */
const ticks = ({ screen, key }: Shown): Html =>
  html`<div hidden data-ticks>${form(screen, `/issues/${key}/box`, { line: "", text: "", done: "" }, null)}</div>`;

/** The issues that are parts of it, and how far they are. `add` leads to one more. */
function parts({ screen: { lang }, issue }: Shown, add: string | false): Html | undefined {
  const t = ISSUE_WORDS[lang];
  const { parts_list: all, parts: count } = issue;
  if (!all.length) return undefined;
  return html`<section class="block" data-block="parts"><h2>${t.parts}${
    count && html`<span class="n">${count.done}/${count.total}</span>${bar(count.done, count.total)}`
  }</h2><div class="rows">${all.map(({ key: of, title: called, state }) =>
    row({ href: `/issues/${of}`, title: called, sign: stateSign(state, lang), under: [of] }),
  )}</div>${add && more(add, t.addPart)}</section>`;
}

/** The field for the next comment, or why there is none. */
function say({ screen, key, row: { project }, mayWrite, mayChange }: Shown, isFirst: boolean): Html {
  const t = ISSUE_WORDS[screen.lang];
  if (!mayWrite) return onlyLooks(screen);
  const field = writer(screen, {
    label: t.comment,
    says: t.write,
    project,
    draft: `comment:${key}`,
    more: { id: isFirst && "say", required: true },
    ends: html`<button class="btn go">${t.send}</button>`,
  });
  return html`<section class="block" data-block="say" aria-label="${t.write}">${form(screen, `/issues/${key}/comments`, {}, field)}${
    !mayChange && html`<p class="soft">${title(t.readOnly)}</p>`
  }</section>`;
}

/**
 * The title and the description as fields, in the places where they stand. `base` is the description from which one began:
 * the site finds by it what others have changed meanwhile. What it finds and cannot join stands in `clash`, which the
 * script opens.
 */
function edit({ screen, key, row: issue }: Shown): Html {
  const t = ISSUE_WORDS[screen.lang];
  const called = attributes({
    name: "title",
    rows: 1,
    required: true,
    maxlength: 300,
    "aria-label": t.title,
    "data-draft": `title:${key}`,
  });
  const text = writer(screen, {
    label: t.description,
    value: issue.body,
    says: t.describe,
    project: issue.project,
    draft: `body:${key}`,
    more: { rows: 12, autofocus: true },
    ends: html`<a class="btn flat" href="/issues/${key}" data-give-up>${t.cancel}</a><button class="btn go">${t.save}</button>`,
  });
  const inner = html`<textarea name="base" hidden>${`\n${issue.body}`}</textarea><textarea class="title"${called}>${`\n${issue.title}`}</textarea><details class="clash" data-clash><summary>${t.clash}</summary><pre>${`\n${issue.body}`}</pre></details>${text}`;
  return html`<section class="block detail issue" data-block="edit">${form(screen, `/issues/${key}`, { title_was: issue.title }, inner)}</section>`;
}

/** The line that says what was just done, with the way to undo it. Undefined: it is one that every screen of a project has. */
function done(shown: Shown): Piece {
  const { screen, key, history, titles, isOwner } = shown;
  const { lang } = screen;
  const t = ISSUE_WORDS[lang];
  const { what, about = "" } = justDone(screen) ?? {};
  const back = addressAfter(screen, "undone");
  const undo = (action: string, values: Record<string, string>) =>
    form(screen, action, { ...values, back }, html`<button>${FRAME_WORDS[lang].undo}</button>`);
  if (what === "unlinked") {
    const [kind, other = ""] = about.split(".");
    return toast(t.unlinked(other), isLinkKind(kind) && undo(`/issues/${key}`, { link_kind: kind, other }));
  }
  if (what === "unref") {
    const taken = history.findLast(({ kind, detail }) => kind === "unref" && JSON.parse(detail ?? "{}").url === about);
    // The title is that of a page, perhaps, which may be closed to the reader.
    const page = pageNamed(about, screen.origins);
    const isTold = isOwner || page === undefined || titles.page(page) !== undefined;
    const called: string = (isTold && JSON.parse(taken?.detail ?? "{}").title) || "";
    return toast(t.unref, taken && undo(`/issues/${key}`, { link: about, link_title: called }));
  }
  return undefined;
}
