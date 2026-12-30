import { madeFrom, type Source } from "@codesk/shared";
import type { Can, Restriction } from "../../access/restrictions.ts";
import { card, copyLine, field, item, items, radios, select } from "../../ui/forms.ts";
import { pagesAddress } from "../../ui/frame.ts";
import { attributes, type Html, html, type Piece } from "../../ui/html.ts";
import { type Icon, icon } from "../../ui/icons.ts";
import { form, row, stateSign, time, title } from "../../ui/parts.ts";
import { labelMenu, opens, part, props, toPage, valueMenu } from "../../ui/pieces.ts";
import { addressAfter, justDone } from "../../ui/screen.ts";
import { FRAME_WORDS } from "../../ui/words.ts";
import { PAGE_WORDS } from "../page-words.ts";
import type { PageDetails } from "../reading.ts";
import type { LinkedPage } from "../search.ts";
import { PAGE_SETTINGS_WORDS } from "../settings-words.ts";
import { SHARE_DAYS, shareActive } from "../share.ts";
import type { VersionAuthor } from "../store.ts";
import { siblingsOf } from "../tree.ts";
import { whoSaved } from "../who.ts";
import { parentChoices } from "./choices.ts";
import { besideWords, type Line, type PageShown } from "./page-shown.ts";

export interface AboutShown extends PageShown {
  details: PageDetails;
}

/** What is known of a page, who reads it, what it belongs together with, and what can be done with it. */
export const drawAbout = (shown: AboutShown): Html =>
  html`${[known, readers, together, deeds].map((draw) => {
    const some = [draw(shown)].flat().filter(Boolean);
    return some.length > 0 && html`<div class="group">${some}</div>`;
  })}`;

/** The address to which a form about the page goes. */
const at = ({ page }: PageShown, deed: string): string => `/a/${page.id}/${deed}`;
/**
 * What it leads back to, with what it did. A form in a line that opens leads back to that line: whoever loads the screen
 * anew finds it as open as they left it.
 */
const back = ({ screen }: PageShown, did: string, about?: string, line?: Line): string =>
  addressAfter(screen, did, about, line && besideWords(line));

// --- What is known of it ---

function known(shown: AboutShown): Piece {
  const { screen, page, version, authors, labels, may, details, path } = shown;
  const t = PAGE_WORDS[screen.lang];
  const saved = (n: number): Piece => {
    const author = authors.find((one) => one.version === n);
    return author && by(shown, author);
  };
  const { design, kinds } = details;
  const ofKinds = PAGE_SETTINGS_WORDS[screen.lang].kinds;
  return props([
    [version.version === 1 ? t.created : t.updated, saved(version.version)],
    [t.created, version.version !== 1 && saved(1)],
    [t.madeFrom, version.source && source(version.source, t)],
    [
      t.labels,
      may.change
        ? labelMenu(screen, {
            own: labels,
            known: details.labels,
            action: at(shown, "labels"),
            values: { back: back(shown, "labels") },
            words: t,
          })
        : labels.join(", "),
    ],
    [t.connects, version.allow_connect.join(", ")],
    [
      t.agents,
      design && title(design.unused ? t.unused[design.unused](design.by ?? t.someone) : t.follow(page.project)),
    ],
    [
      ofKinds.title,
      kinds && title(kinds.unused ? ofKinds.why[kinds.unused](kinds.by!) : ofKinds.draws(kinds.names.join(", "))),
    ],
    // Whoever changes it finds this in a line of its own.
    [t.access, !may.change && path.some(({ restriction }) => restriction) && whoReads(shown)],
  ]);
}

const by = ({ screen }: PageShown, author: VersionAuthor): Html =>
  html`${time(author.created_at, screen.clock)} · ${whoSaved(author, screen)}`;

/** Where its files come from and what made them, as the build said when it was published. */
function source(from: Source, t: { notCommitted: string; madeBy(tool: string): string }): Html {
  const place = madeFrom(from);
  const { generator, dirty } = from;
  return html`<code>${place || generator}</code>${dirty && html`<small>${title(t.notCommitted)}</small>`}${place && generator && html`<small>${t.madeBy(generator)}</small>`}`;
}

// --- Who reads it ---

function readers(shown: AboutShown): Piece {
  const { screen, page, beside, may } = shown;
  const t = PAGE_WORDS[screen.lang];
  const days = shareActive(page)
    ? Math.ceil((Date.parse(page.share_expires_at) - screen.clock.now) / 864e5)
    : undefined;
  return (
    may.change &&
    html`<div class="lines">${opens(
      { key: "access", sign: "people", says: t.access, now: whoReads(shown), isOpen: beside.line === "access" },
      access(shown),
    )}${
      may.own &&
      opens(
        {
          key: "share",
          sign: "share",
          says: t.link,
          now: days === undefined ? t.noLink : t.daysLeft(days),
          isOpen: beside.line === "share",
        },
        link(shown),
      )
    }</div>`
  );
}

function whoReads({ screen, page, path }: PageShown): string {
  const t = PAGE_WORDS[screen.lang];
  const [own, ...above] = path;
  if (own?.restriction) return t.only[own.restriction];
  if (above.some(({ restriction }) => restriction)) return t.fromAbove;
  return page.project === null ? t.everyone : t.asProject;
}

