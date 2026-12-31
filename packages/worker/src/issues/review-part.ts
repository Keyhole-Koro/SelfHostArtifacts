/**
 * Where the owner says that they have reviewed an issue (reviewed.ts): after what it says, on its own screen and beside a
 * list. It tells what comes of that: which computer takes it up by itself, or what it waits for before one does.
 */
import { type IssueState, isToBegin } from "@codesk/shared";
import { SPRINT_WORDS } from "../sprints/words.ts";
import { type Html, html, type Piece } from "../ui/html.ts";
import { icon } from "../ui/icons.ts";
import { form, time, title } from "../ui/parts.ts";
import { addressWith, type Screen } from "../ui/screen.ts";
import { obstacles, type Taker } from "./reviewed.ts";
import { ISSUE_WORDS } from "./screens/issue-words.ts";

/** What this has to know of an issue. */
export interface ToReview {
  key: string;
  state: IssueState;
  version: number;
  reviewed_at: string | null;
  /** What it waits for, if for anything (obstacles). */
  decision_since: string | null;
  blocked_by: string[];
  parts: { done: number; total: number } | null;
  /** It is in the plan for the next sprint, and whoever starts that has reviewed it with it (sprints/sprints.ts). */
  isPlanned: boolean;
  /** The computers that take it up by themselves. Only the owner is told. */
  takers: readonly Taker[];
}

/**
 * Nothing on an issue that somebody has begun, and nothing to press where no computer takes up issues by itself. Whoever
 * is not the owner is told no more than that it is reviewed.
 */
export function reviewPart(issue: ToReview, screen: Screen): Piece {
  const { viewer, clock } = screen;
  const { key, version, reviewed_at, takers } = issue;
  const t = ISSUE_WORDS[screen.lang];
  const isOwner = viewer.role === "root";
  const may = isOwner && viewer.sessionKind === "full";
  if (!isToBegin(issue.state)) return null;
  const sends = (values: Record<string, string | number>, button: Html) =>
    form(screen, `/issues/${key}/reviewed`, { ...values, back: addressWith(screen.url, {}) }, button);

  if (reviewed_at)
    return html`<div class="reviewing"><div class="is">${icon("check", 18)}<b>${t.reviewed}</b>${time(reviewed_at, clock)}${
      may && sends({ take_back: 1 }, html`<button class="btn flat">${t.unreview}</button>`)
    }</div>${isOwner && html`<p>${title(whatComes(issue, t))}</p>`}</div>`;
  if (issue.isPlanned)
    return html`<div class="reviewing"><p>${title(SPRINT_WORDS[screen.lang].waitsForStart)}</p></div>`;
  return (
    may &&
    takers.length > 0 &&
    html`<div class="reviewing">${sends({ version }, html`<button class="btn">${icon("check", 18)}${t.review}</button>`)}<p>${title(t.thenBegins(names(takers)))}</p></div>`
  );
}

const names = (takers: readonly Taker[]): string[] => takers.map(({ name }) => name);

/** What happens to an issue that is reviewed: a computer begins it, or it waits for something first. */
function whatComes(issue: ToReview, t: (typeof ISSUE_WORDS)["en"]): string {
  const { takers, blocked_by } = issue;
  const [first] = takers;
  if (!first) return t.noTakers;
  // Those that are awake stand first. Another one may be on again by then, but nobody knows.
  const those = names(takers.filter(({ awake }) => awake === first.awake));
  if (!first.awake) return t.beginsAwake(those);
  const [obstacle] = obstacles(issue);
  if (obstacle === "decision") return t.beginsAnswered(those);
  if (obstacle === "blockers") return t.beginsAfter(those, blocked_by);
  if (obstacle === "parts") return t.beginsAfterParts(those);
  return t.begins(those);
}
