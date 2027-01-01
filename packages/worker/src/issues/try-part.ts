/**
 * What only a person can tell of what was made (tries.ts): what to do, what it is like when all is well, and two buttons.
 * It stands with its issue, on its own screen and where it is received, and in the list of all that is left to try in a
 * project (screens/tries.ts).
 */
import { issueRef } from "@codesk/shared";
import { onlyLooks } from "../ui/comment.ts";
import { attributes, type Html, html, type Piece } from "../ui/html.ts";
import { icon } from "../ui/icons.ts";
import { inLanguages } from "../ui/lang.ts";
import { form, title, toast } from "../ui/parts.ts";
import { part } from "../ui/pieces.ts";
import { addressAfter, addressWith, justDone, type Screen } from "../ui/screen.ts";
import { FRAME_WORDS } from "../ui/words.ts";
import { receives } from "./receive-part.ts";
import type { CommentRow, IssueRow } from "./rows.ts";
import { ISSUE_WORDS } from "./screens/issue-words.ts";
import { writer } from "./screens/writer.ts";
import { isMade } from "./states.ts";
import { beginningOfWrong, isReceived, type TryRow, wordsOfWrong } from "./tries.ts";

export const TRY_WORDS = inLanguages({
  en: {
    toTry: "Things to try",
    stays: "They stay here until you have said how it was, also after the merge.",
    open: "Open",
    good: "It is right",
    bad: "Not right",
    notYet: "Nobody has tried it yet",
    why: "What is not right?",
    say: "Send",
    takeBack: "Take back",
    right: "You said that it is right",
    wrong: (key: string) => `Written in ${key}. To have it mended, give it back under Review`,
    returned: (key: string) => `${key} is given back`,
  },
  ja: {
    toTry: "試すこと",
    stays: "「よい」か「おかしい」を押すまで、マージの後もここに残ります。",
    open: "開く",
    good: "よい",
    bad: "おかしい",
    notYet: "まだ試していません",
    why: "何がおかしいですか？",
    say: "伝える",
    takeBack: "取り消す",
    right: "「よい」と答えました",
    wrong: (key) => `${key}に書きました。直してもらうには、レビューで「戻す」を押します`,
    returned: (key) => `${key}を戻しました`,
  },
});

/** On what it is tried, and where it begins: a title is only what somebody wrote, so the place is told beside it. */
export const tryFacts = ({ device, url }: Pick<TryRow, "device" | "url">): Piece[] => [
  device,
  url && (URL.parse(url)?.host ?? url),
];

/** What they have just said: it is right; it is not, and the issue is still in review; or it went back with that. */
export type Tried = "right" | "wrong" | "returned";
export const afterWrong = (issue: Parameters<typeof isReceived>[0]): Tried =>
  isReceived(issue) ? "returned" : "wrong"; // (tried() in tries.ts)
export const aboutTry = (key: string, id: string): string => `${key}.${id}`;

/** The line that says so, and can take it back: what it was about may not be on the screen any more. */
export function saysTried(screen: Screen): Piece {
  const { what, about = "" } = justDone(screen) ?? {};
  const [key = "", id = ""] = about.split(".");
  if (!issueRef(key) || !/^\w+$/.test(id)) return undefined;
  const t = TRY_WORDS[screen.lang];
  const says = what === "right" ? t.right : (what === "wrong" || what === "returned") && t[what](key);
  if (!says) return undefined;
  const undo = form(
    screen,
    `/issues/${key}/tries/${id}`,
    { take_back: 1, back: addressAfter(screen, "undone") },
    html`<button>${FRAME_WORDS[screen.lang].undo}</button>`,
  );
  return toast(says, undo);
}

interface Ways {
  key: string;
  project: string;
  /** Where the screen goes on once they have said that it is right, or what is not. */
  back: Record<"good" | "bad", string>;
  /** What is most likely pressed here is that it is right. */
  first?: boolean;
}

/** Under this name the browser keeps what they write of it. */
const draftOf = (id: string): string => `try:${id}`;

/** The way to it, and what they say of it then. */
export function tryActs(screen: Screen, { id, title: what, url }: TryRow, { key, project, back, first }: Ways): Html {
  const t = TRY_WORDS[screen.lang];
  const action = `/issues/${key}/tries/${id}`;
  const field = writer(screen, {
    label: `${t.why} ${what}`,
    says: t.why,
    project,
    draft: draftOf(id),
    // Should it be another thing to try by then, what they wrote is a comment that they have begun.
    more: { required: true, rows: 2, "data-else": `comment:${key}` },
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
  // With what is not right an issue that was received goes back, and all this is gone from the screen: the line says so.
  const bad = (id: string) => (isReceived(row) ? addressAfter(screen, afterWrong(row), aboutTry(key, id)) : here);
  const done = tries.filter(({ result }) => result).length;
  const drawn = (one: TryRow): Html => {
    const facts = tryFacts(one).filter(Boolean);
    return html`<div class="try" data-key="try:${one.id}"><span class="try-sign"${attributes({ "data-is": one.result ?? (isTheirs && "left") })}>${
      one.result && icon(one.result === "good" ? "check" : "close", 16)
    }</span><p class="t">${title(one.title)}</p><p class="try-when">${title(one.expect)}</p>${
      facts.length > 0 && html`<small>${facts.map((fact) => html`<span>${fact}</span>`)}</small>`
    }${one.result ? said(one) : may ? tryActs(screen, one, { key, project: row.project, back: { good: here, bad: bad(one.id) } }) : html`<p class="soft">${t.notYet}</p>`}</div>`;
  };
  const may = isTheirs && mayWrite;
  /** What they have said of it, in the place of the buttons and as high as those: nothing below it moves at the press. */
  const said = ({ id, result, comment_id }: TryRow): Html => {
    const wrong = comment_id && comments.find((comment) => comment.id === comment_id);
    return html`<div class="try-acts"><p><b>${t[result!]}</b>${
      wrong && html` <a href="/issues/${key}#c-${wrong.id}">${title(beginningOfWrong(wrong.body))}</a>`
    }</p>${
      may &&
      form(
        screen,
        `/issues/${key}/tries/${id}`,
        { take_back: 1, back: here },
        html`<button class="btn flat">${t.takeBack}</button>`,
        wrong ? { writes: { draft: draftOf(id), words: wordsOfWrong(wrong.body) } } : {},
      )
    }</div>`;
  };
  return part(
    html`${t.toTry}<span class="n">${done}/${tries.length}</span>`,
    [],
    html`<div class="tries">${tries.map(drawn)}</div>${isTheirs && done < tries.length && html`<p class="soft">${title(t.stays)}</p>`}${isTheirs && !mayWrite && onlyLooks(screen)}`,
  );
}
