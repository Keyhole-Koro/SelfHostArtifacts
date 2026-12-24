import type { IssueQuestion, IssueSummary } from "@artifact/shared";
import type { Child } from "hono/jsx";
import { CsrfField, Time } from "../../ui/layout.tsx";
import { ISSUES } from "../words.tsx";
import type { Names } from "./page.tsx";

const t = ISSUES;

/** What an issue asks its owner, each question with an answer of its own; without any, that somebody put it on top. */
export function Asks(props: {
  issue: IssueSummary;
  otherwise: Child;
  render: Names["render"];
  csrf: string | false;
  back?: string;
  children?: Child;
}) {
  const i = props.issue;
  const one = (who: Child, says: Child, question?: IssueQuestion) => (
    <div class="full" data-part={question && `ask-${question.id}`}>
      <p class="who">
        {who}
        {props.children}
      </p>
      {says}
      {props.csrf && <AnswerForm issueKey={i.key} question={question} csrf={props.csrf} back={props.back} />}
    </div>
  );
  if (!i.questions.length) return one(t.waitingSince(<Time iso={i.decision_since!} />), props.otherwise);
  return (
    <>
      {i.questions.map((q) =>
        one(t.asked(q.author, <Time iso={q.asked_at} />), <div class="md">{props.render(q.body)}</div>, q),
      )}
    </>
  );
}

/**
 * Where the owner decides one question: the choices, if it came with some, and room for a word of their own. The form
 * says which question it is to, and as of when, so that an answer never lands on another one.
 */
function AnswerForm(props: { issueKey: string; question?: IssueQuestion; csrf: string; back?: string }) {
  const q = props.question;
  const choices = q?.choices ?? [];
  return (
    <form class="answer" method="post" action={`/issues/${props.issueKey}/comments`} data-send>
      <CsrfField token={props.csrf} />
      <input type="hidden" name="decides" value="1" />
      {q && <input type="hidden" name="reply_to" value={q.id} />}
      {q && <input type="hidden" name="as_of" value={q.as_of} />}
      {props.back && <input type="hidden" name="back" value={props.back} />}
      {choices.length > 0 && (
        <div class="choices" role="radiogroup">
          {choices.map((c) => (
            <label>
              <input type="radio" name="choice" value={c} data-draft={`pick:${q!.id}:${q!.as_of}`} /> {c}
            </label>
          ))}
        </div>
      )}
      <textarea
        name="body"
        rows={1}
        placeholder={choices.length ? t.answerPlaceholder : t.answerPlaceholderBare}
        aria-label={t.answerPlaceholderBare}
        data-draft={`answer:${q?.id ?? props.issueKey}`}
      ></textarea>
      <div class="row">
        <button type="submit" class="primary">
          {t.answer}
        </button>
        <button type="submit" class="quiet" name="settle" value="1" formnovalidate>
          {t.nothingToDecide}
        </button>
      </div>
    </form>
  );
}
