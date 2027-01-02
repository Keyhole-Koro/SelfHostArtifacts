import { type IssueState, isClosed, PRIORITY_NAMES } from "@codesk/shared";
import { FRONT_WORDS } from "../fronts/words.ts";
import type { Comment } from "../ui/comment.ts";
import { type Html, html, type Piece } from "../ui/html.ts";
import type { Lang } from "../ui/lang.ts";
import { STATES, stateSign, title } from "../ui/parts.ts";
import { out, valueMenu } from "../ui/pieces.ts";
import { addressAfter, type Screen } from "../ui/screen.ts";
import { whoDid } from "../ui/who.ts";
import { KIND_WORDS } from "../ui/words.ts";
import type { AgentOf } from "./history.ts";
import type { CommentRow } from "./rows.ts";
import { ISSUE_WORDS } from "./screens/issue-words.ts";

// What an issue is drawn with, both beside a list (pane.ts) and on its own screen (screens/issue.ts).

/** Who wrote a comment, or did what a line of the history tells, as the reader knows them. */
export const whoWrote = (by: { author_name: string; author_user: string | null } & AgentOf, screen: Screen): string =>
  whoWas(by.author_name, by.author_user, by, screen);
export const whoActed = (by: { actor_name: string; actor_user: string | null } & AgentOf, screen: Screen): string =>
  whoWas(by.actor_name, by.actor_user, by, screen);
const whoWas = (name: string, person: string | null, by: AgentOf, { viewer, lang }: Screen): string =>
  whoDid({ name, person, agentOf: by.agent_of, agentOfId: by.agent_of_id }, viewer.userId, lang);

/** A comment on an issue, and whose agent wrote it. */
export interface Said
  extends Pick<
      CommentRow,
      "id" | "author_name" | "author_user" | "created_at" | "body" | "asks" | "answers" | "reports"
    >,
    AgentOf {}

/** Who said it and when, and in a word that it asks something, decides it, or hands over what was made. */
export function headOf(one: Said, screen: Screen): Pick<Comment, "id" | "who" | "at" | "tag"> {
  const t = ISSUE_WORDS[screen.lang];
  const tag = one.asks === 1 ? t.question : one.answers === 1 ? t.decided : one.reports === 1 && t.report;
  return { id: one.id, who: whoWrote(one, screen), at: one.created_at, tag };
}

/** Under a report: who else has looked at what it hands over, and what came of that. */
export const checkedLine = ({ checked }: Pick<CommentRow, "checked">, lang: Lang): Piece =>
  checked && html`<p class="checked"><span class="tag">${ISSUE_WORDS[lang].checked}</span> ${title(checked)}</p>`;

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

/** Whether it is open, merged or closed, in a word. */
export const pullState = ({ state }: { state: string | null }, lang: Lang): Piece =>
  state && (ISSUE_WORDS[lang].pull[state] ?? state);

/** `also`: another way, beside the one to GitHub that the row is (`toDiff` in diff-part.ts). */
export const pullRow = (pull: Ref & { state: string | null }, lang: Lang, also?: Piece): Html => {
  const number = /\/pull\/(\d+)/.exec(pull.url)?.[1];
  const row = out(pull.url, pull.title ?? pull.url, [number && `#${number}`, pullState(pull, lang)]);
  return also ? html`<div class="pull">${row}${also}</div>` : row;
};

export const linkRow = ({ url, title }: Ref): Html =>
  title ? out(url, title, [URL.parse(url)?.host ?? url]) : out(url, shortAddress(url));

interface Standing {
  state: IssueState;
  priority: number;
}

/** That an issue is more urgent than others, in a word. Of one that is closed nobody asks that any more. */
export function urgency({ state, priority }: Standing, lang: Lang): string | false {
  const name = PRIORITY_NAMES[priority];
  return (name === "urgent" || name === "high") && !isClosed(state) && FRONT_WORDS[lang].priorities[name];
}

/** Where an issue stands, and whether it is urgent. For whoever `may` change it, the other states are there to choose from. */
export function stands(screen: Screen, { key, ...issue }: Standing & { key: string }, may: boolean): Html {
  const { states } = KIND_WORDS[screen.lang];
  const now = issue.state;
  const shows = html`${stateSign(now)}<span>${states[now]}</span>`;
  const menu = () =>
    valueMenu(screen, {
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
  const urgent = urgency(issue, screen.lang);
  return html`${may ? menu() : shows}${urgent && html`<span class="tag">${urgent}</span>`}`;
}
