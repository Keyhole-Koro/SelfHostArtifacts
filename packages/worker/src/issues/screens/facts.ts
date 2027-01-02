import { type IssueLinked, isClosed, isToBegin, PRIORITY_NAMES } from "@codesk/shared";
import { placeAddress } from "../../fronts/scene.ts";
import { sprintAddress } from "../../sprints/address.ts";
import { SPRINT_WORDS } from "../../sprints/words.ts";
import { card, field, select } from "../../ui/forms.ts";
import { attributes, type Html, html, type Piece } from "../../ui/html.ts";
import { icon } from "../../ui/icons.ts";
import type { Lang } from "../../ui/lang.ts";
import { form, row, stateSign, time, title } from "../../ui/parts.ts";
import { labelMenu, out, part, props, toPage, valueMenu } from "../../ui/pieces.ts";
import { addressAfter, addressWith } from "../../ui/screen.ts";
import { FRAME_WORDS, KIND_WORDS } from "../../ui/words.ts";
import { toDiff } from "../diff-part.ts";
import { linkRow, pullRow, shortAddress } from "../pieces.ts";
import type { RefRow } from "../rows.ts";
import { workPart, workPlace } from "../work-marks.ts";
import { ISSUE_WORDS } from "./issue-words.ts";
import type { Shown } from "./shown.ts";

/**
 * How an issue can be linked with another one: the fields that a change takes (issueUpdateSchema), and their names. The
 * first is what one gets without choosing, so it is the one that changes least: nothing waits for what is only related.
 */
export const LINK_KINDS = {
  related: "related",
  blocked_by: "blockedBy",
  blocks: "blocks",
  duplicate_of: "duplicateOf",
  parent: "partOf",
} as const;
export type LinkKind = keyof typeof LINK_KINDS;
export const isLinkKind = (word: string | undefined): word is LinkKind => !!word && Object.hasOwn(LINK_KINDS, word);

/** The other issues that the one with this title is offered to be linked with stand in a list of this name (script/). */
export const OPTIONS = "issue-options";

/**
 * What is known of an issue, and what it belongs together with. Everything is changed where it stands. The screen has it
 * twice, beside the centre and in it, so nothing in here has an id. `but`: what the centre has already.
 */
export const facts = (shown: Shown, { but = [] }: { but?: readonly RefRow["kind"][] } = {}): Html =>
  html`<section class="block" data-block="facts" aria-label="${ISSUE_WORDS[shown.screen.lang].facts}">${values(shown)}${atWork(shown)}</section>${together(shown, but)}${last(shown)}`;

/** The conversations with agents that work on it just now, and for the owner the way to begin one. */
const atWork = ({ key, row, issue, decks, screen }: Shown): Html =>
  workPlace(key, workPart(key, row.state, issue.work, decks, screen));

function values(shown: Shown): Piece {
  const { screen, row: issue, milestones, mayChange } = shown;
  const t = ISSUE_WORDS[screen.lang];
  const milestone = shown.issue.milestone ?? "";
  const priorities = PRIORITY_NAMES.map((name, value) => ({ value, says: priorityIn(screen.lang, name) }));
  const priority = priorities[issue.priority]!.says;
  return props([
    [
      t.priority,
      mayChange
        ? menu(shown, "priority", t.priority, issue.priority, [...priorities.slice(1), priorities[0]!])
        : issue.priority > 0 && priority,
    ],
    [
      t.milestone,
      mayChange && milestones.length > 0
        ? menu(shown, "milestone", t.milestone, milestone, [
            ...milestones.map((name) => ({ value: name, says: name })),
            { value: "", says: t.none },
          ])
        : milestone && html`<a href="${listOf(shown, { milestone })}">${title(milestone)}</a>`,
    ],
    [t.labels, labels(shown)],
    [SPRINT_WORDS[screen.lang].sprint, sprint(shown)],
    [SPRINT_WORDS[screen.lang].does, !isClosed(issue.state) && shown.issue.doer],
    [t.branch, issue.branch && branch(shown, issue.branch)],
    [t.receiver, receiver(shown)],
    [t.updated, time(issue.updated_at, screen.clock)],
  ]);
}

/**
 * The sprint that it is in. The owner puts it into the plan for the next one here, or has it done now. Nothing of that is
 * said in a project that has no sprints.
 */
