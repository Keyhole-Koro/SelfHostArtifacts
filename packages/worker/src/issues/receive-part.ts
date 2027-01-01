/**
 * What an issue in review says of who receives what was made (receiving.ts), on its own screen and beside a list. Whoever
 * does is led to where they look at one after the other (screens/receive.ts): only there they receive it, or give it back.
 */
import type { IssueState } from "@codesk/shared";
import { reviewAddress } from "../fronts/scene.ts";
import { type Html, html, type Piece } from "../ui/html.ts";
import { icon } from "../ui/icons.ts";
import { time, title } from "../ui/parts.ts";
import type { Screen } from "../ui/screen.ts";
import { ISSUE_WORDS } from "./screens/issue-words.ts";

/** What this has to know of an issue. */
export interface InHand {
  key: string;
  project: string;
  state: IssueState;
  /** Who receives it: the id and the name. Null: the owner. */
  receiver: string | null;
  receiver_name: string | null;
  accepted_at: string | null;
}

/** Whether whoever looks is the one who receives it. */
export const receives = ({ viewer }: Pick<Screen, "viewer">, { receiver }: Pick<InHand, "receiver">): boolean =>
  receiver === null ? viewer.role === "root" : viewer.userId === receiver;

/** What an issue asks of whoever looks at it, on its own screen: the owner is shown whatever it asks. */
export const isAskedHere = (
  screen: Pick<Screen, "viewer">,
  issue: Pick<InHand, "receiver"> & { decision_at: string | null },
  questions: readonly { to: string | null }[],
): boolean =>
  issue.decision_at !== null &&
  (screen.viewer.role === "root" || (receives(screen, issue) && questions.some(({ to }) => to !== null)));

/** That it was received, since when, and what it waits for. */
export const isReceived = (accepted_at: string, { lang, clock }: Screen, undo?: Piece): Html => {
  const t = ISSUE_WORDS[lang];
  return html`<div class="reviewing"><div class="is">${icon("check", 18)}<b>${t.received}</b>${time(accepted_at, clock)}${undo}</div><p>${title(t.toMerge)}</p></div>`;
};

/** `first`: this is what is to be done with it, and nothing else before. */
export function receivePart(issue: InHand, screen: Screen, { first = true }: { first?: boolean } = {}): Piece {
  const t = ISSUE_WORDS[screen.lang];
  if (issue.state !== "in_review") return null;
  if (issue.accepted_at) return isReceived(issue.accepted_at, screen);
  if (receives(screen, issue))
    return html`<a class="btn${first ? " go" : ""}" href="${reviewAddress(issue.project, issue.key)}">${icon("check", 18)}${t.lookAt}</a>`;
  return html`<p class="soft">${title(t.receives(issue.receiver_name))}</p>`;
}