function access(shown: AboutShown): Piece {
  const { screen, page, path } = shown;
  const t = PAGE_WORDS[screen.lang];
  const [own, ...above] = path;
  const closed = above.filter(({ restriction }) => restriction);
  const restriction = own?.restriction ?? "";
  return [
    closed.length > 0 &&
      html`<p>${title(t.above)}${closed.map(({ id, title: called }) => html` <a href="/a/${id}?access=1">${called}</a>`)}</p>`,
    form(
      screen,
      at(shown, "access"),
      { back: back(shown, "access", "", "access") },
      html`${radios("restriction", restriction, t.modes, t.access)}<button class="btn go">${t.save}</button>`,
    ),
    restriction && letIn(shown, restriction),
    page.set_id && restriction === "view" && html`<p class="hint">${title(t.accessSet)}</p>`,
    html`<p class="hint">${title(t.ownerAlways)}</p>`,
  ];
}

/** Whom the restriction lets in. Where only some may edit, all of these do. */
function letIn(shown: AboutShown, restriction: Restriction): Html {
  const { screen, details } = shown;
  const t = PAGE_WORDS[screen.lang];
  const action = at(shown, "access/people");
  const listed = back(shown, "listed", "", "access");
  const says = (can: Can) => ({ value: can, shows: html`<span class="t">${t.can[can]}</span>` });
  const those = details.letIn.map(({ user_id, name, can }) =>
    item({
      title: name,
      acts: html`${
        restriction === "view" &&
        valueMenu(screen, {
          name: "can",
          label: name,
          shows: html`<span>${t.can[can]}</span>`,
          says: t.can[can],
          action,
          back: listed,
          also: { user: user_id },
          options: (["edit", "view"] as const).map((one) => ({ ...says(one), isNow: one === can })),
        })
      }${form(
        screen,
        at(shown, "access/remove"),
        { user: user_id, back: back(shown, "unlisted", "", "access") },
        html`<button class="tool" aria-label="${t.takeOff(name)}">${icon("close", 18)}</button>`,
      )}`,
    }),
  );
  const others = details.people.filter(({ id }) => !details.letIn.some(({ user_id }) => user_id === id));
  const add =
    others.length > 0 &&
    form(
      screen,
      action,
      { can: "edit", back: listed },
      html`<div class="inline">${select({
        name: "user",
        options: others.map(({ id, name }) => ({ value: id, says: name })),
        more: { "aria-label": t.person },
      })}<button class="btn">${t.add}</button></div>`,
      { again: true },
    );
  return html`<div class="part"><h3>${t.letIn[restriction]}</h3>${items(those)}${add}</div>`;
}

function link(shown: AboutShown): Piece {
  const { screen, page, details } = shown;
  const t = PAGE_WORDS[screen.lang];
  const deed = (address: string, did: string, inner: Piece) =>
    form(screen, at(shown, address), { back: back(shown, did, "", "share") }, inner);
  // Nobody can open the link as it is until now any more after that, and nothing brings it back.
  const endsOld = (does: string, address: string, did: string) =>
    card(
      { does },
      html`<p>${title(t.newLinkSays)}</p>${deed(address, did, html`<button class="btn go">${does}</button>`)}`,
    );
  // A link that was just made is there to be taken along.
  const isNew = ["shared", "reset"].includes(justDone(screen)?.what ?? "");
  // Whoever is kept from the page here reads it with the link.
  const skips = details.isKept && html`<p>${title(t.linkSkips)}</p>`;
  const shared = page.set_id && html`<p>${title(t.shareSet)}</p>`;
  // What it links to is not opened with it: the owner knows before the reader finds out.
  const leaves = details.closedToLink > 0 && html`<p>${title(t.linkLeaves(details.closedToLink))}</p>`;
  if (!shareActive(page))
    return html`<p>${title(t.linkNone(SHARE_DAYS))}</p>${skips}${shared}${leaves}${deed("share", "shared", html`<button class="btn go">${t.makeLink}</button>`)}`;
  return html`<p>${title(t.linkOpen)}</p>${skips}${shared}${leaves}${copyLine(details.link ?? "", FRAME_WORDS[screen.lang], undefined, isNew)}
<p>${t.until} ${time(page.share_expires_at, screen.clock)}</p><div class="buttons">${deed("share", "extended", html`<button class="btn">${t.extend(SHARE_DAYS)}</button>`)}${endsOld(t.turnOff, "share/off", "unshared")}</div><div class="buttons">${endsOld(t.newLink, "share/reset", "reset")}</div>`;
}

// --- What it belongs together with ---

function together({ screen, page, details }: AboutShown): Piece {
  const t = PAGE_WORDS[screen.lang];
  const pages = (those: readonly LinkedPage[]) =>
    those.map(({ id, title: called, project }) => toPage(id, called, [project !== page.project && project]));
  return [
    part(
      t.issues,
      details.issues.map(({ key, title: called, state }) =>
        row({ href: `/issues/${key}`, title: called, sign: stateSign(state, screen.lang), under: [key] }),
      ),
    ),
    part(t.linkedFrom, pages(details.linkedFrom)),
    part(t.linksTo, pages(details.linksTo)),
  ];
}

