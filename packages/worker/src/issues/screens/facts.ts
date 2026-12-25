import { type IssueLinked, isClosed, PRIORITY_NAMES } from "@artifact/shared";
import { placeAddress } from "../../fronts/scene.ts";
import { card, field, select } from "../../ui/forms.ts";
import { attributes, type Html, html, type Piece } from "../../ui/html.ts";
import { icon } from "../../ui/icons.ts";
import type { Lang } from "../../ui/lang.ts";
import { form, row, stateSign, time, title } from "../../ui/parts.ts";
import { addressAfter, addressWith } from "../../ui/screen.ts";
import { FRAME_WORDS, KIND_WORDS } from "../../ui/words.ts";
import { linkRow, out, part, props, pullRow, shortAddress, toPage, valueMenu } from "../pieces.ts";
import type { RefRow } from "../rows.ts";
import { ISSUE_WORDS } from "./issue-words.ts";
import type { Shown } from "./shown.ts";

/** How an issue can be linked with another one: the fields that a change takes (issueUpdateSchema), and their names. */
export const LINK_KINDS = {
  blocked_by: "blockedBy",
  blocks: "blocks",
  related: "related",
  duplicate_of: "duplicateOf",
  parent: "partOf",
} as const;
export type LinkKind = keyof typeof LINK_KINDS;
export const isLinkKind = (word: string | undefined): word is LinkKind => !!word && Object.hasOwn(LINK_KINDS, word);

/** The other issues that the one with this title is offered to be linked with stand in a list of this name (script/). */
export const OPTIONS = "issue-options";

/**
 * What is known of an issue, and what it belongs together with. Everything is changed where it stands. The screen has it
 * twice, beside the centre and in it, so nothing in here has an id.
 */
export const facts = (shown: Shown): Html =>
  html`<section class="block" data-block="facts" aria-label="${ISSUE_WORDS[shown.screen.lang].facts}">${values(shown)}</section>${together(shown)}${last(shown)}`;

function values(shown: Shown): Html {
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
    [t.branch, issue.branch && branch(shown, issue.branch)],
    [t.updated, time(issue.updated_at, screen.clock)],
  ]);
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

/** How many labels one chooses from. Whatever else there is can be written. */
const MANY = 12;

function labels(shown: Shown): Piece {
  const { screen, issue, mayChange } = shown;
  const t = ISSUE_WORDS[screen.lang];
  const { labels: own } = issue;
  if (!mayChange)
    return (
      own.length > 0 &&
      own.map((label, i) => [i > 0 && ", ", html`<a href="${listOf(shown, { label: [label] })}">${label}</a>`])
    );
  const others = shown.labels.filter((label) => !own.includes(label)).slice(0, Math.max(MANY - own.length, 0));
  const box = (label: string, isOn: boolean) =>
    html`<label class="row"><input${attributes({ type: "checkbox", name: "labels", value: label, checked: isOn })}><span class="t">${label}</span></label>`;
  const inner = html`${own.map((label) => html`<input type="hidden" name="had" value="${label}">`)}${own.map((label) => box(label, true))}${others.map((label) => box(label, false))}${field({ name: "labels", more: { "aria-label": t.newLabel, placeholder: t.newLabel, maxlength: 40, autocomplete: "off" } })}<button class="btn go">${t.save}</button>`;
  return html`<details class="menu stands" data-menu><summary aria-label="${t.labels}: ${own.join(", ") || t.none}"><span${attributes({ class: !own.length && "soft" })}>${own.join(", ") || t.none}</span>${icon("down", 16)}</summary><div class="pop">${change(shown, { set_labels: 1 }, inner)}</div></details>`;
}

const branch = ({ screen: { lang } }: Shown, name: string): Html => {
  const { copy, copied } = FRAME_WORDS[lang];
  return html`<code title="${name}">${name}</code> <button type="button" class="btn flat" data-copy="${name}" data-copied="${copied}">${copy}</button>`;
};

/** Other issues, pull requests, pages and addresses. */
function together(shown: Shown): Piece {
  const { screen, issue, refs, mayChange } = shown;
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
      of("pull").map((ref) => linked(ref, pullRow(ref, screen.lang))),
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
  return html`<section class="block" data-block="together" aria-label="${t.together}">${parts}${mayChange && html`<div class="ties">${linkIssue(shown)}${addLink(shown)}</div>`}</section>`;
}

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
