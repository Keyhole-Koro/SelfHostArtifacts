/**
 * What only a person can tell of what was made (tries.ts): what to do, what it is like when all is well, and two buttons.
 * It stands with its issue, on its own screen and where it is received, and in the list of all that is left to try in a
 * project (screens/tries.ts).
 */
import { onlyLooks } from "../ui/comment.ts";
import { attributes, type Html, html, type Piece } from "../ui/html.ts";
import { icon } from "../ui/icons.ts";
import { inLanguages } from "../ui/lang.ts";
import { form, title } from "../ui/parts.ts";
import { part } from "../ui/pieces.ts";
import { addressWith, type Screen } from "../ui/screen.ts";
import { receives } from "./receive-part.ts";
import type { CommentRow, IssueRow } from "./rows.ts";
import { ISSUE_WORDS } from "./screens/issue-words.ts";
import { writer } from "./screens/writer.ts";
import { isMade } from "./states.ts";
import { type TryRow, wordsOfWrong } from "./tries.ts";

export const TRY_WORDS = inLanguages({
  en: {
    toTry: "Things to try",
    stays: "They stay until you have said how it was, also after the merge.",
    open: "Open",
    good: "It is right",
    bad: "Not right",
    notYet: "Nobody has tried it yet",
    why: "What is not right?",
    say: "Send",
    takeBack: "Take back",
  },
  ja: {
    toTry: "試すこと",
    stays: "マージの後も、押すまで残ります。",
    open: "開く",
    good: "よい",
    bad: "おかしい",
    notYet: "まだ試していません",
    why: "何がおかしいですか？",
    say: "伝える",
    takeBack: "取り消す",
  },
});

/** On what it is tried, and where it begins: a title is only what somebody wrote, so the place is told beside it. */
export const tryFacts = ({ device, url }: Pick<TryRow, "device" | "url">): Piece[] => [
  device,
  url && (URL.parse(url)?.host ?? url),
];

interface Ways {
  key: string;
  project: string;
  /** Where the screen goes on once they have said that it is right, or what is not. */
  back: Record<"good" | "bad", string>;
  /** What is most likely pressed here is that it is right. */
  first?: boolean;
}

/** The way to it, and what they say of it then. */
export function tryActs(screen: Screen, { id, title: what, url }: TryRow, { key, project, back, first }: Ways): Html {
  const t = TRY_WORDS[screen.lang];
  const action = `/issues/${key}/tries/${id}`;
  const field = writer(screen, {
    label: `${t.why} ${what}`,
    says: t.why,
    project,
    draft: `try:${id}`,
    more: { required: true, rows: 2 },
    ends: html`<button type="reset" class="btn flat">${ISSUE_WORDS[screen.lang].cancel}</button><button class="btn go">${t.say}</button>`,
  });
  return html`<div class="try-acts">${
    url &&
    html`<a class="btn flat" href="${url}" target="_blank" rel="noopener noreferrer">${t.open}${icon("out", 16)}</a>`
  }<details class="edit back"><summary class="btn">${t.bad}</summary>${form(screen, action, { back: back.bad }, field)}</details>${form(
    screen,
    action,
    { good: 1, back: back.good },
    html`<button class="btn${first ? " go" : ""}">${t.good}</button>`,
  )}</div>`;
}

/** What is known of the issue where this stands. */
export interface OfIssue {
  row: IssueRow;
  key: string;
  tries: readonly TryRow[];
  comments: readonly CommentRow[];
  mayWrite: boolean;
}

/** How many were tried and were not right, of those that are there to be tried. */
export const notRight = ({ tries }: Pick<OfIssue, "tries">): number =>
  tries.filter(({ result }) => result === "bad").length;

/** All that there is to try of an issue. None, while what was made is changed again. */
export function tryPart(screen: Screen, { row, key, tries, comments, mayWrite }: OfIssue): Piece {
  if (!tries.length || !isMade(row.state)) return null;
  const t = TRY_WORDS[screen.lang];
  const isTheirs = receives(screen, row);
  const here = addressWith(screen.url, {});
  const done = tries.filter(({ result }) => result).length;
  const drawn = (one: TryRow): Html => {
    const facts = tryFacts(one).filter(Boolean);
    return html`<div class="try" data-key="try:${one.id}"><span class="try-sign"${attributes({ "data-is": one.result ?? (isTheirs && "left") })}>${
      one.result && icon(one.result === "good" ? "check" : "close", 16)
    }</span><p class="t">${title(one.title)}</p><p class="try-when">${title(one.expect)}</p>${
      facts.length > 0 && html`<small>${facts.map((fact) => html`<span>${fact}</span>`)}</small>`
    }${one.result ? said(one) : may ? tryActs(screen, one, { key, project: row.project, back: { good: here, bad: here } }) : html`<p class="soft">${t.notYet}</p>`}</div>`;
  };
  const may = isTheirs && mayWrite;
  /** What they have said of it, in the place of the buttons and as high as those: nothing below it moves at the press. */
  const said = ({ id, result, comment_id }: TryRow): Html => {
    const wrong = comment_id && comments.find((comment) => comment.id === comment_id);
    return html`<div class="try-acts"><p><b>${t[result!]}</b>${
      wrong && html` <a href="/issues/${key}#c-${wrong.id}">${title(wordsOfWrong(wrong.body))}</a>`
    }</p>${
      may &&
      form(
        screen,
        `/issues/${key}/tries/${id}`,
        { take_back: 1, back: here },
        html`<button class="btn flat">${t.takeBack}</button>`,
      )
    }</div>`;
  };
  return part(
    html`${t.toTry}<span class="n">${done}/${tries.length}</span>`,
    [],
    html`<div class="tries">${tries.map(drawn)}</div>${isTheirs && done < tries.length && html`<p class="soft">${title(t.stays)}</p>`}${isTheirs && !mayWrite && onlyLooks(screen)}`,
  );
}