// --- What can be done with it ---

const line = (sign: Icon, says: Piece): Html =>
  html`<span class="ic">${icon(sign, 18)}</span><span class="t">${says}</span>`;

function deeds(shown: AboutShown): Html {
  const { screen, page, version, may, beside } = shown;
  const t = PAGE_WORDS[screen.lang];
  const below = new URLSearchParams({ ...(page.project !== null && { project: page.project }), parent: page.id });
  const openAt = `/a/${page.id}/open?v=${version.version}`;
  return html`<div class="lines">${
    may.change && html`<a class="row" href="/new?${String(below)}">${line("plus", t.newBelow)}</a>`
  }${
    may.change && opens({ key: "move", sign: "move", says: t.move, isOpen: beside.line === "move" }, move(shown))
  }${may.join && follow(shown)}<button type="button" class="row" data-copy="${screen.url.origin}/a/${page.id}" data-copied="${t.copied}">${line("copy", t.copyLink)}</button>
<a class="row" href="${openAt}" target="_blank" rel="noopener" data-with-place>${line("out", t.newTab)}</a>${opens(
    { key: "papers", sign: "front", says: t.papers },
    html`<p>${title(t.papersSay)}</p>${radios("paper-layout", "simple", t.layouts, t.papers)}`,
  )}${
    may.own &&
    form(
      screen,
      at(shown, "trash"),
      { back: addressAfter({ ...screen, url: new URL(pagesAddress(page.project), screen.url) }, "trashed", page.id) },
      html`<button class="row">${line("bin", t.trash)}</button>`,
    )
  }</div>`;
}

/** Whether one is told what happens to it. Whoever is told of the whole project can only change that. */
function follow({ screen, page, details: { watched } }: AboutShown): Html {
  const t = PAGE_WORDS[screen.lang];
  const { id, project } = page;
  if (watched.project && project !== null)
    return html`<a class="row" href="/activity?project=${encodeURIComponent(project)}">${line("bell", t.followsProject(project))}</a>`;
  const on = watched.page;
  return form(
    screen,
    "/watch",
    { page: id, on: on ? 0 : 1, back: addressAfter(screen, on ? "unwatched" : "watched") },
    html`<button class="row" role="switch" aria-checked="${String(on)}">${line("bell", html`${t.follows}<small><span>${title(t.followsSays)}</span></small>`)}<span class="switch"></span></button>`,
  );
}

function move(shown: AboutShown): Piece {
  const { screen, page, details, may, projects } = shown;
  const t = PAGE_WORDS[screen.lang];
  const { id, project, parent } = page;
  const choices = parentChoices(details.tree, id).map(({ id: value, label }) => ({ value, says: label }));
  const siblings = siblingsOf(details.tree, id);
  const place = siblings.findIndex((one) => one.id === id);
  const step = (dir: "up" | "down", says: string, sign: Icon, isEnd: boolean) =>
    html`<button${attributes({ class: "btn", name: "dir", value: dir, disabled: isEnd })}>${icon(sign, 18)}${says}</button>`;
  return [
    form(
      screen,
      at(shown, "parent"),
      { back: back(shown, "moved", parent ?? "-", "move") },
      html`${select({
        name: "parent",
        id: "move-under",
        label: t.under,
        options: [{ value: "", says: project === null ? t.topOfNone : t.top(project) }, ...choices],
        value: parent ?? "",
      })}<button class="btn go">${t.putThere}</button>`,
    ),
    siblings.length > 1 &&
      html`<div class="part"><h3>${t.order}</h3>${form(
        screen,
        at(shown, "order"),
        { back: back(shown, "moved", "", "move") },
        html`<div class="buttons">${step("up", t.earlier, "up", place <= 0)}${step("down", t.later, "down", place === siblings.length - 1)}</div>`,
      )}</div>`,
    may.own &&
      toProject(
        shown,
        projects.map(({ name }) => name),
      ),
  ];
}

/** To another project, a new one, or none. */
function toProject(shown: AboutShown, names: readonly string[]): Html {
  const { screen, page } = shown;
  const t = PAGE_WORDS[screen.lang];
  const go = (inner: Piece) =>
    form(
      screen,
      at(shown, "project"),
      { back: back(shown, "moved", "", "move") },
      html`${inner}<button class="btn">${t.toProject}</button>`,
    );
  return html`${go(
    select({
      name: "project",
      id: "move-to",
      label: t.project,
      options: [...names.map((name) => ({ value: name, says: name })), { value: "", says: t.noneYet }],
      value: page.project ?? "",
    }),
  )}<p class="hint">${title(t.withThoseBelow)}</p><details class="fold"><summary>${t.newProject}${icon("down", 16)}</summary>${go(
    field({
      name: "project",
      id: "move-new",
      more: { "aria-label": t.newProject, required: true, maxlength: 60, autocomplete: "off" },
    }),
  )}</details>`;
}