function sprint(shown: Shown): Piece {
  const { screen, key, row: issue, isOwner, mayWrite } = shown;
  const { running, planned } = shown.sprints;
  const t = SPRINT_WORDS[screen.lang];
  const own = shown.issue.sprint;
  const says = own && (own.state === "running" ? t.isNow(own.n) : own.state === "planned" ? t.isNext : t.nth(own.n));
  const where = (n?: number) => sprintAddress(issue.project, own?.state === "planned" ? "plan" : "sprint", n);
  if (!isOwner || !mayWrite || isClosed(issue.state) || !(running || planned || own))
    return own && html`<a href="${where(own.state === "ended" ? own.n : undefined)}">${says}</a>`;
  const now = own && own.state !== "ended" ? own.state : "none";
  // What somebody works on is not put off from here, and what is in review does not begin.
  const mayBegin = isToBegin(issue.state);
  const options = [
    running && (now === "running" || mayBegin) && { is: "running", value: "now", says: t.isNow(running.n) },
    { is: "planned", value: "in", says: t.isNext },
    (now !== "running" || mayBegin) && { is: "none", value: now === "running" ? "leave" : "out", says: t.none },
  ].filter((one) => !!one);
  return valueMenu(screen, {
    ...{ name: "what", label: t.sprint, says: options.find(({ is }) => is === now)!.says },
    shows: html`<span${attributes({ class: now === "none" && "soft" })}>${now === "none" ? t.none : says}</span>`,
    action: `/issues/${key}/sprint`,
    back: here(shown),
    also: { version: issue.version },
    options: options.map(({ is, value, says }) => ({
      ...{ value, isNow: is === now },
      shows: html`<span class="t">${says}</span>${is === now && icon("check", 18)}`,
    })),
  });
}

/** Who receives what is made for it. As long as that can only be the owner, nothing is said of it. */
function receiver(shown: Shown): Piece {
  const { screen, key, row: issue, receivers, mayWrite } = shown;
  const t = ISSUE_WORDS[screen.lang];
  const others = receivers.filter(({ owns }) => !owns);
  const isSettled = isClosed(issue.state) || !!issue.accepted_at;
  if (!shown.isOwner || !mayWrite || isSettled || !(others.length || issue.receiver)) return shown.issue.receiver;
  const name = shown.issue.receiver ?? t.owner;
  const all = [{ value: "", says: t.owner }, ...others.map(({ id, name }) => ({ value: id, says: name }))];
  return valueMenu(screen, {
    name: "receiver",
    label: t.receiver,
    shows: html`<span>${title(name)}</span>`,
    says: name,
    action: `/issues/${key}/receiver`,
    back: here(shown),
    options: all.map(({ value, says }) => {
      const isNow = value === (issue.receiver ?? "");
      return { value, shows: html`<span class="t">${title(says)}</span>${isNow && icon("check", 18)}`, isNow };
    }),
  });
}

/** "None" beside its name says as much as "No priority", and leaves the word where it belongs. */
const priorityIn = (lang: Lang, name: (typeof PRIORITY_NAMES)[number]): string =>
  name === "none" ? ISSUE_WORDS[lang].none : KIND_WORDS[lang].priorities[name];

/** The issues of the project that have something in common with this one. */
const listOf = ({ row: { project } }: Shown, where: { milestone?: string; label?: string[] }): string =>
  placeAddress({ project, picked: { issues: where }, text: undefined }, "issues");

/** What changes the issue leads back to the same screen, where its reader may be in the middle of a text. */
const change = (shown: Shown, values: Parameters<typeof form>[2], inner: Piece): Html =>
  form(shown.screen, `/issues/${shown.key}`, { back: here(shown), ...values }, inner);
const here = ({ screen }: Shown): string => addressWith(screen.url, { did: null });

function menu(
  shown: Shown,
  name: string,
  label: string,
  now: string | number,
  all: readonly { value: string | number; says: string }[],
): Html {
  const says = all.find(({ value }) => value === now)?.says ?? String(now);
  return valueMenu(shown.screen, {
    name,
    label,
    shows: html`<span${attributes({ class: !now && "soft" })}>${title(says)}</span>`,
    says,
    action: `/issues/${shown.key}`,
    back: here(shown),
    options: all.map((one) => ({
      value: one.value,
      shows: html`<span class="t">${title(one.says)}</span>${one.value === now && icon("check", 18)}`,
      isNow: one.value === now,
    })),
  });
}

function labels(shown: Shown): Piece {
  const { screen, issue, mayChange } = shown;
  const { labels: own } = issue;
  if (mayChange)
    return labelMenu(screen, {
      own,
      known: shown.labels,
      action: `/issues/${shown.key}`,
      values: { back: here(shown), set_labels: 1 },
      words: ISSUE_WORDS[screen.lang],
    });
  return (
    own.length > 0 &&
    own.map((label, i) => [i > 0 && ", ", html`<a href="${listOf(shown, { label: [label] })}">${label}</a>`])
  );
}

const branch = ({ screen: { lang } }: Shown, name: string): Html => {
  const { copy, copied } = FRAME_WORDS[lang];
  return html`<code title="${name}">${name}</code> <button type="button" class="btn flat" data-copy="${name}" data-copied="${copied}">${copy}</button>`;
};

