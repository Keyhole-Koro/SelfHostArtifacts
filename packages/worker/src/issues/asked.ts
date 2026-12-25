import { sql } from "../core/sql.ts";
import { renderMarkdown } from "../render/markdown.ts";
import { type Html, html, type Piece, raw } from "../ui/html.ts";
import { inLanguages } from "../ui/lang.ts";
import { form as sends } from "../ui/parts.ts";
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
  author: string;
  as_of: string;
}

/** The open questions of the issue `i` of a query. */
export const QUESTIONS = sql`(select json_group_array(json_object('id', id, 'body', body, 'choices', json(coalesce(choices, '[]')),
    'author', author_name, 'as_of', as_of))
  from (select id, body, choices, author_name, coalesce(edited_at, created_at) as as_of from issue_comments c
    where c.issue_id = i.id and c.asks = 1 and c.settled_at is null order by c.created_at, c.n))`;

const WORDS = inLanguages({
  en: {
    asksNothing: "It waits for you, but nobody has written a question.",
    write: "Write your answer",
    other: "Another answer",
    answer: "Answer",
    settle: "Nothing to decide",
  },
  ja: {
    asksNothing: "判断待ちですが、質問は書かれていません。",
    write: "答えを書く",
    other: "ほかの答え",
    answer: "答える",
    settle: "決めることはない",
  },
});

/** The questions of an issue, each with what can be said to it: a tap on a choice, or an answer in one's own words. */
export function answers(issue: AskedIssue, screen: Screen, { mayAnswer }: { mayAnswer: boolean }): Piece {
  const t = WORDS[screen.lang];
  const questions = JSON.parse(issue.questions) as Question[];
  if (!questions.length)
    return html`<p class="soft">${t.asksNothing}</p>${mayAnswer ? form(html`${own(false)}${settle()}`) : null}`;
  return questions.map(
    (question) =>
      html`<div class="ask"><div class="md">${raw(renderMarkdown(question.body, { origin: screen.url.origin }))}</div>${
        mayAnswer
          ? form(
              question.choices.length
                ? html`<div class="choices">${question.choices.map((choice) => html`<button class="btn" name="choice" value="${choice}">${choice}</button>`)}</div>${own(true, question)}`
                : html`${own(false, question)}${settle()}`,
              question,
            )
          : null
      }</div>`,
  );

  function form(inner: Html, question?: Question): Html {
    const about = { decides: 1, reply_to: question?.id, as_of: question?.as_of };
    const back = addressWith(screen.url, { did: `answered.${issue.key}` });
    return html`<div class="answer">${sends(screen, `/issues/${issue.key}/comments`, { ...about, back }, inner)}</div>`;
  }

  /** An answer in one's own words: at once, or behind the choices. */
  function own(behind: boolean, question?: Question): Html {
    const draft = `answer:${question?.id ?? issue.key}`;
    const field = html`<div class="write"><textarea name="body" rows="1" data-draft="${draft}" aria-label="${t.write}" placeholder="${t.write}"></textarea><button class="btn go">${t.answer}</button></div>`;
    return behind ? html`<details class="other"><summary>${t.other}</summary>${field}</details>` : field;
  }

  function settle(): Html {
    return html`<button class="btn flat settle" name="settle" value="1" formnovalidate>${t.settle}</button>`;
  }
}
