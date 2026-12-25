import type { IssueState } from "@artifact/shared";
import { attributes, type Html, html, type Piece } from "../ui/html.ts";
import { icon } from "../ui/icons.ts";
import type { Lang } from "../ui/lang.ts";
import { form, row, STATES, stateSign, title } from "../ui/parts.ts";
import { addressAfter, type Screen } from "../ui/screen.ts";
import { whoDid } from "../ui/who.ts";
import { KIND_WORDS } from "../ui/words.ts";
import type { AgentOf } from "./history.ts";
import { ISSUE_WORDS } from "./screens/issue-words.ts";

// What an issue is drawn with, both beside a list (pane.ts) and on its own screen (screens/issue.ts).

/** Rows under a small heading; nothing where there are none. */
export const part = (heading: Piece, rows: readonly Piece[], after?: Piece): Piece =>
  (rows.length > 0 || !!after) &&
  html`<div class="part"><h3>${heading}</h3>${rows.length > 0 && html`<div class="rows">${rows}</div>`}${after}</div>`;

/** Names with their values. What has none is left out. */
export const props = (all: readonly (readonly [label: string, value: Piece])[], more = ""): Html =>
  html`<dl class="props${more}">${all.map(([label, value]) => (value ? html`<div><dt>${label}</dt><dd>${value}</dd></div>` : null))}</dl>`;

/** A row that leads out of the site. A title is only what somebody wrote, so `under` it stands where it leads. */
export const out = (url: string, called: string, under: readonly Piece[] = []): Html =>
  html`<a class="row" href="${url}" target="_blank" rel="noopener noreferrer"><span class="ic">${icon("out", 18)}</span><span class="t">${title(called)}${
    under.some(Boolean) ? html`<small>${under.map((one) => (one ? html`<span>${one}</span>` : null))}</small>` : null
  }</span></a>`;

/** A row for a page of this site. */
export const toPage = (id: string, called: string): Html =>
  row({ href: `/a/${id}`, title: called, sign: html`<span class="ic">${icon("page", 18)}</span>` });

/** Who wrote a comment, or did what a line of the history tells, as the reader knows them. */
export const whoWrote = (by: { author_name: string; author_user: string | null } & AgentOf, screen: Screen): string =>
  whoWas(by.author_name, by.author_user, by, screen);
export const whoActed = (by: { actor_name: string; actor_user: string | null } & AgentOf, screen: Screen): string =>
  whoWas(by.actor_name, by.actor_user, by, screen);
const whoWas = (name: string, person: string | null, by: AgentOf, { viewer, lang }: Screen): string =>
  whoDid({ name, person, agentOf: by.agent_of, agentOfId: by.agent_of_id }, viewer.userId, lang);

/** "App#251" for a pull request, "App@1a2b3c4" for a commit, else the address without its scheme. */
export function shortAddress(url: string): string {
  const [, repository, pull, commit] =
    /^https:\/\/[^/]+\/[^/]+\/([^/]+)\/(?:pull\/(\d+)|commit\/([0-9a-f]{7}))/.exec(url) ?? [];
  if (repository) return pull ? `${repository}#${pull}` : `${repository}@${commit}`;
  return url.replace(/^https?:\/\//, "").replace(/\/$/, "");
}

interface Ref {
  url: string;
  title?: string | null;
}

export const pullRow = (pull: Ref & { state: string | null }, lang: Lang): Html => {
  const number = /\/pull\/(\d+)/.exec(pull.url)?.[1];
  const says = pull.state && (ISSUE_WORDS[lang].pull[pull.state] ?? pull.state);
  return out(pull.url, pull.title ?? pull.url, [number && `#${number}`, says]);
};

export const linkRow = ({ url, title }: Ref): Html =>
  title ? out(url, title, [URL.parse(url)?.host ?? url]) : out(url, shortAddress(url));

export interface Values {
  /** The field of the form, and what it is called. */
  name: string;
  label: string;
  /** What it is now, as one sees it and in words. */
  shows: Piece;
  says: string;
  /** Where the form goes that changes it, and what leads back. */
  action: string;
  back?: string;
  options: readonly { value: string | number; shows: Piece; isNow: boolean }[];
}

/** A value that is changed where it stands: it looks like what it says, and opens all that it can be. */
export function valueMenu(screen: Screen, { name, label, shows, says, action, back, options }: Values): Html {
  const buttons = options.map(({ value, shows, isNow }) => {
    const about = attributes({
      name,
      value,
      type: isNow && "button", // which changes nothing
      "aria-current": isNow && "true",
    });
    return html`<button class="row"${about}>${shows}</button>`;
  });
  return html`<details class="menu stands" data-menu><summary aria-label="${label}: ${says}">${shows}${icon("down", 16)}</summary><div class="pop">${form(screen, action, { back }, buttons)}</div></details>`;
}

/** Where an issue stands. For whoever `may` change that, the others are there to choose from. */
export function stands(screen: Screen, { key, state: now }: { key: string; state: IssueState }, may: boolean): Html {
  const { states } = KIND_WORDS[screen.lang];
  const shows = html`${stateSign(now)}<span>${states[now]}</span>`;
  if (!may) return shows;
  return valueMenu(screen, {
    name: "state",
    label: ISSUE_WORDS[screen.lang].state,
    shows,
    says: states[now],
    action: `/issues/${key}`,
    back: addressAfter(screen, "moved", `${key}.${now}`),
    options: STATES.map((state) => ({
      value: state,
      shows: html`${stateSign(state)}<span class="t">${states[state]}</span>`,
      isNow: state === now,
    })),
  });
}