/** Other issues, pull requests, pages and addresses. */
function together(shown: Shown, but: readonly RefRow["kind"][]): Piece {
  const { screen, issue, mayChange } = shown;
  const refs = shown.refs.filter(({ kind }) => !but.includes(kind));
  const t = ISSUE_WORDS[screen.lang];
  const others = (heading: string, kind: LinkKind | "duplicate", those: readonly IssueLinked[]) =>
    part(
      heading,
      those.map((other) => held(shown, toIssue(shown, other), "unlink", other.key, `${kind}.${other.key}`)),
    );
  const of = (kind: RefRow["kind"]) => refs.filter((ref) => ref.kind === kind);
  const linked = (ref: RefRow, drawn: Html) =>
    // What a text of the issue names would only come back.
    ref.page_id && ref.named ? drawn : held(shown, drawn, "remove_link", ref.url, ref.url);
  const commits = of("commit").map((ref) =>
    linked(ref, ref.title ? out(ref.url, ref.title, [shortAddress(ref.url)]) : out(ref.url, shortAddress(ref.url))),
  );
  const parts = [
    issue.parent_issue && others(t.partOf, "parent", [issue.parent_issue]),
    others(t.blockedBy, "blocked_by", issue.blocked_by_list),
    others(t.blocks, "blocks", issue.blocks),
    others(t.related, "related", issue.related),
    others(t.duplicateOf, "duplicate_of", issue.duplicate_of),
    others(t.duplicates, "duplicate", issue.duplicates),
    part(
      t.pulls,
      of("pull").map((ref) => linked(ref, pullRow(ref, screen.lang, toDiff(ref, screen, `/issues/${shown.key}`)))),
    ),
    commits.length > 0 &&
      html`<details class="part fold"><summary>${t.commits(commits.length)}${icon("down", 16)}</summary><div class="rows">${commits}</div></details>`,
    part(
      t.pages,
      of("page").flatMap((ref) => (ref.page_id ? [linked(ref, toPage(ref.page_id, ref.title ?? ""))] : [])),
    ),
    part(
      t.links,
      of("link").map((ref) => linked(ref, linkRow(ref))),
    ),
  ].filter(Boolean);
  if (!parts.length && !mayChange) return null;
  return html`<section class="block" data-block="together" aria-label="${t.together}">${parts}${mayChange && ties(shown)}</section>`;
}

/** They stay the same when something comes to stand above them, so that whoever has added it with the keys goes on from there. */
const ties = (shown: Shown): Html => html`<div class="ties" data-key="ties">${linkIssue(shown)}${addLink(shown)}</div>`;

const toIssue = ({ screen }: Shown, { key, title: called, state }: IssueLinked): Html =>
  row({ href: `/issues/${key}`, title: called, sign: stateSign(state, screen.lang), under: [key] });

/** A row with a cross that takes it off the issue. The line that says so has the way to undo it (`about`). */
function held(shown: Shown, drawn: Html, what: "unlink" | "remove_link", value: string, about: string): Html {
  if (!shown.mayChange) return drawn;
  const t = ISSUE_WORDS[shown.screen.lang];
  // It is taken out of what it is a part of by saying that this is nothing.
  const [name, sends] = about.startsWith("parent.") ? ["parent", ""] : [what, value];
  const back = addressAfter(shown.screen, what === "unlink" ? "unlinked" : "unref", about);
  const button = html`<button class="tool" aria-label="${t.takeOff}: ${value}">${icon("close", 18)}</button>`;
  return html`<div class="held">${drawn}${change(shown, { [name]: sends, back }, button)}</div>`;
}

function linkIssue(shown: Shown): Html {
  const { screen, row: issue } = shown;
  const t = ISSUE_WORDS[screen.lang];
  const kinds = Object.entries(LINK_KINDS).map(([value, name]) => ({ value, says: t[name] }));
  const which = {
    "aria-label": t.issue,
    placeholder: `${issue.tracker_key}-…`,
    list: OPTIONS,
    "data-options": issue.project,
    required: true,
    autocomplete: "off",
  };
  return card(
    { does: t.linkIssue },
    change(
      shown,
      {},
      html`${select({ name: "link_kind", options: kinds, more: { "aria-label": t.how } })}${field({ name: "other", more: which })}<button class="btn go">${t.add}</button>`,
    ),
  );
}

function addLink(shown: Shown): Html {
  const t = ISSUE_WORDS[shown.screen.lang];
  const address = {
    type: "url",
    "aria-label": t.address,
    placeholder: "https://…",
    required: true,
    autocomplete: "off",
  };
  const called = { "aria-label": t.linkTitle, placeholder: t.linkTitle, maxlength: 300, autocomplete: "off" };
  return card(
    { does: t.addLink },
    change(
      shown,
      {},
      html`${field({ name: "link", more: address })}${field({ name: "link_title", more: called })}<button class="btn go">${t.add}</button>`,
    ),
  );
}

/** What only the owner does with an issue. */
function last(shown: Shown): Piece {
  const { screen, row: issue, isOwner, mayChange } = shown;
  if (!isOwner || !mayChange) return null;
  const t = ISSUE_WORDS[screen.lang];
  const waits = issue.decision_at || isClosed(issue.state);
  return html`<div class="at-end">${!waits && change(shown, { waiting: 1 }, html`<button class="btn flat">${t.toWaiting}</button>`)}${form(screen, `/issues/${shown.key}/delete`, {}, html`<button class="btn flat">${t.remove}</button>`)}</div>`;
}
