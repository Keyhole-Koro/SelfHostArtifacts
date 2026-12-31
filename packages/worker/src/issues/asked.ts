import { NOTHING, type Sql, sql } from "../core/sql.ts";
import type { Reader } from "../core/work.ts";
import { renderMarkdown } from "../render/markdown.ts";
import { LANGUAGES } from "../ui/diagrams.ts";
import { type Html, html, type Piece, raw } from "../ui/html.ts";
import { icon } from "../ui/icons.ts";
import { inLanguages, type Lang } from "../ui/lang.ts";
import { form as sends, title } from "../ui/parts.ts";
import { addressAfter, justDone, type Screen } from "../ui/screen.ts";
import { ISSUES_BY_KEY, OPEN_QUESTION } from "./rows.ts";
import { askedOf, waitsFor } from "./whose.ts";

// What issues ask, wherever it is shown: on the front of a project, at home, in a sprint, beside a list and on the issue.

/** An issue that waits for somebody to decide something. */
export interface AskedIssue {
  key: string;
  title: string;
  project: string;
  body: string;
  /** Since when it waits. */
  since: string;
  /** JSON: its open questions, as questionsOf() has them. None: it waits without saying for what. */
  questions: string;
}

/** One of those to answer first. */
export interface AskedRow extends AskedIssue {
  /** How many there are in all. */
  total: number;
}

export interface Question {
  id: string;
  body: string;
  choices: string[];
  /** The choice that whoever asks would take. */
  recommended: string | null;
  as_of: string;
  /** Who is asked, by name: whoever receives the issue. Null: the owner. */
  to: string | null;
}

/** The open questions of the issue `i` of a query: all of them, or `those`. */
export const questionsOf = (those: Sql = sql`true`): Sql =>
  sql`(select json_group_array(json_object('id', id, 'body', body, 'choices', json(coalesce(choices, '[]')),
    'recommended', recommended, 'as_of', as_of, 'to', "to"))
  from (select id, body, choices, recommended, coalesce(edited_at, created_at) as as_of,
      case when c.for_owner = 0 then (select name from users where id = i.receiver) end as "to" from issue_comments c
    where c.issue_id = i.id and ${OPEN_QUESTION} and ${those} order by c.created_at, c.n))`;

/** Whoever asked waits for the answer: those first, then what is urgent, and what has waited longest. */
const FIRST_TO_ANSWER = sql`not exists (select 1 from issue_comments c where c.issue_id = i.id and ${OPEN_QUESTION}),
  case i.priority when 0 then 5 else i.priority end, i.decision_at, i.number`;

/**
 * Of the issues `i` for which `those` holds, the ones that wait for whoever asks, with what they are to answer: which to
 * answer first, and in each row how many there are in all.
 */
export const askedQuery = (
  { actor }: Pick<Reader, "actor">,
  those: Sql,
  { limit, skip = 0 }: { limit: number; skip?: number },
): Sql<AskedRow> =>
  sql`select t.key || '-' || i.number as key, i.title, i.project, i.body, i.decision_at as since,
      ${questionsOf(askedOf(actor))} as questions, one.total from (
      select i.id as row, row_number() over (order by ${FIRST_TO_ANSWER}) as at, count(*) over () as total
      from issues i where ${those} and ${waitsFor(actor)} order by at limit ${limit} offset ${skip}
    ) one cross join ${ISSUES_BY_KEY} where i.id = one.row order by one.at`;

/** What whoever looks has just written about an issue. */
export interface JustSaid {
  id: string;
  body: string;
}

/** The comment of theirs that the address names, on a screen that is to say what they have answered or told an agent. */
export function justSaidQuery(screen: Screen): Sql<JustSaid> {
  const { what, about = "" } = justDone(screen) ?? {};
  if (what !== "answered" && what !== "told") return NOTHING;
  const [, id] = about.split(".");
  return sql`select id, body from issue_comments where id = ${id ?? null} and author_user = ${screen.viewer.userId}`;
}

const WORDS = inLanguages({
  en: {
    asksNothing: "It waits for you, but nobody has written a question.",
    rest: "Read on",
    recommended: "Recommended",
    write: "Write your answer",
    other: "Write another answer",
    answer: "Answer",
    settle: "Nothing to decide",
    leave: "Leave it to the owner",
    asks: (who: string) => `${who} is asked`,
    asksOwner: "The owner is asked",
  },
  ja: {
    asksNothing: "判断待ちですが、質問は書かれていません。",
    rest: "続きを読む",
    recommended: "おすすめ",
    write: "答えを書く",
    other: "ほかの答えを書く",
    answer: "答える",
    settle: "決めることはない",
    leave: "オーナーに任せる",
    asks: (who) => `${who}に聞いています`,
    asksOwner: "オーナーに聞いています",
  },
});

/**
 * Issues that wait. One stands open, the others are a line each: answering one thing after the other is easier than
 * choosing. Our script keeps that so (ui/frame/asked.browser.ts). `leadsTo` says where the key of an issue leads.
 */
