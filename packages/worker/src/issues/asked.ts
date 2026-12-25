import { sql } from "../core/sql.ts";
import { renderMarkdown } from "../render/markdown.ts";
import { type Html, html, type Piece, raw } from "../ui/html.ts";
import { icon } from "../ui/icons.ts";
import { inLanguages } from "../ui/lang.ts";
import { form as sends, title } from "../ui/parts.ts";
import { addressWith, type Screen } from "../ui/screen.ts";

// What issues ask their owner, wherever it is shown: on the front of a project, at home, beside a list and on the issue.

/** An issue that waits for the owner to decide something. */
export interface AskedIssue {
  key: string;
  title: string;
  /** Since when it waits. */
  since: string;
  /** JSON: its open questions, as QUESTIONS has them. None: it waits without saying for what. */
  questions: string;
}

interface Question {
  id: string;
  body: string;
  choices: string[];
  /** The choice that whoever asks would take. */
  recommended: string | null;
  author: string;
  as_of: string;
}

/** The open questions of the issue `i` of a query. */
export const QUESTIONS = sql`(select json_group_array(json_object('id', id, 'body', body, 'choices', json(coalesce(choices, '[]')),
    'recommended', recommended, 'author', author_name, 'as_of', as_of))
  from (select id, body, choices, recommended, author_name, coalesce(edited_at, created_at) as as_of from issue_comments c
    where c.issue_id = i.id and c.asks = 1 and c.settled_at is null order by c.created_at, c.n))`;

const WORDS = inLanguages({
  en: {
    asksNothing: "It waits for you, but nobody has written a question.",
    rest: "Read on",
    recommended: "Recommended",
    write: "Write your answer",
    other: "Write another answer",
    answer: "Answer",
    settle: "Nothing to decide",
  },
  ja: {
    asksNothing: "判断待ちですが、質問は書かれていません。",
    rest: "続きを読む",
    recommended: "おすすめ",
    write: "答えを書く",
    other: "ほかの答えを書く",
    answer: "答える",
    settle: "決めることはない",
  },
});

/** The questions of an issue, each with what can be said to it: a tap on a choice, or an answer in one's own words. */
export function answers(issue: AskedIssue, screen: Screen, { mayAnswer }: { mayAnswer: boolean }): Piece {
  const t = WORDS[screen.lang];
  const questions = JSON.parse(issue.questions) as Question[];
  if (!questions.length)
    return html`<p class="soft">${t.asksNothing}</p>${mayAnswer ? form(html`${field()}${settle()}`) : null}`;
  return questions.map((question) => {
    const inner = question.choices.length ? choose(question) : html`${field()}${settle()}`;
    return html`<div class="ask">${folded(question.body, screen)}${mayAnswer ? form(inner, question) : null}</div>`;
  });

  function form(inner: Html, question?: Question): Html {
    const about = { decides: 1, reply_to: question?.id, as_of: question?.as_of };
    const back = addressWith(screen.url, { did: `answered.${issue.key}` });
    return html`<div class="answer">${sends(screen, `/issues/${issue.key}/comments`, { ...about, back }, inner)}</div>`;
  }

  /** One under the other, to compare them, and with numbers, for somebody may speak of "the second one". */
  function choose({ choices, recommended }: Question): Html {
    return html`<div class="choices">${choices.map((choice, i) => {
      const says = choice === recommended && html`<span class="tag">${t.recommended}</span>`;
      return html`<button class="choice" name="choice" value="${choice}"><span class="n">${i + 1}</span>${title(choice)}${says}</button>`;
    })}<details class="other"><summary class="choice"><span class="n">${icon("write", 16)}</span>${title(t.other)}</summary>${field()}</details></div>`;
  }

  function field(): Html {
    return html`<div class="write"><textarea name="body" rows="1" aria-label="${t.write}" placeholder="${t.write}"></textarea><button class="btn go">${t.answer}</button></div>`;
  }

  function settle(): Html {
    return html`<button class="btn flat settle" name="settle" value="1" formnovalidate>${t.settle}</button>`;
  }
}

/** What somebody wrote; of a long text the beginning, so that the answers stay in sight, and the rest at a press. */
function folded(markdown: string, { lang, url }: Screen): Html {
  // Only the browser knows how wide the place is, so a text is long everywhere, or only where lines are short.
  const long = isLong(markdown, 46) ? "rest" : isLong(markdown, 20) ? "rest where-narrow" : null;
  return html`<div class="md">${raw(renderMarkdown(markdown, { origin: url.origin }))}</div>${
    long && html`<details class="${long}"><summary>${WORDS[lang].rest}${icon("down", 16)}</summary></details>`
  }`;
}

/** Whether a text takes more than some seven lines, where a line has room for so many letters of full width. */
function isLong(markdown: string, room: number): boolean {
  const width = (text: string) => [...text].reduce((sum, letter) => sum + (letter < "\u2e80" ? 0.5 : 1), 0);
  const height = (line: string) => {
    if (!line.trim()) return 0.4;
    if (/^\s*[|#]/.test(line)) return 1.8; // The rows of a table and headings stand further apart.
    return Math.ceil(width(line.replace(/\]\([^)]*\)/g, "]")) / room); // Nobody sees the address of a link.
  };
  return markdown.split("\n").reduce((sum, line) => sum + height(line), 0) > 7;
}