export const drawAsked = (
  issues: readonly AskedIssue[],
  screen: Screen,
  { mayAnswer, leadsTo, named = false }: { mayAnswer: boolean; leadsTo: (key: string) => string; named?: boolean },
): Html =>
  html`<div class="asks">${issues.map(
    (issue, i) =>
      html`<details class="q" data-key="${issue.key}"${i ? null : html` open`}><summary class="q-top"><span class="dot"></span><span class="t">${title(issue.title)}</span><a class="k" href="${leadsTo(issue.key)}">${named && html`<span class="of">${issue.project} </span>`}${issue.key}</a></summary><div class="in">${answers(issue.key, JSON.parse(issue.questions), screen, { mayAnswer, body: issue.body })}</div></details>`,
  )}</div>`;

/**
 * The questions of an issue, each with what can be said to it: a tap on a choice, or an answer in one's own words. While
 * nobody has written one, the `body` of the issue says what it is about; a screen that has it anyway leaves it out.
 * `render` draws a text with the names of the issues and pages that it leads to, where those are known.
 */
export function answers(
  key: string,
  questions: readonly Question[],
  screen: Screen,
  {
    mayAnswer,
    body,
    render = (markdown) => raw(renderMarkdown(markdown, { origins: screen.origins })),
  }: { mayAnswer: boolean; body?: string; render?: (markdown: string) => Html },
): Piece {
  const t = WORDS[screen.lang];
  const isOwner = screen.viewer.role === "root";
  if (!questions.length)
    return html`<div class="ask"><p class="soft">${title(t.asksNothing)}</p>${body?.trim() && written(body)}${mayAnswer ? form(html`${field(key)}${settle()}`) : null}</div>`;
  return questions.map((question) => {
    const inner = question.choices.length ? choose(question) : html`${field(question.id)}${settle()}`;
    // The owner can answer what somebody else is asked. Nobody can answer for the owner.
    const isAsked = question.to === null ? isOwner : !isOwner;
    const whom =
      !isAsked && html`<p class="soft">${title(question.to === null ? t.asksOwner : t.asks(question.to))}</p>`;
    const may = mayAnswer && (isAsked || isOwner);
    return html`<div class="ask" data-key="${question.id}">${written(question.body)}${whom}${may && form(inner, question)}${may && !isOwner && leave(question)}</div>`;
  });

  /** Whoever receives the issue does not have to know everything. */
  function leave({ id }: Question): Html {
    const back = addressAfter(screen, "left", key);
    return sends(
      screen,
      `/issues/${key}/comments/${id}/leave`,
      { back },
      html`<button class="btn flat">${t.leave}</button>`,
    );
  }

  function written(markdown: string): Html {
    return folded(markdown, render(markdown), screen.lang);
  }

  function form(inner: Html, question?: Question): Html {
    const back = addressAfter(screen, "answered", key);
    const values = { decides: 1, reply_to: question?.id, as_of: question?.as_of, back };
    return html`<div class="answer">${sends(screen, `/issues/${key}/comments`, values, inner)}</div>`;
  }

  /** One under the other, to compare them, and with numbers, for somebody may speak of "the second one". */
  function choose({ id, choices, recommended }: Question): Html {
    return html`<div class="choices">${choices.map((choice, i) => {
      const says = choice === recommended && html`<span class="tag">${t.recommended}</span>`;
      return html`<button class="choice" name="choice" value="${choice}"><span class="n">${i + 1}</span>${title(choice)}${says}</button>`;
    })}<details class="other"><summary class="choice"><span class="n">${icon("write", 16)}</span>${title(t.other)}</summary>${field(id)}</details></div>`;
  }

  function field(about: string): Html {
    return html`<div class="write"><textarea name="body" rows="1" data-draft="answer:${about}" data-else="comment:${key}" aria-label="${t.write}" placeholder="${t.write}"></textarea><button class="btn go">${t.answer}</button></div>`;
  }

  function settle(): Html {
    return html`<button class="btn flat settle" name="settle" value="1" formnovalidate>${t.settle}</button>`;
  }
}

/** What somebody wrote; of a long text the beginning, so that what follows stays in sight, and the rest at a press. */
export function folded(markdown: string, drawn: Html, lang: Lang): Html {
  // Only the browser knows how wide the place is, so a text is long everywhere, or only where lines are short.
  const long = isLong(markdown, 46) ? "rest" : isLong(markdown, 20) ? "rest where-narrow" : null;
  return html`<div class="md">${drawn}</div>${
    long && html`<details class="${long}"><summary>${WORDS[lang].rest}${icon("down", 16)}</summary></details>`
  }`;
}

/** The code of a diagram. It ends at the next line with such marks, however many: so no text makes this slow. */
const DIAGRAM = new RegExp(String.raw`^ {0,3}(\`{3}|~{3})[\`~]* *(?:${LANGUAGES.join("|")})\b.*?^ {0,3}\1`, "gims");

/**
 * Whether a text takes more than some seven lines, where a line has room for so many letters of full width. A diagram
 * counts as nothing: whoever asks about one wants all of it to be seen.
 */
function isLong(markdown: string, room: number): boolean {
  const width = (text: string) => [...text].reduce((sum, letter) => sum + (letter < "\u2e80" ? 0.5 : 1), 0);
  const height = (line: string) => {
    if (!line.trim()) return 0.4;
    if (/^\s*[|#]/.test(line)) return 1.8; // The rows of a table and headings stand further apart.
    return Math.ceil(width(line.replace(/\]\([^)]*\)/g, "]")) / room); // Nobody sees the address of a link.
  };
  const lines = markdown.replace(DIAGRAM, "").split("\n");
  return lines.reduce((sum, line) => sum + height(line), 0) > 7;
}
